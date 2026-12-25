const mongoose = require('mongoose');
const { User, Group, Message } = require('./models/index.cjs');

let isConnected = false;
let currentMongoUri = '';

function escapeRegex(string) {
  return string.replace(/[/\-\\^$*+?.()|[\]{}]/g, '\\$&');
}

// Account persistence is Atlas-only; never read or create a local users database.
function readLocalUsers() {
  if (!isDbConnected()) throw new Error('MongoDB is unavailable. No local account database fallback.');
  return []; // Legacy callers may merge a cache; Atlas is the only persistent source.
}
function saveLocalUsers() {
  if (!isDbConnected()) throw new Error('MongoDB is unavailable. No local account database fallback.');
}

// ==========================================
// Mongoose Initialization & Connection
// ==========================================
async function initMongoDB(uri) {
  const connectionUri = uri || process.env.MONGODB_URI;
  if (!connectionUri) throw new Error('MONGODB_URI is required.');

  currentMongoUri = connectionUri;

  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    console.log('[MongoDB/Mongoose] Connecting to MongoDB Atlas cluster...');
    await mongoose.connect(connectionUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 6000,
      ...(process.env.MONGODB_DATABASE && { dbName: process.env.MONGODB_DATABASE }),
    });

    isConnected = true;
    console.log('[MongoDB/Mongoose] Successfully connected to MongoDB Atlas database: musify');
    return { success: true, connected: true };
  } catch (err) {
    isConnected = false;
    console.warn('[MongoDB/Mongoose] MongoDB Atlas connection failed:', err.message);
    return { success: false, connected: false, error: err.message };
  }
}

function isDbConnected() {
  return isConnected && mongoose.connection.readyState === 1;
}

const { isSuperAdminEmail } = require('./accountAccess.mjs');
const SUPER_ADMIN_EXPIRY = new Date('2099-12-31T23:59:59.999Z');

// ==========================================
// Task 2: Expiration Logic & Data Preservation (Soft-Lock)
// ==========================================
function checkAndApplySubscriptionExpiry(user) {
  if (!user) return user;
  if (isSuperAdminEmail(user.email)) {
    // Administrator plan controls
    user.isSuperAdmin = true;
    if (!user.subscriptionExpiry || new Date(user.subscriptionExpiry).getFullYear() < 2090) {
      user.subscriptionExpiry = SUPER_ADMIN_EXPIRY;
      if (typeof user.save === 'function') {
        user.save().catch(() => {});
      }
    }
    return user;
  }
  if (user.subscriptionExpiry) {
    const expiryTime = new Date(user.subscriptionExpiry).getTime();
    if (!isNaN(expiryTime) && Date.now() > expiryTime) {
      if (user.currentPlan !== 'Free' || user.subscriptionTier !== 'free' || user.isPro) {
        console.log(`[MongoDB] Subscription expired for ${user.email}. Soft-locking user to Free Plan (preserving all liked songs, friends & custom settings).`);
        user.currentPlan = 'Free';
        user.subscriptionTier = 'free';
        user.isPro = false;
        if (typeof user.save === 'function') {
          user.save().catch((err) => console.warn('[MongoDB] Save expired user warning:', err.message));
        }
      }
    }
  }
  return user;
}

async function getAccountRecord(app, email) {
  const normalized = email.toLowerCase().trim();
  const record = isDbConnected() ? await User.findOne({ email: normalized }).lean() :
    readLocalUsers(app).find(user => user.email?.toLowerCase().trim() === normalized);
  return checkAndApplySubscriptionExpiry(record);
}

