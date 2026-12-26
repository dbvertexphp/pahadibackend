const { Notification, User } = require('../models');
const { normalizeUploadUrl } = require('./helpers');

// Notifications with the sender's details, for both users and agents.
async function listNotifications(filter) {
  const rows = await Notification.find(filter).sort({ id: -1 }).limit(50).lean();
  const ids = [...new Set(rows.map((n) => n.sender_id).filter(Boolean))];
  const senders = await User.find({ user_id: { $in: ids } }).lean();
  const byId = new Map(senders.map((u) => [u.user_id, u]));
  return rows.map((n) => {
    const u = byId.get(n.sender_id);
    return {
      id: n.id,
      senderId: n.sender_id,
      message: n.message,
      readStatus: n.read_status,
      created: n.created,
      productId: n.product_id || 0,
      isAdmin: !u,
      name: u?.username || u?.phone || 'Admin',
      phone: u?.phone || '',
      email: u?.email || '',
      avatar: u?.profile_img ? normalizeUploadUrl(u.profile_img, 'profile') : '',
    };
  });
}

module.exports = { listNotifications };
