const fs = require('fs');
const express = require('express');
const {
  Product, ProductImage, ProductVideo, Category, Rating, Interest, Block,
  User, SellerProfile, Agent, getNextId,
} = require('../models');
const { requireUser, requireAdmin, optionalAuth } = require('../middleware/auth');
const { requireActive } = require('../middleware/active');
const { createUploader, VIDEOS } = require('../middleware/upload');
const { formatProductRow, normalizeUploadUrl } = require('../utils/helpers');
const { notifyUser } = require('../utils/notify');

const router = express.Router();
const videoUpload = createUploader('product', { extensions: VIDEOS, maxMb: 15 });
const user = [requireUser, requireActive];
const route = (fn) => (req, res, next) => fn(req, res).catch(next);

router.get('/agents/check/:code', route(async (req, res) => {
  const found = await Agent.exists({ agent_code: String(req.params.code) });
  res.json({ valid: Boolean(found) });
}));

router.get('/sellers/:userId', optionalAuth, route(async (req, res) => {
  const userId = Number(req.params.userId) || 0;
  const [profile, account] = await Promise.all([
    SellerProfile.findOne({ user_id: userId }).lean(),
    User.findOne({ user_id: userId }).lean(),
  ]);
  const s = profile || account;
  if (!s) return res.status(404).json({ error: 'Seller not found' });

  const rows = await Product.find({
    user_id: userId, status: 0, active_status: { $ne: 1 }, owner_deactivated: { $ne: 1 },
  }).sort({ id: -1 }).lean();
  const ids = rows.map((p) => p.id);
  const [cats, imgs, ratings] = await Promise.all([
    Category.find({}).lean(),
    ProductImage.find({ product_id: { $in: ids } }).sort({ id: 1 }).lean(),
    Rating.aggregate([
      { $match: { product_id: { $in: ids } } },
      { $group: { _id: '$product_id', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);
  const catMap = new Map(cats.map((c) => [c.id, c.category]));
  const imgMap = new Map();
  imgs.forEach((i) => { if (!imgMap.has(i.product_id)) imgMap.set(i.product_id, i.product_image); });
  const rMap = new Map(ratings.map((r) => [r._id, r]));
  const loggedIn = Boolean(req.auth);

  res.json({
    seller: {
      userId,
      username: s.username || 'Pahadi Uncle Seller',
      avatar: s.profile_img ? normalizeUploadUrl(s.profile_img, 'profile') : '',
      city: s.city || '',
      district: s.district || '',
      state: s.state || '',
      // Street address only for logged-in users
      building: loggedIn ? s.building || '' : '',
      location: loggedIn ? s.location || '' : '',
      landmark: loggedIn ? s.landmark || '' : '',
    },
    products: rows.map((p) => formatProductRow({
      ...p,
      category_name: catMap.get(p.category_id) || '',
      first_image: imgMap.get(p.id) || '',
      avg_rating: rMap.get(p.id)?.avg || 0,
      rating_count: rMap.get(p.id)?.count || 0,
    })),
  });
}));

router.get('/user/interest/:productId', user, route(async (req, res) => {
  const found = await Interest.exists({
    user_id: req.auth.userId, product_id: Number(req.params.productId) || 0,
  });
  res.json({ interested: Boolean(found) });
}));

router.put('/user/interest/:productId', user, route(async (req, res) => {
  const key = { user_id: req.auth.userId, product_id: Number(req.params.productId) || 0 };
  const product = await Product.findOne({ id: key.product_id }).lean();
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const interested = Boolean(req.body.interested);
  const existing = await Interest.exists(key);
  if (interested && !existing) {
    await Interest.create({ ...key, id: await getNextId('interests'), created: new Date() });
    if (product.user_id !== key.user_id) {
      await notifyUser(product.user_id, key.user_id, `Interested in ${product.product_name}`, product.id);
    }
  } else if (!interested) {
    await Interest.deleteMany(key);
  }
  res.json({ interested });
}));

router.post('/user/block', user, route(async (req, res) => {
  const key = { sender_id: req.auth.userId, receiver_id: Number(req.body.userId) || 0 };
  if (!key.receiver_id) return res.status(400).json({ error: 'userId is required' });
  if (!(await Block.exists(key))) {
    await Block.create({ ...key, id: await getNextId('blocks'), created: new Date() });
  }
  res.json({ message: 'Chat blocked' });
}));

router.patch('/user/products/:id/active', user, route(async (req, res) => {
  const result = await Product.updateOne(
    { id: Number(req.params.id) || 0, user_id: req.auth.userId },
    { $set: { owner_deactivated: req.body.active ? 0 : 1, modified: new Date() } }
  );
  if (!result.matchedCount) return res.status(404).json({ error: 'Product not found' });
  res.json({ active: Boolean(req.body.active) });
}));

// Ownership is checked before multer writes the file to disk.
const ownProduct = (req, res, next) => {
  Product.exists({ id: Number(req.params.id) || 0, user_id: req.auth.userId })
    .then((found) => (found ? next() : res.status(404).json({ error: 'Product not found' })))
    .catch(next);
};

router.post(
  '/user/products/:id/video',
  user,
  ownProduct,
  videoUpload.single('video'),
  route(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'video is required' });
    const productId = Number(req.params.id);
    await ProductVideo.deleteMany({ product_id: productId });
    await ProductVideo.create({
      id: await getNextId('product_videos'),
      product_id: productId,
      product_video: req.file.filename,
      created: new Date(),
    });
    res.status(201).json({ message: 'Video uploaded' });
  })
);

router.post('/user/device', user, route(async (req, res) => {
  const token = String(req.body.token || '').slice(0, 500);
  if (token) await User.updateMany({ device_id: token }, { $set: { device_id: '' } });
  await User.updateOne({ user_id: req.auth.userId }, { $set: { device_id: token } });
  res.json({ message: 'Device saved' });
}));

router.patch('/admin/users/:id/disabled', requireAdmin, route(async (req, res) => {
  const result = await User.updateOne(
    { user_id: Number(req.params.id) || 0 },
    { $set: { disabled: Boolean(req.body.disabled), modified: new Date() } }
  );
  if (!result.matchedCount) return res.status(404).json({ error: 'User not found' });
  res.json({ disabled: Boolean(req.body.disabled) });
}));

module.exports = router;
