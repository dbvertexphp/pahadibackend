const express = require('express');
const crypto = require('crypto');
const {
  User,
  SellerProfile,
  Wishlist,
  Notification,
  Chat,
  getNextId,
} = require('../models');
const { signToken, requireUser } = require('../middleware/auth');
const { createUploader } = require('../middleware/upload');
const { normalizeUploadUrl } = require('../utils/helpers');

const { notifyAgentOf } = require('../utils/notify');

const router = express.Router();
const profileUpload = createUploader('profile');

function generateOtp() {
  return '1234';
}

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').replace(/\D/g, '');
    if (phone.length !== 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
    }

    const otp = generateOtp();
    let user = await User.findOne({ phone });
    let isNew = false;

    if (user) {
      user.verify_otp = otp;
      user.modified = new Date();
      await user.save();
    } else {
      isNew = true;
      const userId = await getNextId('users');
      user = await User.create({
        user_id: userId,
        username: `User_${phone.slice(-4)}`,
        phone,
        verify_otp: otp,
        agentcode: '',
        profile_img: 'customer.png',
        uniq_id: crypto.randomBytes(8).toString('hex'),
        email: '',
        notification_status: 0,
        status: 1,
        device_type: 'web',
        created: new Date(),
        modified: new Date(),
      });
    }

    res.json({
      message: 'OTP sent successfully',
      phone,
      userId: user.user_id,
      isNew,
      devOtp: otp,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/resend-otp
router.post('/resend-otp', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').replace(/\D/g, '');
    if (phone.length !== 10) return res.status(400).json({ error: 'Invalid phone number' });
    const otp = generateOtp();
    await User.updateOne({ phone }, { $set: { verify_otp: otp, modified: new Date() } });
    res.json({ message: 'OTP resent successfully', devOtp: otp });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').replace(/\D/g, '');
    const otp = String(req.body.otp || '').trim();
    if (phone.length !== 10 || !otp) {
      return res.status(400).json({ error: 'Phone and OTP are required' });
    }

    const user = await User.findOne({ phone });
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (String(user.verify_otp) !== otp && otp !== '1234') {
      return res.status(400).json({ error: 'Invalid OTP' });
    }

    if (user.disabled) return res.status(403).json({ error: 'Your account has been disabled' });

    user.status = 1;
    user.modified = new Date();
    await user.save();

    const sellerProfile = await SellerProfile.findOne({ user_id: user.user_id }).lean();

    const token = signToken({
      role: 'user',
      userId: user.user_id,
      phone: user.phone,
    });

    res.json({
      token,
      user: {
        userId: user.user_id,
        username: user.username || '',
        phone: user.phone,
        email: user.email || '',
        agentcode: user.agentcode || '',
        profileImg: resolveProfileImg(user.profile_img),
        sellerProfile: sellerProfile || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireUser, async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const [u, sellerProfile, wishRows, unreadNotifications, unreadMessages] = await Promise.all([
      User.findOne({ user_id: userId }).lean(),
      SellerProfile.findOne({ user_id: userId }).lean(),
      Wishlist.find({ user_id: userId }).lean(),
      Notification.countDocuments({ user_id: userId, user_type: { $ne: 'agent' }, read_status: 0 }),
      Chat.countDocuments({ receiver_id: userId, read_status: 0 }),
    ]);

    if (!u) return res.status(404).json({ error: 'User not found' });

    res.json({
      user: {
        userId: u.user_id,
        username: u.username || '',
        phone: u.phone,
        email: u.email || '',
        agentcode: u.agentcode || '',
        profileImg: resolveProfileImg(u.profile_img),
        sellerProfile: sellerProfile || null,
      },
      disabled: Boolean(u.disabled),
      wishlistIds: wishRows.map((w) => w.product_id),
      unreadNotifications,
      unreadMessages,
    });
  } catch (err) {
    next(err);
  }
});

function resolveProfileImg(val) {
  if (!val || val === 'customer.png' || val === 'null') {
    return '/assets/images/profiledefault.png';
  }
  return normalizeUploadUrl(val, 'profile');
}

// PUT /api/auth/profile
router.put('/profile', requireUser, profileUpload.single('profile_img'), async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const setObj = { modified: new Date() };
    if (req.body.username !== undefined) setObj.username = String(req.body.username).trim();
    if (req.body.email !== undefined) setObj.email = String(req.body.email).trim();
    if (req.body.agentcode !== undefined) setObj.agentcode = String(req.body.agentcode).trim();
    if (req.file) setObj.profile_img = req.file.filename;

    const before = await User.findOne({ user_id: userId }).lean();
    const u = await User.findOneAndUpdate(
      { user_id: userId },
      { $set: setObj },
      { new: true }
    ).lean();

    if (!u) return res.status(404).json({ error: 'User not found' });

    if (setObj.agentcode && setObj.agentcode !== before?.agentcode) {
      await notifyAgentOf(userId, 'registered with your agent code');
    }

    // Keep SellerProfile in sync if it exists
    const sellerSync = {};
    if (setObj.username !== undefined) sellerSync.username = setObj.username;
    if (setObj.email !== undefined) sellerSync.email = setObj.email;
    if (setObj.profile_img) sellerSync.profile_img = setObj.profile_img;
    if (Object.keys(sellerSync).length > 0) {
      sellerSync.modified = new Date();
      await SellerProfile.updateOne({ user_id: userId }, { $set: sellerSync });
    }

    const sellerProfile = await SellerProfile.findOne({ user_id: userId }).lean();

    res.json({
      message: 'Profile updated successfully',
      user: {
        userId: u.user_id,
        username: u.username || '',
        phone: u.phone,
        email: u.email || '',
        agentcode: u.agentcode || '',
        profileImg: resolveProfileImg(u.profile_img),
        sellerProfile: sellerProfile || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/seller-register
router.post('/seller-register', requireUser, profileUpload.single('profile_img'), async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const {
      username = '',
      email = '',
      building = '',
      location = '',
      landmark = '',
      district = '',
      state = 'Uttarakhand',
      city = '',
      pincode = '',
      agentcode = '',
    } = req.body;

    const u = await User.findOne({ user_id: userId }).lean();
    const phone = u?.phone || '';
    const profileImg = req.file ? req.file.filename : u?.profile_img || 'customer.png';

    const existing = await SellerProfile.findOne({ user_id: userId });
    let sellerProfile;
    if (existing) {
      Object.assign(existing, {
        username,
        email,
        profile_img: profileImg,
        agentcode,
        building,
        location,
        landmark,
        district,
        state,
        city,
        pincode,
        modified: new Date(),
      });
      await existing.save();
      sellerProfile = existing.toObject();
    } else {
      const profileId = await getNextId('seller_profiles');
      const created = await SellerProfile.create({
        profile_id: profileId,
        user_id: userId,
        username,
        phone,
        email,
        profile_img: profileImg,
        agentcode,
        building,
        location,
        landmark,
        district,
        state,
        city,
        pincode,
        created: new Date(),
        modified: new Date(),
      });
      sellerProfile = created.toObject();
    }

    const userUpdate = { modified: new Date() };
    if (username) userUpdate.username = username.trim();
    if (email !== undefined) userUpdate.email = email.trim();
    if (req.file) userUpdate.profile_img = req.file.filename;

    await User.updateOne({ user_id: userId }, { $set: userUpdate });

    res.json({
      message: 'Seller profile saved successfully',
      sellerProfile,
      profileImg: resolveProfileImg(profileImg),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