async function updateSubscriptionPlan(app, { email, plan = 'Free', tier = 'free', expiryDays = 30 }) {
  if (!email) return { success: false, error: 'Email is required' };
  const cleanEmail = String(email).toLowerCase().trim();
  const cleanTier = String(tier).toLowerCase().trim();
  const cleanPlan = String(plan).trim();
  const isAdmin = isSuperAdminEmail(cleanEmail);

  let expiryDate = null;
  if (isAdmin) {
    // Super Admin: Permanent 2099 Expiry
    expiryDate = SUPER_ADMIN_EXPIRY;
  } else if (cleanTier !== 'free' && cleanPlan !== 'Free') {
    expiryDate = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
  }

  let updatedDoc = null;
  if (isDbConnected()) {
    try {
      const setFields = {
        currentPlan: cleanPlan,
        subscriptionTier: cleanTier,
        subscriptionExpiry: expiryDate,
        isPro: cleanTier !== 'free' || isAdmin,
        updatedAt: new Date(),
      };
      if (isAdmin) {
        setFields.isSuperAdmin = true;
      }

      updatedDoc = await User.findOneAndUpdate(
        { email: cleanEmail },
        { $set: setFields },
        { new: true, upsert: true }
      );
      console.log(`[MongoDB] Updated subscription plan for ${cleanEmail} -> ${cleanPlan} (${cleanTier}), expires: ${expiryDate}, isSuperAdmin: ${isAdmin}`);
    } catch (err) {
      console.warn('[MongoDB] updateSubscriptionPlan error:', err.message);
    }
  }

  const localUsers = readLocalUsers(app);
  const existingIdx = localUsers.findIndex((u) => u.email && (isAdmin ? isSuperAdminEmail(u.email) : u.email.toLowerCase() === cleanEmail));
  if (existingIdx !== -1) {
    localUsers[existingIdx] = {
      ...localUsers[existingIdx],
      currentPlan: cleanPlan,
      subscriptionTier: cleanTier,
      subscriptionExpiry: expiryDate ? expiryDate.toISOString() : null,
      isPro: cleanTier !== 'free' || isAdmin,
      isSuperAdmin: isAdmin,
      updatedAt: new Date().toISOString(),
    };
  }
  saveLocalUsers(app, localUsers);

  return {
    success: true,
    currentPlan: cleanPlan,
    subscriptionTier: cleanTier,
    subscriptionExpiry: expiryDate,
    isSuperAdmin: isAdmin,
    user: updatedDoc || (existingIdx !== -1 ? localUsers[existingIdx] : null),
  };
}

// Helper: Resolve User by ObjectId, email, or customUsername
async function findUser(identifier) {
  if (!identifier) return null;
  const str = String(identifier).trim();

  if (isDbConnected()) {
    try {
      let doc = null;
      if (mongoose.Types.ObjectId.isValid(str) && str.length === 24) {
        doc = await User.findById(str);
      }
      if (!doc) {
        doc = await User.findOne({
          $or: [
            { email: str.toLowerCase() },
            { customUsername: { $regex: new RegExp(`^${escapeRegex(str)}$`, 'i') } },
          ],
        });
      }
      if (doc) {
        return checkAndApplySubscriptionExpiry(doc);
      }
    } catch (_e) {}
  }
  return null;
}

// ==========================================
// Username Validation & Updates (Preserved)
// ==========================================
async function checkUsername(app, username, userEmail = '') {
  if (!username || typeof username !== 'string') {
    return { available: false, error: 'Username must be a valid non-empty string' };
  }

  const clean = username.trim().toLowerCase();
  const usernameRegex = /^[a-z0-9_]{3,24}$/;
  if (!usernameRegex.test(clean)) {
    return {
      available: false,
      error: 'Username must be 3-24 characters and only contain letters, numbers, and underscores',
    };
  }

  const reserved = ['admin', 'root', 'musify', 'moderator', 'system', 'official', 'pro', 'guest'];
  if (reserved.includes(clean)) {
    return { available: false, error: 'Username already taken' };
  }

  if (isDbConnected()) {
    try {
      const existing = await User.findOne({
        customUsername: { $regex: new RegExp(`^${escapeRegex(clean)}$`, 'i') },
      });

      if (existing) {
        if (userEmail && existing.email && existing.email.toLowerCase() === userEmail.toLowerCase()) {
          return { available: true, isCurrent: true };
        }
        return { available: false, error: 'Username already taken' };
      }
      return { available: true };
    } catch (err) {
      console.warn('[MongoDB] Query error, falling back to local store check:', err.message);
    }
  }

  const localUsers = readLocalUsers(app);
  const found = localUsers.find(
    (u) => u.customUsername && u.customUsername.toLowerCase() === clean
  );

  if (found) {
    if (userEmail && found.email && found.email.toLowerCase() === userEmail.toLowerCase()) {
      return { available: true, isCurrent: true };
    }
    return { available: false, error: 'Username already taken' };
  }

  return { available: true };
}

