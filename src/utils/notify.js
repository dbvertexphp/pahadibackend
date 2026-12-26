const { Notification, User, Agent, getNextId } = require('../models');
const { sendPush } = require('./push');

async function save(userId, userType, senderId, message, productId) {
  await Notification.create({
    id: await getNextId('notifications'),
    user_id: userId,
    user_type: userType,
    sender_id: senderId,
    product_id: productId,
    message,
    read_status: 0,
    created: new Date(),
  });
}

async function notifyUser(userId, senderId, message, productId = 0, type = 'other') {
  await save(userId, 'user', senderId, message, productId);
  const user = await User.findOne({ user_id: userId }).lean();
  sendPush(user?.device_id, type, message);
}

// Tells the agent who referred this user. Does nothing for users without a valid code.
async function notifyAgentOf(userId, message, productId = 0) {
  const user = await User.findOne({ user_id: userId }).lean();
  if (!user?.agentcode) return;
  const agent = await Agent.findOne({ agent_code: user.agentcode }).lean();
  if (!agent) return;
  const text = `${user.username || user.phone}: ${message}`;
  await save(agent.id, 'agent', userId, text, productId);
  sendPush(agent.device_id, 'other', text);
}

module.exports = { notifyUser, notifyAgentOf };
