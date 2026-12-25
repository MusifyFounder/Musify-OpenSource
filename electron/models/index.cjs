const mongoose = require('mongoose');
const User = require('./User.cjs');
const Group = require('./Group.cjs');
const Message = require('./Message.cjs');

module.exports = {
  mongoose,
  User,
  Group,
  Message,
};
