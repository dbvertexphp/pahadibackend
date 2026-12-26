const express = require('express');
const {
  Product,
  ProductImage,
  Category,
  Rating,
  SellerProfile,
  Wishlist,
  ReportAbuse,
  Chat,
  Notification,
  User,
  getNextId,
  Block,
  ProductVideo,
} = require('../models');
const { requireActive } = require('../middleware/active');
const { notifyUser, notifyAgentOf } = require('../utils/notify');
const { listNotifications } = require('../utils/notificationList');
const { requireUser } = require('../middleware/auth');
const { createUploader } = require('../middleware/upload');
const { formatProductRow, normalizeUploadUrl } = require('../utils/helpers');

const router = express.Router();
const productUpload = createUploader('product');

router.use(requireUser, requireActive);

async function enrichList(rawProducts) {
  if (!rawProducts.length) return [];
  const ids = rawProducts.map((p) => p.id);
  const catIds = [...new Set(rawProducts.map((p) => p.category_id).filter(Boolean))];
  const [cats, imgs, rAgg] = await Promise.all([
    Category.find({ id: { $in: catIds } }).lean(),
    ProductImage.find({ product_id: { $in: ids } }).sort({ id: 1 }).lean(),
    Rating.aggregate([
      { $match: { product_id: { $in: ids } } },
      { $group: { _id: '$product_id', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);
  const catMap = new Map(cats.map((c) => [c.id, c.category]));
  const imgMap = new Map();
  imgs.forEach((im) => { if (!imgMap.has(im.product_id)) imgMap.set(im.product_id, im.product_image); });
  const rMap = new Map(rAgg.map((r) => [r._id, r]));

  return rawProducts.map((p) => {
    const r = rMap.get(p.id);
    return formatProductRow({
      ...p,
      category_name: catMap.get(p.category_id) || '',
      first_image: imgMap.get(p.id) || '',
      avg_rating: r ? r.avg : 0,
      rating_count: r ? r.count : 0,
    });
  });
}

// GET /api/user/products
router.get('/products', async (req, res, next) => {
  try {
    const rows = await Product.find({ user_id: req.auth.userId }).sort({ id: -1 }).lean();
    res.json({ products: await enrichList(rows) });
  } catch (err) {
    next(err);
  }
});

// POST /api/user/products
router.post('/products', productUpload.array('images', 6), async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const {
      product_name = '',
      price = '',
      unit = '',
      category_id = 0,
      subcategory_id = 0,
      district = '',
      city = '',
      location = '',
      product_condition = 'Brand New',
      specification = '',
      description = '',
      search_keyword = '',
    } = req.body;

    if (!product_name.trim() || !price || !category_id) {
      return res.status(400).json({ error: 'Product name, price, and category are required' });
    }

    const seller = await SellerProfile.findOne({ user_id: userId }).lean();
    const files = req.files || [];
    const thumbPath = files.length > 0 ? `/uploads/product/${files[0].filename}` : '';
    const productId = await getNextId('products');

    await Product.create({
      id: productId,
      product_name: product_name.trim(),
      unit: unit.trim(),
      price: String(price).trim(),
      category_id: Number(category_id),
      subcategory_id: Number(subcategory_id) || 0,
      district: district.trim(),
      specification: specification.trim(),
      product_condition: product_condition.trim() || 'Brand New',
      description: description.trim(),
      search_keyword: search_keyword.trim(),
      user_id: userId,
      profile_id: seller?.profile_id || 0,
      status: 1, // 1 = Waiting for Admin Approval, 0 = Live / Approved
      active_status: 0,
      product_available_status: 0,
      stock: 0,
      featured: 0,
      priority: 0,
      city: city.trim() || district.trim(),
      location: location.trim() || district.trim(),
      thumb_image: thumbPath,
      created: new Date(),
      modified: new Date(),
    });

    for (const file of files) {
      const imgId = await getNextId('product_images');
      await ProductImage.create({
        id: imgId,
        product_id: productId,
        product_image: file.filename,
        created: new Date(),
      });
    }

    await notifyAgentOf(userId, `added product ${product_name.trim()}`, productId);

    res.status(201).json({
      id: productId,
      status: 1,
      message: 'Product uploaded! Waiting for admin approval.',
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/user/products/:id
router.put('/products/:id', productUpload.array('images', 6), async (req, res, next) => {
  try {
    const productId = Number(req.params.id);
    const userId = req.auth.userId;
    const prod = await Product.findOne({ id: productId, user_id: userId });
    if (!prod) return res.status(404).json({ error: 'Product not found or unauthorized' });

    const fields = [
      'product_name', 'price', 'unit', 'district', 'city', 'location',
      'product_condition', 'specification', 'description',
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) prod[f] = req.body[f];
    }
    if (req.body.category_id) prod.category_id = Number(req.body.category_id);
    if (req.body.subcategory_id !== undefined) prod.subcategory_id = Number(req.body.subcategory_id);

    const files = req.files || [];
    if (files.length > 0) {
      prod.thumb_image = `/uploads/product/${files[0].filename}`;
      for (const file of files) {
        const imgId = await getNextId('product_images');
        await ProductImage.create({
          id: imgId,
          product_id: productId,
          product_image: file.filename,
          created: new Date(),
        });
      }
    }

    prod.modified = new Date();
    await prod.save();
    res.json({ message: 'Product updated successfully' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/user/products/:id/availability
router.patch('/products/:id/availability', async (req, res, next) => {
  try {
    const outOfStock = req.body.isOutOfStock ? 1 : 0;
    await Product.updateOne(
      { id: Number(req.params.id), user_id: req.auth.userId },
      { $set: { product_available_status: outOfStock, stock: outOfStock, modified: new Date() } }
    );
    res.json({ message: 'Availability updated', isOutOfStock: Boolean(outOfStock) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/user/products/:id
router.delete('/products/:id', async (req, res, next) => {
  try {
    const productId = Number(req.params.id);
    const { deletedCount } = await Product.deleteOne({ id: productId, user_id: req.auth.userId });
    if (!deletedCount) return res.status(404).json({ error: 'Product not found or unauthorized' });
    await ProductImage.deleteMany({ product_id: productId });
    await ProductVideo.deleteMany({ product_id: productId });
    res.json({ message: 'Product deleted' });
  } catch (err) {
    next(err);
  }
});

// GET /api/user/wishlist
router.get('/wishlist', async (req, res, next) => {
  try {
    const wishes = await Wishlist.find({ user_id: req.auth.userId }).sort({ id: -1 }).lean();
    const ids = wishes.map((w) => w.product_id);
    const prods = ids.length ? await Product.find({ id: { $in: ids } }).lean() : [];
    res.json({ products: await enrichList(prods) });
  } catch (err) {
    next(err);
  }
});

// POST /api/user/wishlist/toggle
router.post('/wishlist/toggle', async (req, res, next) => {
  try {
    const productId = Number(req.body.productId);
    const userId = req.auth.userId;
    if (!productId) return res.status(400).json({ error: 'productId is required' });

    const existing = await Wishlist.findOne({ user_id: userId, product_id: productId });
    let saved = false;
    if (existing) {
      await Wishlist.deleteOne({ _id: existing._id });
      saved = false;
    } else {
      const id = await getNextId('wishlists');
      await Wishlist.create({ id, user_id: userId, product_id: productId, created: new Date() });
      saved = true;
    }
    res.json({ saved, productId });
  } catch (err) {
    next(err);
  }
});

// POST /api/user/ratings
router.post('/ratings', async (req, res, next) => {
  try {
    const productId = Number(req.body.productId);
    const rating = Math.min(Math.max(Number(req.body.rating) || 5, 1), 5);
    const review = String(req.body.review || '').trim();
    if (!productId || !review) {
      return res.status(400).json({ error: 'productId and review are required' });
    }
    const id = await getNextId('ratings');
    await Rating.create({
      id,
      product_id: productId,
      user_id: req.auth.userId,
      rating,
      review,
      created: new Date(),
    });
    res.status(201).json({ id, message: 'Review submitted successfully' });
  } catch (err) {
    next(err);
  }
});

// POST /api/user/report
router.post('/report', async (req, res, next) => {
  try {
    const productId = Number(req.body.productId);
    const reason = String(req.body.reason || 'Inappropriate').slice(0, 50);
    if (!productId) return res.status(400).json({ error: 'productId is required' });

    const reportId = await getNextId('report_abuses');
    await ReportAbuse.create({
      report_id: reportId,
      report: reason,
      product_id: productId,
      reported_by: req.auth.userId,
      created: new Date(),
    });
    res.status(201).json({ message: 'Product reported successfully' });
  } catch (err) {
    next(err);
  }
});

// GET /api/user/chats
router.get('/chats', async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const allMsgs = await Chat.find({
      $or: [{ sender_id: userId }, { receiver_id: userId }],
    })
      .sort({ id: -1 })
      .lean();

    const seen = new Map();
    for (const m of allMsgs) {
      const otherUserId = m.sender_id === userId ? m.receiver_id : m.sender_id;
      const key = `${m.product_id}_${otherUserId}`;
      if (!seen.has(key)) {
        seen.set(key, { ...m, otherUserId });
      }
    }

    const blocked = new Set(
      (await Block.find({ sender_id: userId }).lean()).map((b) => b.receiver_id)
    );
    const threadRows = [...seen.values()].filter((t) => !blocked.has(t.otherUserId));
    const otherIds = [...new Set(threadRows.map((t) => t.otherUserId))];
    const prodIds = [...new Set(threadRows.map((t) => t.product_id))];

    const [users, prods] = await Promise.all([
      otherIds.length ? User.find({ user_id: { $in: otherIds } }).lean() : [],
      prodIds.length ? Product.find({ id: { $in: prodIds } }).lean() : [],
    ]);
    const uMap = new Map(users.map((u) => [u.user_id, u]));
    const pMap = new Map(prods.map((p) => [p.id, p]));

    const threads = threadRows.map((t) => {
      const u = uMap.get(t.otherUserId);
      const p = pMap.get(t.product_id);
      return {
        productId: t.product_id,
        productName: p?.product_name || 'Product',
        productPrice: p?.price || '',
        productImage: normalizeUploadUrl(p?.thumb_image, 'product/thumbnails') || '/assets/images/logoo.jpg',
        otherUserId: t.otherUserId,
        otherUserName: u?.username || u?.phone || 'User',
        otherUserAvatar: u?.profile_img
          ? normalizeUploadUrl(u.profile_img, 'profile')
          : '/assets/images/profiledefault.png',
        lastMessage: t.message || '',
        lastTime: t.created || null,
      };
    });

    res.json({ threads });
  } catch (err) {
    next(err);
  }
});

// GET /api/user/chats/:productId/:otherUserId
router.get('/chats/:productId/:otherUserId', async (req, res, next) => {
  try {
    const userId = req.auth.userId;
    const productId = Number(req.params.productId);
    const otherUserId = Number(req.params.otherUserId);

    const rows = await Chat.find({
      product_id: productId,
      $or: [
        { sender_id: userId, receiver_id: otherUserId },
        { sender_id: otherUserId, receiver_id: userId },
      ],
    })
      .sort({ id: 1 })
      .lean();

    await Chat.updateMany(
      { product_id: productId, sender_id: otherUserId, receiver_id: userId },
      { $set: { read_status: 1 } }
    );

    res.json({
      messages: rows.map((m) => ({
        id: m.id,
        senderId: m.sender_id,
        receiverId: m.receiver_id,
        productId: m.product_id,
        message: m.message,
        read: m.read_status === 1,
        created: m.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/user/chats
router.post('/chats', async (req, res, next) => {
  try {
    const senderId = req.auth.userId;
    const receiverId = Number(req.body.receiverId);
    const productId = Number(req.body.productId);
    const message = String(req.body.message || '').trim();

    if (!receiverId || !productId || !message) {
      return res.status(400).json({ error: 'receiverId, productId, and message are required' });
    }

    const blocked = await Block.exists({
      $or: [
        { sender_id: senderId, receiver_id: receiverId },
        { sender_id: receiverId, receiver_id: senderId },
      ],
    });
    if (blocked) return res.status(403).json({ error: 'You cannot message this user' });

    const now = new Date();
    const id = await getNextId('chats');
    await Chat.create({
      id,
      sender_id: senderId,
      product_id: productId,
      receiver_id: receiverId,
      message,
      read_status: 0,
      delivered_status: 1,
      created: now,
      chat_created: now,
      time: now.toTimeString().slice(0, 8),
    });

    await notifyUser(receiverId, senderId, `New message: ${message.slice(0, 80)}`, productId, 'chat');

    res.status(201).json({
      id,
      senderId,
      receiverId,
      productId,
      message,
      created: now.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/user/notifications
router.get('/notifications', async (req, res, next) => {
  try {
    res.json({
      notifications: await listNotifications({
        user_id: req.auth.userId,
        user_type: { $ne: 'agent' },
      }),
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/user/notifications/read
router.patch('/notifications/read', async (req, res, next) => {
  try {
    await Notification.updateMany({ user_id: req.auth.userId, user_type: { $ne: 'agent' } }, { $set: { read_status: 1 } });
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
