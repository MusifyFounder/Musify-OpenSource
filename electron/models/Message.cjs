const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  // ObjectId of sending user (required)
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  // ObjectId of receiving user (optional, for 1-on-1 DMs)
  receiverId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  // ObjectId of group (optional, for group chats)
  groupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null,
  },
  // Message text content
  content: {
    type: String,
    required: true,
  },
  // Timestamp of message creation
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

// Indexing for rapid conversation retrieval
messageSchema.index({ senderId: 1, receiverId: 1, timestamp: -1 });
messageSchema.index({ groupId: 1, timestamp: -1 });

const Message = mongoose.models.Message || mongoose.model('Message', messageSchema);

module.exports = Message;