async function updateUsername(app, { email, username, name, picture }) {
  if (!email) {
    return { success: false, error: 'User email is required' };
  }
  const cleanUsername = username?.trim();

  const availability = await checkUsername(app, cleanUsername, email);
  if (!availability.available && !availability.isCurrent) {
    return { success: false, error: availability.error || 'Username already taken' };
  }

  if (isDbConnected()) {
    try {
      await User.findOneAndUpdate(
        { email: email.toLowerCase() },
        {
          $set: {
            email: email.toLowerCase(),
            customUsername: cleanUsername,
            name: name || undefined,
            picture: picture || undefined,
            updatedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );
      console.log(`[MongoDB] Updated username for ${email} -> @${cleanUsername}`);
    } catch (err) {
      console.warn('[MongoDB] Save warning:', err.message);
    }
  }

  const localUsers = readLocalUsers(app);
  const existingIdx = localUsers.findIndex((u) => u.email && u.email.toLowerCase() === email.toLowerCase());
  if (existingIdx !== -1) {
    localUsers[existingIdx] = {
      ...localUsers[existingIdx],
      customUsername: cleanUsername,
      name: name || localUsers[existingIdx].name,
      picture: picture || localUsers[existingIdx].picture,
      updatedAt: new Date().toISOString(),
    };
  } else {
    localUsers.push({
      _id: new mongoose.Types.ObjectId().toString(),
      email: email.toLowerCase(),
      customUsername: cleanUsername,
      name: name || 'Musify User',
      picture: picture || '',
      friends: [],
      friendRequests: [],
      createdAt: new Date().toISOString(),
    });
  }
  saveLocalUsers(app, localUsers);

  return { success: true, customUsername: cleanUsername };
}

// ==========================================
// User Profile Persistence & Google OAuth Sync
// ==========================================

/**
 * Save or Update Google OAuth User in MongoDB Atlas & Local Store
 */
async function saveOrUpdateGoogleUser(app, { email, name, username, customDisplayName, picture, googleId }) {
  if (!email) return null;
  const cleanEmail = String(email).toLowerCase().trim();
  const defaultUsername = username || name || cleanEmail.split('@')[0];
  const displayName = customDisplayName || name || defaultUsername;
  const isAdmin = isSuperAdminEmail(cleanEmail);

  if (isDbConnected()) {
    try {
      let user = await User.findOne({ email: cleanEmail });
      if (user && user.isBanned) {
        console.warn(`[MongoDB] Access denied: User ${cleanEmail} is banned`);
        return { isBanned: true, error: 'This account has been suspended by an administrator.' };
      }
      if (!user) {
        const customHandle = defaultUsername
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .slice(0, 24);

        user = await User.create({
          email: cleanEmail,
          name: name || 'Google User',
          username: defaultUsername,
          customDisplayName: displayName,
          customUsername: customHandle,
          picture: picture || '',
          googleId: googleId || '',
          currentPlan: isAdmin ? 'Musify' : 'Free',
          subscriptionTier: isAdmin ? 'musify' : 'free',
          subscriptionExpiry: isAdmin ? SUPER_ADMIN_EXPIRY : null,
          isPro: isAdmin ? true : false,
          isSuperAdmin: isAdmin,
          friends: [],
          friendRequests: [],
        });
        console.log(`[MongoDB] Created persistent profile for ${cleanEmail} (@${user.customUsername}), isSuperAdmin: ${isAdmin}`);
      } else {
        if (isAdmin) {
          user.isSuperAdmin = true;
          user.subscriptionExpiry = SUPER_ADMIN_EXPIRY;
        }
        checkAndApplySubscriptionExpiry(user);
        if (name && (!user.name || user.name === 'Musify User' || user.name === 'Google User')) {
          user.name = name;
        }
        if (!user.username) {
          user.username = defaultUsername;
        }
        if (!user.customDisplayName && displayName) {
          user.customDisplayName = displayName;
        }
        if (googleId) user.googleId = googleId;
        if (picture && (!user.picture || user.picture.includes('unsplash'))) {
          user.picture = picture;
        }
        await user.save();
        console.log(`[MongoDB] Synced persistent profile for ${cleanEmail} (customDisplayName: "${user.customDisplayName}", isSuperAdmin: ${user.isSuperAdmin})`);
      }
      return user.toObject ? user.toObject() : user;
    } catch (err) {
      console.warn('[MongoDB] saveOrUpdateGoogleUser error:', err.message);
    }
  }

  // Local JSON fallback store
  const localUsers = readLocalUsers(app);
  let existing = localUsers.find((u) => u.email && (isAdmin ? isSuperAdminEmail(u.email) : u.email.toLowerCase() === cleanEmail));
  if (existing) {
    existing.name = name || existing.name;
    existing.username = existing.username || defaultUsername;
    existing.customDisplayName = existing.customDisplayName || displayName;
    existing.picture = picture || existing.picture;
    existing.googleId = googleId || existing.googleId;
    if (isAdmin) {
      existing.isSuperAdmin = true;
      existing.subscriptionExpiry = SUPER_ADMIN_EXPIRY.toISOString();
    }
    existing.updatedAt = new Date().toISOString();
  } else {
    existing = {
      _id: new mongoose.Types.ObjectId().toString(),
      email: cleanEmail,
      name: name || 'Google User',
      username: defaultUsername,
      customDisplayName: displayName,
      customUsername: defaultUsername
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 24),
      picture: picture || '',
      googleId: googleId || '',
      friends: [],
      friendRequests: [],
      isPro: isAdmin ? true : false,
      isSuperAdmin: isAdmin,
      currentPlan: isAdmin ? 'Musify' : 'Free',
      subscriptionTier: isAdmin ? 'musify' : 'free',
      subscriptionExpiry: isAdmin ? SUPER_ADMIN_EXPIRY.toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    localUsers.push(existing);
  }
  saveLocalUsers(app, localUsers);
  return existing;
}

/**
 * Update Profile Details (customDisplayName, name, phoneNumber, picture, etc.)
 */
async function updateProfile(app, updates = {}) {
  const { email, customDisplayName, name, phoneNumber, picture, avatar } = updates;
  if (!email) {
    return { success: false, error: 'User email is required to update profile' };
  }
  const cleanEmail = String(email).toLowerCase().trim();

  let updatedDoc = null;
  if (isDbConnected()) {
    try {
      const setFields = { updatedAt: new Date() };
      if (customDisplayName !== undefined) setFields.customDisplayName = String(customDisplayName).trim();
      if (name !== undefined) setFields.name = String(name).trim();
      if (phoneNumber !== undefined) setFields.phoneNumber = String(phoneNumber).trim();
      if (picture || avatar) setFields.picture = picture || avatar;

      updatedDoc = await User.findOneAndUpdate(
        { email: cleanEmail },
        { $set: setFields },
        { new: true, upsert: true }
      );
      console.log(`[MongoDB] Successfully persisted profile update for ${cleanEmail}:`, setFields);
    } catch (err) {
      console.warn('[MongoDB] updateProfile error:', err.message);
    }
  }

  // Local fallback store
  const localUsers = readLocalUsers(app);
  const existingIdx = localUsers.findIndex((u) => u.email && u.email.toLowerCase() === cleanEmail);
  if (existingIdx !== -1) {
    localUsers[existingIdx] = {
      ...localUsers[existingIdx],
      ...(customDisplayName !== undefined ? { customDisplayName: String(customDisplayName).trim() } : {}),
      ...(name !== undefined ? { name: String(name).trim() } : {}),
      ...(phoneNumber !== undefined ? { phoneNumber: String(phoneNumber).trim() } : {}),
      ...(picture || avatar ? { picture: picture || avatar } : {}),
      updatedAt: new Date().toISOString(),
    };
  } else {
    localUsers.push({
      _id: new mongoose.Types.ObjectId().toString(),
      email: cleanEmail,
      name: name || 'Musify User',
      customDisplayName: customDisplayName || '',
      phoneNumber: phoneNumber || '',
      picture: picture || avatar || '',
      friends: [],
      friendRequests: [],
      createdAt: new Date().toISOString(),
    });
  }
  saveLocalUsers(app, localUsers);

  return {
    success: true,
    user: updatedDoc || localUsers[existingIdx !== -1 ? existingIdx : localUsers.length - 1],
    profile: {
      email: cleanEmail,
      customDisplayName: customDisplayName !== undefined ? String(customDisplayName).trim() : '',
      name: name || '',
    },
  };
}

// ==========================================
// Task 1 & 3: Social & Friends/Groups DB Operations
// ==========================================

/**
 * Get Friends List for a User
 */
async function getFriendsList(identifier) {
  if (isDbConnected()) {
    try {
      const user = await findUser(identifier);
      if (!user) return { success: false, error: 'User not found', friends: [] };

      await user.populate({
        path: 'friends',
        select: 'name customUsername email picture isPro createdAt',
      });

      return {
        success: true,
        friends: user.friends || [],
      };
    } catch (err) {
      console.warn('[MongoDB] getFriendsList error:', err.message);
    }
  }

  // Fallback to local
  return { success: true, friends: [] };
}

/**
 * Get Incoming Friend Requests for a User
 */
async function getFriendRequests(identifier) {
  if (isDbConnected()) {
    try {
      const user = await findUser(identifier);
      if (!user) return { success: false, error: 'User not found', requests: [] };

      await user.populate({
        path: 'friendRequests',
        select: 'name customUsername email picture',
      });

      return {
        success: true,
        requests: user.friendRequests || [],
      };
    } catch (err) {
      console.warn('[MongoDB] getFriendRequests error:', err.message);
    }
  }
  return { success: true, requests: [] };
}

/**
 * Send Friend Request (adds sender's ObjectId to target user's friendRequests)
 */
async function sendFriendRequest(senderIdentifier, targetIdentifier) {
  if (!senderIdentifier || !targetIdentifier) {
    return { success: false, error: 'Both sender and target user are required' };
  }

  if (isDbConnected()) {
    try {
      const sender = await findUser(senderIdentifier);
      const target = await findUser(targetIdentifier);

      if (!sender) return { success: false, error: 'Sender user account not found' };
      if (!target) return { success: false, error: 'Target user not found' };

      if (sender._id.equals(target._id)) {
        return { success: false, error: 'Cannot send friend request to yourself' };
      }

      // Check if already friends
      if (sender.friends.some((f) => f.equals(target._id))) {
        return { success: false, error: 'Already friends with this user' };
      }

      // Check if request already pending
      if (target.friendRequests.some((r) => r.equals(sender._id))) {
        return { success: false, error: 'Friend request already sent and pending' };
      }

      target.friendRequests.push(sender._id);
      await target.save();

      return {
        success: true,
        message: `Friend request sent to @${target.customUsername || target.name}`,
        targetId: target._id,
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  return { success: true, message: 'Friend request sent (offline mode)' };
}

/**
 * Respond to Friend Request (Accept / Decline)
 */
async function respondFriendRequest(userIdOrEmail, requesterId, action) {
  if (!userIdOrEmail || !requesterId) {
    return { success: false, error: 'Missing user or requester ID' };
  }

  if (isDbConnected()) {
    try {
      const user = await findUser(userIdOrEmail);
      const requester = await findUser(requesterId);

      if (!user || !requester) {
        return { success: false, error: 'User or requester not found' };
      }

      // Remove from friendRequests array
      user.friendRequests = user.friendRequests.filter((id) => !id.equals(requester._id));

      if (action === 'accept') {
        if (!user.friends.some((id) => id.equals(requester._id))) {
          user.friends.push(requester._id);
        }
        if (!requester.friends.some((id) => id.equals(user._id))) {
          requester.friends.push(user._id);
        }
        await requester.save();
      }

      await user.save();
      return { success: true, action, friend: requester };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  return { success: true, action };
}

/**
 * Remove a Friend (Delete)
 */
async function removeFriend(userIdOrEmail, friendId) {
  if (!userIdOrEmail || !friendId) {
    return { success: false, error: 'User ID and Friend ID are required' };
  }

  if (isDbConnected()) {
    try {
      const user = await findUser(userIdOrEmail);
      const friend = await findUser(friendId);

      if (user) {
        user.friends = (user.friends || []).filter((id) => friend ? !id.equals(friend._id) : String(id) !== String(friendId));
        await user.save();
      }
      if (friend && user) {
        friend.friends = (friend.friends || []).filter((id) => !id.equals(user._id));
        await friend.save();
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  return { success: true };
}

/**
 * Create a new Group
 */
async function createGroup(creatorIdentifier, { name, avatar = '', memberIds = [] }) {
  if (!name || !name.trim()) {
    return { success: false, error: 'Group name is required' };
  }

  if (isDbConnected()) {
    try {
      const creator = await findUser(creatorIdentifier);
      if (!creator) return { success: false, error: 'Creator user not found' };

      // Ensure creator is in members and admins
      const membersSet = new Set([creator._id.toString()]);
      for (const mId of memberIds) {
        if (mongoose.Types.ObjectId.isValid(mId)) {
          membersSet.add(mId.toString());
        }
      }

      const newGroup = await Group.create({
        name: name.trim(),
        avatar: avatar || '',
        members: Array.from(membersSet).map((id) => new mongoose.Types.ObjectId(id)),
        admins: [creator._id],
      });

      return {
        success: true,
        group: newGroup,
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  return {
    success: true,
    group: {
      _id: new mongoose.Types.ObjectId().toString(),
      name: name.trim(),
      avatar,
      members: [],
      admins: [],
    },
  };
}

/**
 * Get all Groups where User is a member
 */
async function getUserGroups(userIdOrEmail) {
  if (isDbConnected()) {
    try {
      const user = await findUser(userIdOrEmail);
      if (!user) return { success: false, error: 'User not found', groups: [] };

      const groups = await Group.find({ members: user._id })
        .populate('members', 'name customUsername picture email')
        .populate('admins', 'name customUsername picture email')
        .sort({ updatedAt: -1 });

      return { success: true, groups };
    } catch (err) {
      return { success: false, error: err.message, groups: [] };
    }
  }

  return { success: true, groups: [] };
}

/**
 * Get Single Group Details
 */
async function getGroupDetails(groupId, memberId) {
  if (isDbConnected()) {
    try {
      const group = await Group.findOne({ _id: groupId, members: memberId })
        .populate('members', 'name customUsername picture email')
        .populate('admins', 'name customUsername picture email');

      if (!group) return { success: false, error: 'Group not found' };
      return { success: true, group };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
  return { success: false, error: 'Database not connected' };
}

/**
 * Save Message to MongoDB
 */
async function saveMessage({ senderId, receiverId = null, groupId = null, content }) {
  if (!content || !content.trim()) {
    return { success: false, error: 'Message content cannot be empty' };
  }
  if (!senderId) {
    return { success: false, error: 'Sender ID is required' };
  }

  if (isDbConnected()) {
    try {
      const sender = await findUser(senderId);
      if (!sender) return { success: false, error: 'Sender user not found' };

      let recId = null;
      if (receiverId) {
        const receiver = await findUser(receiverId);
        recId = receiver ? receiver._id : null;
      }

      let grpId = null;
      if (groupId && mongoose.Types.ObjectId.isValid(groupId)) {
        grpId = new mongoose.Types.ObjectId(groupId);
        if (!await Group.exists({ _id: grpId, members: sender._id })) return { success: false, error: 'Group access denied' };
      }
      if (!grpId && !recId) return { success: false, error: 'Message recipient required' };
      if (typeof content !== 'string' || content.length > 5000) return { success: false, error: 'Invalid message' };

      const msg = await Message.create({
        senderId: sender._id,
        receiverId: recId,
        groupId: grpId,
        content: content.trim(),
        timestamp: new Date(),
      });

      await msg.populate('senderId', 'name customUsername picture email');

      return { success: true, message: msg };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  return {
    success: true,
    message: {
      _id: new mongoose.Types.ObjectId().toString(),
      senderId,
      receiverId,
      groupId,
      content,
      timestamp: new Date(),
    },
  };
}

/**
 * Get Conversation Messages
 */
async function getMessages({ groupId = null, user1Id = null, user2Id = null, limit = 50 }) {
  if (isDbConnected()) {
    try {
      let query;
      if (groupId) {
        const member = await findUser(user1Id);
        if (!member || !await Group.exists({ _id: groupId, members: member._id })) return { success: false, messages: [] };
        query = { groupId };
      } else if (user1Id && user2Id) {
        const u1 = await findUser(user1Id);
        const u2 = await findUser(user2Id);
        if (u1 && u2) {
          query = {
            groupId: null,
            $or: [
              { senderId: u1._id, receiverId: u2._id },
              { senderId: u2._id, receiverId: u1._id },
            ],
          };
        }
      }

      if (!query) return { success: false, messages: [] };
      const messages = await Message.find(query)
        .sort({ timestamp: 1 })
        .limit(limit)
        .populate('senderId', 'name customUsername picture email');

      return { success: true, messages };
    } catch (err) {
      return { success: false, error: err.message, messages: [] };
    }
  }

  return { success: true, messages: [] };
}

// ==========================================
// Task 4: Secure Admin Operations & User Management
// ==========================================
async function getAllUsers(app, callerEmail) {
  if (!isSuperAdminEmail(callerEmail)) {
    return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403, users: [] };
  }

  if (isDbConnected()) {
    try {
      const users = await User.find({})
        .sort({ createdAt: -1 })
        .select('_id email name username customDisplayName customUsername currentPlan subscriptionTier isPro isSuperAdmin isBanned picture createdAt subscriptionExpiry')
        .lean();
      return { success: true, users: users || [] };
    } catch (err) {
      console.warn('[MongoDB] getAllUsers error:', err.message);
    }
  }

  const localUsers = readLocalUsers(app);
  return {
    success: true,
    users: localUsers.map((u) => ({
      _id: u._id,
      email: u.email,
      name: u.name,
      username: u.username,
      customDisplayName: u.customDisplayName,
      customUsername: u.customUsername,
      currentPlan: u.currentPlan || 'Free',
      subscriptionTier: u.subscriptionTier || 'free',
      isPro: Boolean(u.isPro),
      isSuperAdmin: Boolean(isSuperAdminEmail(u.email)),
      isBanned: Boolean(u.isBanned),
      picture: u.picture || '',
      createdAt: u.createdAt,
      subscriptionExpiry: u.subscriptionExpiry,
    })),
  };
}

async function adminUpdateUserPlan(app, callerEmail, { targetEmail, targetUserId, plan, tier }) {
  if (!isSuperAdminEmail(callerEmail)) {
    return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
  }

  const cleanEmail = targetEmail ? String(targetEmail).toLowerCase().trim() : null;
  const cleanPlan = plan ? String(plan).trim() : 'Free';
  const cleanTier = tier ? String(tier).toLowerCase().trim() : 'free';

  if (isDbConnected()) {
    try {
      const query = targetUserId ? { _id: targetUserId } : { email: cleanEmail };
      const user = await User.findOne(query);
      if (!user) {
        return { success: false, error: 'User not found in database' };
      }

      user.currentPlan = cleanPlan;
      user.subscriptionTier = cleanTier;
      user.isPro = cleanTier !== 'free' || isSuperAdminEmail(user.email);
      if (isSuperAdminEmail(user.email)) {
        user.subscriptionExpiry = SUPER_ADMIN_EXPIRY;
      } else if (cleanTier !== 'free') {
        user.subscriptionExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      }
      user.updatedAt = new Date();
      await user.save();
      console.log(`[Admin] Overwrote plan for ${user.email} -> ${cleanPlan} (${cleanTier})`);
      return { success: true, user: user.toObject ? user.toObject() : user };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  const localUsers = readLocalUsers(app);
  const idx = localUsers.findIndex((u) => (targetUserId && String(u._id) === String(targetUserId)) || (cleanEmail && u.email?.toLowerCase() === cleanEmail));
  if (idx !== -1) {
    localUsers[idx].currentPlan = cleanPlan;
    localUsers[idx].subscriptionTier = cleanTier;
    localUsers[idx].subscriptionExpiry = isSuperAdminEmail(localUsers[idx].email) ? SUPER_ADMIN_EXPIRY :
      cleanTier === 'free' ? null : new Date(Date.now() + 30 * 86400000).toISOString();
    localUsers[idx].isPro = cleanTier !== 'free' || isSuperAdminEmail(localUsers[idx].email);
    localUsers[idx].updatedAt = new Date().toISOString();
    saveLocalUsers(app, localUsers);
    return { success: true, user: localUsers[idx] };
  }

  return { success: false, error: 'User not found' };
}

async function adminToggleUserBan(app, callerEmail, { targetEmail, targetUserId, isBanned }) {
  if (!isSuperAdminEmail(callerEmail)) {
    return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
  }

  const cleanEmail = targetEmail ? String(targetEmail).toLowerCase().trim() : null;
  if (cleanEmail && isSuperAdminEmail(cleanEmail)) {
    return { success: false, error: 'Security constraint: Cannot ban the Super Admin / Developer', statusCode: 400 };
  }

  const banStatus = Boolean(isBanned);

  if (isDbConnected()) {
    try {
      const query = targetUserId ? { _id: targetUserId } : { email: cleanEmail };
      const user = await User.findOne(query);
      if (!user) {
        return { success: false, error: 'User not found' };
      }
      if (isSuperAdminEmail(user.email)) {
        return { success: false, error: 'Cannot ban Super Admin account' };
      }
      user.isBanned = banStatus;
      user.updatedAt = new Date();
      await user.save();
      console.log(`[Admin] Set ban status for ${user.email} -> ${banStatus}`);
      return { success: true, isBanned: banStatus, email: user.email, user: user.toObject ? user.toObject() : user };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  const localUsers = readLocalUsers(app);
  const idx = localUsers.findIndex((u) => (targetUserId && String(u._id) === String(targetUserId)) || (cleanEmail && u.email?.toLowerCase() === cleanEmail));
  if (idx !== -1) {
    if (isSuperAdminEmail(localUsers[idx].email)) {
      return { success: false, error: 'Cannot ban Super Admin account' };
    }
    localUsers[idx].isBanned = banStatus;
    localUsers[idx].updatedAt = new Date().toISOString();
    saveLocalUsers(app, localUsers);
    return { success: true, isBanned: banStatus, email: localUsers[idx].email, user: localUsers[idx] };
  }

  return { success: false, error: 'User not found' };
}

async function adminRemoveUser(app, callerEmail, { targetUserId, targetEmail }) {
  if (!isSuperAdminEmail(callerEmail)) {
    return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
  }

  const cleanEmail = targetEmail ? String(targetEmail).toLowerCase().trim() : null;
  if (cleanEmail && isSuperAdminEmail(cleanEmail)) {
    return { success: false, error: 'Security constraint: Cannot delete the Super Admin / Developer account', statusCode: 400 };
  }

  if (isDbConnected()) {
    try {
      const query = targetUserId ? { _id: targetUserId } : { email: cleanEmail };
      const user = await User.findOne(query);
      if (!user) {
        return { success: false, error: 'User not found in database', statusCode: 404 };
      }

      if (isSuperAdminEmail(user.email)) {
        return { success: false, error: 'Cannot delete Super Admin account', statusCode: 400 };
      }

      const deletedUserId = user._id;
      const deletedUserEmail = user.email;

      // 1. Permanent hard delete of user document
      await User.findByIdAndDelete(deletedUserId);

      // 2. Cascade cleanup: Remove user from friends and friendRequests of all other users
      await User.updateMany(
        {},
        {
          $pull: {
            friends: deletedUserId,
            friendRequests: deletedUserId,
          },
        }
      );

      // 3. Cascade cleanup: Remove user from groups (members & admins)
      await Group.updateMany(
        {},
        {
          $pull: {
            members: deletedUserId,
            admins: deletedUserId,
          },
        }
      );

      console.log(`[Admin] Permanently deleted user ${deletedUserEmail} (ID: ${deletedUserId}) and completed cascade cleanup`);

      // 4. Also clean up from local fallback store
      const localUsers = readLocalUsers(app);
      const filtered = localUsers.filter((u) => String(u._id) !== String(deletedUserId) && u.email?.toLowerCase() !== deletedUserEmail.toLowerCase());
      saveLocalUsers(app, filtered);

      return {
        success: true,
        message: 'User removed permanently',
        deletedUserId: String(deletedUserId),
        deletedUserEmail,
      };
    } catch (err) {
      console.error('[Admin] Error deleting user:', err);
      return { success: false, error: err.message };
    }
  }

  // Local JSON fallback store hard delete
  const localUsers = readLocalUsers(app);
  const targetIdx = localUsers.findIndex(
    (u) => (targetUserId && String(u._id) === String(targetUserId)) || (cleanEmail && u.email?.toLowerCase() === cleanEmail)
  );

  if (targetIdx !== -1) {
    const target = localUsers[targetIdx];
    if (isSuperAdminEmail(target.email)) {
      return { success: false, error: 'Cannot delete Super Admin account', statusCode: 400 };
    }
    localUsers.splice(targetIdx, 1);
    saveLocalUsers(app, localUsers);
    console.log(`[Admin] Removed user ${target.email} from local storage`);
    return {
      success: true,
      message: 'User removed permanently',
      deletedUserId: String(target._id),
      deletedUserEmail: target.email,
    };
  }

  return { success: false, error: 'User not found in storage', statusCode: 404 };
}

module.exports = {
  mongoose,
  User,
  Group,
  Message,
  initMongoDB,
  getAccountRecord,
  checkUsername,
  updateUsername,
  saveOrUpdateGoogleUser,
  updateProfile,
  updateSubscriptionPlan,
  checkAndApplySubscriptionExpiry,
  getAllUsers,
  adminUpdateUserPlan,
  adminToggleUserBan,
  adminRemoveUser,
  isDbConnected,
  isSuperAdminEmail,
  SUPER_ADMIN_EXPIRY,
  findUser,
  getFriendsList,
  getFriendRequests,
  sendFriendRequest,
  respondFriendRequest,
  removeFriend,
  createGroup,
  getUserGroups,
  getGroupDetails,
  saveMessage,
  getMessages,
};
