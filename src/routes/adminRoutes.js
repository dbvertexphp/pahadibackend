const express = require('express');
const bcrypt = require('bcryptjs');
const {
  Admin,
  Agent,
  User,
  SellerProfile,
  Product,
  ProductImage,
  Category,
  Banner,
  Video,
  Rating,
  ReportAbuse,
  Chat,
  ContactUs,
  AboutUs,
  PrivacyPolicy,
  TermsCondition,
  getNextId,
} = require('../models');
const { signToken, requireAdmin } = require('../middleware/auth');
const { createUploader } = require('../middleware/upload');
const { verifyPassword, formatProductRow, normalizeUploadUrl } = require('../utils/helpers');

const router = express.Router();
const bannerUpload = createUploader('banner');
const categoryUpload = createUploader('category');
const videoUpload = createUploader('video');
const agentUpload = createUploader('agent');

// POST /api/admin/login
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const admin = await Admin.findOne({ email }).lean();
    if (!admin) return res.status(401).json({ error: 'Invalid admin credentials' });

    const ok = await verifyPassword(password, admin.password);
    if (!ok) return res.status(401).json({ error: 'Invalid admin credentials' });

    const token = signToken({
      role: 'admin',
      adminId: admin.id,
      email: admin.email,
    });

    res.json({
      token,
      admin: {
        id: admin.id,
        firstName: admin.first_name,
        lastName: admin.last_name,
        email: admin.email,
        mobile: admin.mobile,
        role: admin.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.use(requireAdmin);

// GET /api/admin/profile
router.get('/profile', async (req, res, next) => {
  try {
    const admin = await Admin.findOne({ id: req.auth.adminId }).lean();
    if (!admin) return res.status(404).json({ error: 'Admin not found' });
    res.json({
      admin: {
        id: admin.id,
        firstName: admin.first_name,
        lastName: admin.last_name,
        email: admin.email,
        mobile: admin.mobile,
        role: admin.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/profile
router.put('/profile', async (req, res, next) => {
  try {
    const { firstName = '', lastName = '', email = '', mobile = '' } = req.body;
    const admin = await Admin.findOneAndUpdate(
      { id: req.auth.adminId },
      {
        $set: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          mobile: mobile.trim(),
        },
      },
      { new: true }
    ).lean();
    res.json({
      message: 'Profile updated successfully',
      admin: {
        id: admin.id,
        firstName: admin.first_name,
        lastName: admin.last_name,
        email: admin.email,
        mobile: admin.mobile,
        role: admin.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/change-password
router.put('/change-password', async (req, res, next) => {
  try {
    const { currentPassword = '', newPassword = '' } = req.body;
    if (!currentPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'Current password and new password (min 4 chars) are required' });
    }
    const admin = await Admin.findOne({ id: req.auth.adminId });
    if (!admin) return res.status(404).json({ error: 'Admin not found' });

    const ok = await verifyPassword(currentPassword, admin.password);
    if (!ok) return res.status(400).json({ error: 'Current password is incorrect' });

    admin.password = await bcrypt.hash(newPassword, 10);
    await admin.save();
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/dashboard — 8 stat boxes
router.get('/dashboard', async (_req, res, next) => {
  try {
    const [
      product,
      activeProduct,
      waitingProduct,
      deactiveProduct,
      featuredProduct,
      agent,
      buyer,
      seller,
    ] = await Promise.all([
      Product.countDocuments({}),
      Product.countDocuments({ status: 0, active_status: 0 }),
      Product.countDocuments({ status: 1 }),
      Product.countDocuments({ active_status: 1 }),
      Product.countDocuments({ featured: 1 }),
      Agent.countDocuments({}),
      User.countDocuments({}),
      SellerProfile.countDocuments({}),
    ]);

    res.json({
      stats: {
        product,
        activeProduct,
        waitingProduct,
        deactiveProduct,
        featuredProduct,
        agent,
        buyer,
        seller,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PRODUCTS
router.get('/products', async (_req, res, next) => {
  try {
    const [rawProducts, cats, users, imgs, ratingAgg] = await Promise.all([
      Product.find({}).sort({ id: -1 }).lean(),
      Category.find({}).lean(),
      User.find({}).lean(),
      ProductImage.find({}).sort({ id: 1 }).lean(),
      Rating.aggregate([
        { $group: { _id: '$product_id', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]),
    ]);

    const catMap = new Map(cats.map((c) => [c.id, c.category]));
    const userMap = new Map(users.map((u) => [u.user_id, u]));
    const firstImgMap = new Map();
    imgs.forEach((im) => {
      if (!firstImgMap.has(im.product_id)) firstImgMap.set(im.product_id, im.product_image);
    });
    const rMap = new Map(ratingAgg.map((r) => [r._id, r]));

    res.json({
      products: rawProducts.map((p) => {
        const u = userMap.get(p.user_id);
        const r = rMap.get(p.id);
        return {
          ...formatProductRow({
            ...p,
            category_name: catMap.get(p.category_id) || '',
            first_image: firstImgMap.get(p.id) || '',
            avg_rating: r ? r.avg : 0,
            rating_count: r ? r.count : 0,
          }),
          activeStatus: Number(p.active_status || 0),
          postedBy: u?.username || '',
          contact: u?.phone || '',
          agentCode: u?.agentcode || '',
          modified: p.modified,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/products/:id/status', async (req, res, next) => {
  try {
    const status = Number(req.body.status) ? 1 : 0;
    await Product.updateOne({ id: Number(req.params.id) }, { $set: { status, modified: new Date() } });
    res.json({ message: 'Status updated', status });
  } catch (err) {
    next(err);
  }
});

router.patch('/products/:id/active', async (req, res, next) => {
  try {
    const activeStatus = Number(req.body.activeStatus) ? 1 : 0;
    await Product.updateOne(
      { id: Number(req.params.id) },
      { $set: { active_status: activeStatus, modified: new Date() } }
    );
    res.json({ message: 'Active status updated', activeStatus });
  } catch (err) {
    next(err);
  }
});

router.patch('/products/:id/stock', async (req, res, next) => {
  try {
    const outOfStock = req.body.isOutOfStock ? 1 : 0;
    await Product.updateOne(
      { id: Number(req.params.id) },
      { $set: { stock: outOfStock, product_available_status: outOfStock, modified: new Date() } }
    );
    res.json({ message: 'Stock updated', isOutOfStock: Boolean(outOfStock) });
  } catch (err) {
    next(err);
  }
});

router.patch('/products/:id/featured', async (req, res, next) => {
  try {
    const featured = req.body.featured ? 1 : 0;
    await Product.updateOne({ id: Number(req.params.id) }, { $set: { featured, modified: new Date() } });
    res.json({ message: 'Featured status updated', featured });
  } catch (err) {
    next(err);
  }
});

router.delete('/products/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await Product.deleteOne({ id });
    await ProductImage.deleteMany({ product_id: id });
    res.json({ message: 'Product deleted' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/products/:id — Admin Product Detail with images, seller, categories
router.get('/products/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const prod = await Product.findOne({ id }).lean();
    if (!prod) return res.status(404).json({ error: 'Product not found' });

    const [images, sellerProfile, userDoc, categories] = await Promise.all([
      ProductImage.find({ product_id: id }).sort({ id: 1 }).lean(),
      SellerProfile.findOne({ user_id: prod.user_id }).lean(),
      User.findOne({ user_id: prod.user_id }).lean(),
      Category.find({}).sort({ category: 1 }).lean(),
    ]);

    const sellerRaw = sellerProfile || userDoc || {};
    res.json({
      product: {
        id: prod.id,
        name: prod.product_name || '',
        categoryId: prod.category_id || '',
        price: String(prod.price || '').replace(/\/-$/, '').trim(),
        unit: String(prod.unit || '').replace(/\/-$/, '').trim(),
        condition: prod.product_condition && prod.product_condition !== '0' ? prod.product_condition : 'Brand New',
        location: prod.location || prod.district || '',
        city: prod.city || prod.district || '',
        description: prod.description || '',
        thumb: normalizeUploadUrl(prod.thumb_image, 'product/thumbnails'),
      },
      images: images.map((img) => ({
        id: img.id,
        url: normalizeUploadUrl(img.product_image, 'product'),
      })),
      seller: {
        name: sellerRaw.username || sellerRaw.phone || 'Seller',
        city: sellerRaw.city || sellerRaw.location || sellerRaw.district || 'Uttarakhand',
        avatar: sellerRaw.profile_img
          ? normalizeUploadUrl(sellerRaw.profile_img, 'profile')
          : '/assets/images/profiledefault.png',
      },
      categories: categories.map((c) => ({ id: c.id, name: c.category })),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/products/:id — Update product fields
router.put('/products/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { name, categoryId, price, unit, location, city, description } = req.body;
    const setObj = { modified: new Date() };
    if (name !== undefined) setObj.product_name = String(name).trim();
    if (categoryId !== undefined && categoryId !== '') setObj.category_id = Number(categoryId);
    if (price !== undefined) setObj.price = String(price).trim();
    if (unit !== undefined) setObj.unit = String(unit).trim();
    if (location !== undefined) setObj.location = String(location).trim();
    if (city !== undefined) setObj.city = String(city).trim();
    if (description !== undefined) setObj.description = String(description).trim();

    await Product.updateOne({ id }, { $set: setObj });
    res.json({ message: 'Product updated successfully' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/products/:id/images/:imageId
router.delete('/products/:id/images/:imageId', async (req, res, next) => {
  try {
    await ProductImage.deleteOne({
      id: Number(req.params.imageId),
      product_id: Number(req.params.id),
    });
    res.json({ message: 'Image deleted' });
  } catch (err) {
    next(err);
  }
});

// USERS (Buyers & Sellers)
router.get('/users', async (_req, res, next) => {
  try {
    const [buyersRaw, sellersRaw] = await Promise.all([
      User.find({}).sort({ user_id: -1 }).lean(),
      SellerProfile.find({}).sort({ profile_id: -1 }).lean(),
    ]);
    res.json({
      buyers: buyersRaw.map((u) => ({
        userId: u.user_id,
        username: u.username,
        phone: u.phone,
        email: u.email,
        agentcode: u.agentcode,
        status: u.status,
        created: u.created,
      })),
      sellers: sellersRaw.map((s) => ({
        profileId: s.profile_id,
        userId: s.user_id,
        username: s.username,
        phone: s.phone,
        email: s.email,
        agentcode: s.agentcode,
        district: s.district,
        city: s.city,
        created: s.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    await User.deleteOne({ user_id: Number(req.params.id) });
    res.json({ message: 'User deleted' });
  } catch (err) {
    next(err);
  }
});

// AGENTS
router.get('/agents', async (_req, res, next) => {
  try {
    const rows = await Agent.find({}).sort({ id: -1 }).lean();
    res.json({
      agents: rows.map((a) => ({
        id: a.id,
        name: a.agent_name,
        code: a.agent_code,
        mobile: a.agent_mobile,
        email: a.email,
        address: a.address,
        agentFile: a.agent_file ? normalizeUploadUrl(a.agent_file, 'agent') : '',
        created: a.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/agents/:id/detail', async (req, res, next) => {
  try {
    const agent = await Agent.findOne({ id: Number(req.params.id) }).lean();
    if (!agent) return res.status(404).json({ error: 'Agent not found' });

    const [users, pointDoc] = await Promise.all([
      User.find({ agentcode: agent.agent_code }).sort({ user_id: -1 }).lean(),
      require('../models').AgentPoint.findOne({}).lean(),
    ]);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayRegister = users.filter((u) => u.created && new Date(u.created) >= startOfToday).length;

    const userIds = users.map((u) => u.user_id);
    const activeProds = userIds.length
      ? await Product.aggregate([
          { $match: { user_id: { $in: userIds }, status: 0, active_status: 0 } },
          { $group: { _id: '$user_id', count: { $sum: 1 } } },
        ])
      : [];
    const activeMap = new Map(activeProds.map((p) => [p._id, p.count]));

    const perRegister = Number(pointDoc?.per_register || 5);

    res.json({
      agent: {
        id: agent.id,
        name: agent.agent_name,
        code: agent.agent_code,
        mobile: agent.agent_mobile,
        email: agent.email,
        address: agent.address,
        agentFile: agent.agent_file ? normalizeUploadUrl(agent.agent_file, 'agent') : '',
      },
      stats: {
        userCount: users.length,
        points: users.length * perRegister,
        todayRegister,
      },
      users: users.map((u) => ({
        userId: u.user_id,
        mobile: u.phone || '',
        username: u.username || '',
        agentcode: u.agentcode || '',
        totalActiveProduct: activeMap.get(u.user_id) || 0,
        created: u.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/agents/:code/users', async (req, res, next) => {
  try {
    const rows = await User.find({ agentcode: req.params.code }).sort({ user_id: -1 }).lean();
    res.json({
      users: rows.map((u) => ({
        userId: u.user_id,
        username: u.username,
        phone: u.phone,
        email: u.email,
        created: u.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/agents', agentUpload.single('agent_file'), async (req, res, next) => {
  try {
    const { name = '', email = '', mobile = '', address = '', password = '', code = '' } = req.body;
    if (!name.trim() || !password) {
      return res.status(400).json({ error: 'Name and password are required' });
    }
    const id = await getNextId('agents');
    const agentCode = code.trim() || `P${String(id).padStart(3, '0')}`;
    const agentFile = req.file ? req.file.filename : '';
    const hashed = await bcrypt.hash(password, 10);

    await Agent.create({
      id,
      agent_name: name.trim(),
      agent_code: agentCode,
      agent_mobile: mobile.trim(),
      agent_file: agentFile,
      email: email.trim(),
      address: address.trim(),
      password: hashed,
      device_id: '',
      created: new Date(),
    });
    res.status(201).json({ id, code: agentCode, file: agentFile, message: 'Agent created' });
  } catch (err) {
    next(err);
  }
});

router.put('/agents/:id', agentUpload.single('agent_file'), async (req, res, next) => {
  try {
    const { name = '', email = '', mobile = '', address = '', code = '', password = '' } = req.body;
    const setObj = {
      agent_name: name.trim(),
      email: email.trim(),
      agent_mobile: mobile.trim(),
      address: address.trim(),
      agent_code: code.trim(),
    };
    if (password && password.trim()) {
      setObj.password = await bcrypt.hash(password.trim(), 10);
    }
    if (req.file) {
      setObj.agent_file = req.file.filename;
    }
    await Agent.updateOne({ id: Number(req.params.id) }, { $set: setObj });
    res.json({ message: 'Agent updated' });
  } catch (err) {
    next(err);
  }
});

router.delete('/agents/:id', async (req, res, next) => {
  try {
    await Agent.deleteOne({ id: Number(req.params.id) });
    res.json({ message: 'Agent deleted' });
  } catch (err) {
    next(err);
  }
});

// VIDEOS
router.get('/videos', async (_req, res, next) => {
  try {
    const rows = await Video.find({}).sort({ id: -1 }).lean();
    res.json({
      videos: rows.map((v) => ({
        id: v.id,
        title: v.title,
        thumbnail: normalizeUploadUrl(v.video_thumbnail, 'video'),
        videolink: v.videolink,
        created: v.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/videos', videoUpload.single('video_thumbnail'), async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const videolink = String(req.body.videolink || '').trim();
    if (!title || !videolink) return res.status(400).json({ error: 'Title and video link are required' });
    const id = await getNextId('videos');
    const thumb = req.file ? req.file.filename : '';
    await Video.create({ id, video_thumbnail: thumb, videolink, title, created: new Date() });
    res.status(201).json({ id, message: 'Video added' });
  } catch (err) {
    next(err);
  }
});

router.put('/videos/:id', videoUpload.single('video_thumbnail'), async (req, res, next) => {
  try {
    const setObj = {
      title: String(req.body.title || '').trim(),
      videolink: String(req.body.videolink || '').trim(),
    };
    if (req.file) setObj.video_thumbnail = req.file.filename;
    await Video.updateOne({ id: Number(req.params.id) }, { $set: setObj });
    res.json({ message: 'Video updated' });
  } catch (err) {
    next(err);
  }
});

router.delete('/videos/:id', async (req, res, next) => {
  try {
    await Video.deleteOne({ id: Number(req.params.id) });
    res.json({ message: 'Video deleted' });
  } catch (err) {
    next(err);
  }
});

// BANNERS
router.get('/banners', async (_req, res, next) => {
  try {
    const rows = await Banner.find({}).sort({ id: -1 }).lean();
    res.json({
      banners: rows.map((b) => ({
        id: b.id,
        image: normalizeUploadUrl(b.banner_image, 'banner'),
        created: b.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/banners', bannerUpload.single('banner_image'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Banner image is required' });
    const id = await getNextId('banners');
    await Banner.create({ id, banner_image: req.file.filename, created: new Date() });
    res.status(201).json({ id, image: `/uploads/banner/${req.file.filename}` });
  } catch (err) {
    next(err);
  }
});

router.delete('/banners/:id', async (req, res, next) => {
  try {
    await Banner.deleteOne({ id: Number(req.params.id) });
    res.json({ message: 'Banner deleted' });
  } catch (err) {
    next(err);
  }
});

// REPORTED PRODUCTS
router.get('/reports', async (_req, res, next) => {
  try {
    const rows = await ReportAbuse.find({}).sort({ report_id: -1 }).lean();
    const prodIds = [...new Set(rows.map((r) => r.product_id).filter(Boolean))];
    const userIds = [...new Set(rows.map((r) => r.reported_by).filter(Boolean))];
    const [prods, users] = await Promise.all([
      prodIds.length ? Product.find({ id: { $in: prodIds } }).lean() : [],
      userIds.length ? User.find({ user_id: { $in: userIds } }).lean() : [],
    ]);
    const pMap = new Map(prods.map((p) => [p.id, p]));
    const uMap = new Map(users.map((u) => [u.user_id, u]));

    res.json({
      reports: rows.map((r) => ({
        id: r.report_id,
        report: r.report,
        productId: r.product_id,
        reportedBy: r.reported_by,
        created: r.created,
        productName: pMap.get(r.product_id)?.product_name || '',
        productStatus: pMap.get(r.product_id)?.status ?? 0,
        reporterName: uMap.get(r.reported_by)?.username || '',
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/reports/:id', async (req, res, next) => {
  try {
    await ReportAbuse.deleteOne({ report_id: Number(req.params.id) });
    res.json({ message: 'Report deleted' });
  } catch (err) {
    next(err);
  }
});

// CHATS MONITORING SYSTEM
router.get('/chats', async (_req, res, next) => {
  try {
    const allMsgs = await Chat.find({}).sort({ id: -1 }).lean();
    const pairMap = new Map();
    for (const m of allMsgs) {
      const userA = Math.min(m.sender_id, m.receiver_id);
      const userB = Math.max(m.sender_id, m.receiver_id);
      const key = `${m.product_id}_${userA}_${userB}`;
      if (!pairMap.has(key)) {
        pairMap.set(key, { productId: m.product_id, userA, userB, lastChatId: m.id });
      }
    }

    const pairs = [...pairMap.values()];
    const prodIds = [...new Set(pairs.map((p) => p.productId))];
    const prods = prodIds.length ? await Product.find({ id: { $in: prodIds } }).lean() : [];
    const pMap = new Map(prods.map((p) => [p.id, p]));

    const userIds = new Set();
    pairs.forEach((p) => {
      userIds.add(p.userA);
      userIds.add(p.userB);
      const prod = pMap.get(p.productId);
      if (prod?.user_id) userIds.add(prod.user_id);
    });

    const users = userIds.size ? await User.find({ user_id: { $in: [...userIds] } }).lean() : [];
    const uMap = new Map(users.map((u) => [u.user_id, u]));

    const chats = pairs.map((r, idx) => {
      const prod = pMap.get(r.productId);
      const sellerId =
        prod?.user_id === r.userA || prod?.user_id === r.userB ? prod.user_id : r.userB;
      const buyerId = sellerId === r.userA ? r.userB : r.userA;
      const buyer = uMap.get(buyerId) || {};
      const seller = uMap.get(sellerId) || {};
      return {
        sno: idx + 1,
        productId: r.productId,
        productName: prod?.product_name || `Product #${r.productId}`,
        buyerId,
        buyerName: buyer.username || buyer.phone || `User #${buyerId}`,
        buyerMobile: buyer.phone || '',
        sellerId,
        sellerName: seller.username || seller.phone || `User #${sellerId}`,
        sellerMobile: seller.phone || '',
      };
    });

    res.json({ chats });
  } catch (err) {
    next(err);
  }
});

router.get('/chats/:productId/:buyerId/:sellerId', async (req, res, next) => {
  try {
    const productId = Number(req.params.productId);
    const buyerId = Number(req.params.buyerId);
    const sellerId = Number(req.params.sellerId);

    const rows = await Chat.find({
      product_id: productId,
      $or: [
        { sender_id: buyerId, receiver_id: sellerId },
        { sender_id: sellerId, receiver_id: buyerId },
      ],
    })
      .sort({ id: 1 })
      .lean();

    const users = await User.find({ user_id: { $in: [buyerId, sellerId] } }).lean();
    const uMap = new Map(users.map((u) => [u.user_id, u]));

    res.json({
      messages: rows.map((m) => ({
        id: m.id,
        senderId: m.sender_id,
        receiverId: m.receiver_id,
        message: m.message,
        created: m.created,
        senderName: uMap.get(m.sender_id)?.username || '',
        senderPhone: uMap.get(m.sender_id)?.phone || '',
      })),
    });
  } catch (err) {
    next(err);
  }
});

// CATEGORIES
router.get('/categories', async (_req, res, next) => {
  try {
    const rows = await Category.find({}).sort({ id: -1 }).lean();
    res.json({
      categories: rows.map((c) => ({
        id: c.id,
        name: c.category,
        icon: normalizeUploadUrl(c.icon, 'category'),
        created: c.created,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/categories', categoryUpload.single('icon'), async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required' });
    const id = await getNextId('categories');
    const icon = req.file ? req.file.filename : '';
    await Category.create({ id, category: name, icon, created: new Date() });
    res.status(201).json({ id, name, icon: normalizeUploadUrl(icon, 'category') });
  } catch (err) {
    next(err);
  }
});

router.put('/categories/:id', categoryUpload.single('icon'), async (req, res, next) => {
  try {
    const setObj = { category: String(req.body.name || '').trim() };
    if (req.file) setObj.icon = req.file.filename;
    await Category.updateOne({ id: Number(req.params.id) }, { $set: setObj });
    res.json({ message: 'Category updated' });
  } catch (err) {
    next(err);
  }
});

router.delete('/categories/:id', async (req, res, next) => {
  try {
    await Category.deleteOne({ id: Number(req.params.id) });
    res.json({ message: 'Category deleted' });
  } catch (err) {
    next(err);
  }
});

// CONTACTS
router.get('/contacts', async (_req, res, next) => {
  try {
    const rows = await ContactUs.find({}).sort({ id: -1 }).limit(100).lean();
    res.json({ contacts: rows });
  } catch (err) {
    next(err);
  }
});

router.delete('/contacts/:id', async (req, res, next) => {
  try {
    await ContactUs.deleteOne({ id: Number(req.params.id) });
    res.json({ message: 'Inquiry deleted' });
  } catch (err) {
    next(err);
  }
});

// CMS PAGES
router.put('/pages/:slug', async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').toLowerCase();
    const content = String(req.body.content || '');
    if (slug === 'aboutus') {
      await AboutUs.findOneAndUpdate({}, { $set: { about_us: content, status: 1 } }, { upsert: true });
      return res.json({ message: 'About Us updated' });
    }
    if (slug === 'privacypolicy') {
      await PrivacyPolicy.findOneAndUpdate({}, { $set: { privacy_policy: content } }, { upsert: true });
      return res.json({ message: 'Privacy Policy updated' });
    }
    if (slug === 'termscondition') {
      await TermsCondition.findOneAndUpdate({}, { $set: { terms_condition: content } }, { upsert: true });
      return res.json({ message: 'Terms & Conditions updated' });
    }
    return res.status(404).json({ error: 'Unknown page slug' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
