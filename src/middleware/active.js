const { User } = require('../models');

// Blocks accounts an admin has disabled. Use after requireUser.
async function requireActive(req, res, next) {
  try {
    const user = await User.findOne({ user_id: req.auth.userId }).lean();
    if (user?.disabled) return res.status(403).json({ error: 'Your account has been disabled' });
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireActive };
