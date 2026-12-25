const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    username: {
      type: String,
      trim: true,
    },
    customDisplayName: {
      type: String,
      trim: true,
      default: '',
    },
    customUsername: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    name: {
      type: String,
      default: 'Musify User',
    },
    picture: {
      type: String,
      default: '',
    },
    googleId: {
      type: String,
      sparse: true,
    },
    isPro: {
      type: Boolean,
      default: false,
    },
    // Subscription & Expiration Tracking (Soft-Lock Engine)
    currentPlan: {
      type: String,
      default: 'Free',
      trim: true,
    },
    subscriptionTier: {
      type: String,
      default: 'free',
      trim: true,
    },
    subscriptionExpiry: {
      type: Date,
      default: null,
    },
    // Super Admin / Developer Bypass Flag
    isSuperAdmin: {
      type: Boolean,
      default: false,
    },
    // Ban / Account Suspension Flag (Managed via Admin Panel)
    isBanned: {
      type: Boolean,
      default: false,
    },
    // Array of User ObjectIds who are friends
    friends: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    // Array of User ObjectIds who sent pending friend requests
    friendRequests: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Prevent re-compilation if model already compiled
const User = mongoose.models.User || mongoose.model('User', userSchema);

module.exports = User;
