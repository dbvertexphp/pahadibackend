const express = require('express');
const bcrypt = require('bcryptjs');
const { Agent, AgentPoint, User, Product } = require('../models');
const { signToken, requireAgent } = require('../middleware/auth');
const { verifyPassword, normalizeUploadUrl } = require('../utils/helpers');

const { listNotifications } = require('../utils/notificationList');

const router = express.Router();

// POST /api/agent/login
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const agent = await Agent.findOne({
      $or: [{ email }, { agent_mobile: email }],
    }).lean();

    if (!agent) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const ok = await verifyPassword(password, agent.password);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (req.body.device_id !== undefined) {
      await Agent.updateOne({ id: agent.id }, { $set: { device_id: String(req.body.device_id) } });
    }

    const token = signToken({
      role: 'agent',
      agentId: agent.id,
      agentCode: agent.agent_code,
      email: agent.email,
    });

    res.json({
      token,
      agent: {
        id: agent.id,
        name: agent.agent_name,
        code: agent.agent_code,
        mobile: agent.agent_mobile,
        email: agent.email,
        address: agent.address,
        avatar: agent.agent_file
          ? normalizeUploadUrl(agent.agent_file, 'agent')
          : '/assets/images/profiledefault.png',
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/dashboard
router.get('/dashboard', requireAgent, async (req, res, next) => {
  try {
    const [agent, pointDoc] = await Promise.all([
      Agent.findOne({ id: req.auth.agentId }).lean(),
      AgentPoint.findOne({}).lean(),
    ]);

    if (!agent) return res.status(404).json({ error: 'Agent not found' });

    const referredUsers = await User.find({ agentcode: agent.agent_code })
      .sort({ user_id: -1 })
      .lean();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayRegister = referredUsers.filter(
      (u) => u.created && new Date(u.created) >= startOfToday
    ).length;

    const userIds = referredUsers.map((u) => u.user_id);
    const prodCounts = userIds.length
      ? await Product.aggregate([
          { $match: { user_id: { $in: userIds } } },
          { $group: { _id: '$user_id', count: { $sum: 1 } } },
        ])
      : [];
    const prodCountMap = new Map(prodCounts.map((p) => [p._id, p.count]));

    const perRegister = Number(pointDoc?.per_register || 10);
    const totalPoints = referredUsers.length * perRegister;

    res.json({
      agent: {
        id: agent.id,
        name: agent.agent_name,
        code: agent.agent_code,
        mobile: agent.agent_mobile,
        email: agent.email,
        address: agent.address,
        created: agent.created,
      },
      stats: {
        registeredUsers: referredUsers.length,
        pointsPerUser: perRegister,
        totalPoints,
        todayRegister,
      },
      users: referredUsers.map((u) => ({
        userId: u.user_id,
        username: u.username || u.phone || '-',
        phone: u.phone,
        email: u.email,
        agentcode: u.agentcode,
        productCount: prodCountMap.get(u.user_id) || 0,
        created: u.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/agent/change-password
router.put('/change-password', requireAgent, async (req, res, next) => {
  try {
    const { currentPassword = '', newPassword = '' } = req.body;
    if (!currentPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'Current password and new password (min 4 chars) are required' });
    }

    const agent = await Agent.findOne({ id: req.auth.agentId });
    if (!agent) return res.status(404).json({ error: 'Agent not found' });

    const ok = await verifyPassword(currentPassword, agent.password);
    if (!ok) return res.status(400).json({ error: 'Current password is incorrect' });

    agent.password = await bcrypt.hash(newPassword, 10);
    await agent.save();
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', requireAgent, async (req, res, next) => {
  try {
    res.json({
      notifications: await listNotifications({ user_id: req.auth.agentId, user_type: 'agent' }),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
