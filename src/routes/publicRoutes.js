const express = require('express');
const {
  District,
  Category,
  Subcategory,
  Banner,
  Product,
  ProductImage,
  Rating,
  SellerProfile,
  User,
  AboutUs,
  PrivacyPolicy,
  TermsCondition,
  ContactUs,
  getNextId,
  ProductVideo,
} = require('../models');
const { optionalAuth } = require('../middleware/auth');
const { formatProductRow, normalizeUploadUrl } = require('../utils/helpers');

const router = express.Router();

async function enrichProducts(rawProducts) {
  if (!rawProducts.length) return [];
  const productIds = rawProducts.map((p) => p.id);
  const categoryIds = [...new Set(rawProducts.map((p) => p.category_id).filter(Boolean))];

  const [catRows, imgRows, ratingAgg] = await Promise.all([
    Category.find({ id: { $in: categoryIds } }).lean(),
    ProductImage.find({ product_id: { $in: productIds } }).sort({ id: 1 }).lean(),
    Rating.aggregate([
      { $match: { product_id: { $in: productIds } } },
      { $group: { _id: '$product_id', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);

  const catMap = new Map(catRows.map((c) => [c.id, c.category]));
  const firstImgMap = new Map();
  for (const img of imgRows) {
    if (!firstImgMap.has(img.product_id)) firstImgMap.set(img.product_id, img.product_image);
  }
  const ratingMap = new Map(ratingAgg.map((r) => [r._id, r]));

  return rawProducts.map((p) => {
    const r = ratingMap.get(p.id);
    return formatProductRow({
      ...p,
      category_name: catMap.get(p.category_id) || '',
      first_image: firstImgMap.get(p.id) || '',
      avg_rating: r ? r.avg : 0,
      rating_count: r ? r.count : 0,
    });
  });
}

// GET /api/home
router.get('/home', async (_req, res, next) => {
  try {
    const [
      districtRows,
      categoryRows,
      subcategoryRows,
      bannerRows,
      featuredRows,
      allRows,
    ] = await Promise.all([
      District.find({}).sort({ district: 1 }).lean(),
      Category.find({}).sort({ category: 1 }).lean(),
      Subcategory.find({}).sort({ sub_category: 1 }).lean(),
      Banner.find({}).sort({ id: -1 }).lean(),
      Product.find({ featured: 1, status: 0, active_status: { $ne: 1 }, owner_deactivated: { $ne: 1 } })
        .sort({ priority: -1, id: -1 })
        .limit(24)
        .lean(),
      Product.find({ status: 0, active_status: { $ne: 1 }, owner_deactivated: { $ne: 1 } })
        .sort({ id: -1 })
        .limit(40)
        .lean(),
    ]);

    const [featuredProducts, allProducts] = await Promise.all([
      enrichProducts(featuredRows),
      enrichProducts(allRows),
    ]);

    res.json({
      districts: [
        { value: '', label: 'All Districts' },
        ...districtRows.map((d) => ({ value: d.district, label: d.district })),
      ],
      categories: [
        { id: 'home', categoryId: null, label: 'All Category' },
        ...categoryRows.map((c) => ({
          id: String(c.id),
          categoryId: c.id,
          label: c.category,
          icon: normalizeUploadUrl(c.icon, 'category'),
        })),
      ],
      subcategories: subcategoryRows.map((s) => ({
        id: s.sub_id,
        category_id: s.category,
        name: s.sub_category,
      })),
      banners: bannerRows.map((b, idx) => ({
        id: b.id,
        image: normalizeUploadUrl(b.banner_image, 'banner'),
        alt: `Pahadi Uncle Banner ${idx + 1}`,
      })),
      featuredProducts,
      allProducts,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products
router.get('/products', async (req, res, next) => {
  try {
    const {
      q = '',
      district = '',
      categoryId = '',
      subcategoryId = '',
      featured = '',
      limit = 24,
      offset = 0,
    } = req.query;

    const filter = { status: 0, active_status: { $ne: 1 }, owner_deactivated: { $ne: 1 } };

    if (q.trim()) {
      const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { product_name: rx },
        { description: rx },
        { search_keyword: rx },
        { city: rx },
        { district: rx },
      ];
    }

    if (district.trim()) {
      const dRx = new RegExp(district.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ district: dRx }, { city: dRx }, { location: dRx }] },
      ];
    }

    if (categoryId && categoryId !== 'home' && categoryId !== 'all') {
      filter.category_id = Number(categoryId);
    }

    if (subcategoryId) {
      filter.subcategory_id = Number(subcategoryId);
    }

    if (featured === '1' || featured === 'true') {
      filter.featured = 1;
    }

    const lim = Math.min(Math.max(Number(limit) || 24, 1), 100);
    const off = Math.max(Number(offset) || 0, 0);

    const [total, rows] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter).sort({ featured: -1, id: -1 }).skip(off).limit(lim).lean(),
    ]);

    const products = await enrichProducts(rows);
    res.json({ total, limit: lim, offset: off, products });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id
router.get('/products/:id', optionalAuth, async (req, res, next) => {
  try {
    const productId = Number(req.params.id);
    if (!productId) return res.status(400).json({ error: 'Invalid product id' });

    const raw = await Product.findOne({ id: productId }).lean();
    if (!raw) return res.status(404).json({ error: 'Product not found' });

    const [enriched] = await enrichProducts([raw]);
    const [imageRows, ratingRows, sellerDoc, userDoc, videoDoc] = await Promise.all([
      ProductImage.find({ product_id: productId }).sort({ id: 1 }).lean(),
      Rating.find({ product_id: productId }).sort({ id: -1 }).lean(),
      SellerProfile.findOne({ user_id: raw.user_id }).lean(),
      User.findOne({ user_id: raw.user_id }).lean(),
      ProductVideo.findOne({ product_id: productId }).sort({ id: -1 }).lean(),
    ]);

    const reviewerIds = [...new Set(ratingRows.map((r) => r.user_id).filter(Boolean))];
    const reviewers = reviewerIds.length
      ? await User.find({ user_id: { $in: reviewerIds } }).lean()
      : [];
    const reviewerMap = new Map(reviewers.map((u) => [u.user_id, u]));

    const gallery = imageRows
      .map((img) => normalizeUploadUrl(img.product_image, 'product'))
      .filter(Boolean);
    if (enriched.image && !gallery.includes(enriched.image)) {
      gallery.unshift(enriched.image);
    }

    const reviews = ratingRows.map((r) => {
      const u = reviewerMap.get(r.user_id);
      return {
        id: r.id,
        userId: r.user_id,
        user: u?.username || 'User',
        avatar: u?.profile_img
          ? normalizeUploadUrl(u.profile_img, 'profile')
          : '/assets/images/profiledefault.png',
        stars: Number(r.rating || 0),
        comment: r.review || '',
        created: r.created,
      };
    });

    const sellerRaw = sellerDoc || userDoc || null;
    const isLoggedIn = Boolean(req.auth);

    const seller = sellerRaw
      ? {
          userId: sellerRaw.user_id,
          username: sellerRaw.username || 'Pahadi Uncle Seller',
          phone: isLoggedIn ? sellerRaw.phone || '' : null,
          email: isLoggedIn ? sellerRaw.email || '' : null,
          city: sellerRaw.city || enriched.city,
          district: sellerRaw.district || enriched.district,
          location: isLoggedIn ? sellerRaw.location || '' : null,
          avatar: sellerRaw.profile_img
            ? normalizeUploadUrl(sellerRaw.profile_img, 'profile')
            : '/assets/images/profiledefault.png',
          canViewContact: isLoggedIn,
        }
      : null;

    res.json({
      product: {
        ...enriched,
        gallery,
        video: videoDoc ? normalizeUploadUrl(videoDoc.product_video, 'product') : '',
        reviews,
        seller,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/categories
router.get('/categories', async (_req, res, next) => {
  try {
    const [categories, subcategories] = await Promise.all([
      Category.find({}).sort({ category: 1 }).lean(),
      Subcategory.find({}).sort({ sub_category: 1 }).lean(),
    ]);
    res.json({
      categories: categories.map((c) => ({ id: c.id, name: c.category, icon: c.icon })),
      subcategories: subcategories.map((s) => ({
        id: s.sub_id,
        categoryId: s.category,
        name: s.sub_category,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/districts
router.get('/districts', async (_req, res, next) => {
  try {
    const rows = await District.find({}).sort({ district: 1 }).lean();
    res.json({ districts: rows.map((d) => ({ id: d.id, name: d.district })) });
  } catch (err) {
    next(err);
  }
});

// GET /api/pages/:slug
router.get('/pages/:slug', async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').toLowerCase();
    if (slug === 'aboutus') {
      const doc = await AboutUs.findOne({}).sort({ id: -1 }).lean();
      return res.json({ title: 'About Us', content: doc?.about_us || '' });
    }
    if (slug === 'privacypolicy') {
      const doc = await PrivacyPolicy.findOne({}).sort({ id: -1 }).lean();
      return res.json({ title: 'Privacy Policy', content: doc?.privacy_policy || '' });
    }
    if (slug === 'termscondition') {
      const doc = await TermsCondition.findOne({}).sort({ id: -1 }).lean();
      return res.json({ title: 'Terms & Conditions', content: doc?.terms_condition || '' });
    }
    return res.status(404).json({ error: 'Page not found' });
  } catch (err) {
    next(err);
  }
});

// POST /api/contact
router.post('/contact', optionalAuth, async (req, res, next) => {
  try {
    const { title = '', email = '', description = '' } = req.body;
    if (!title.trim() || !email.trim() || !description.trim()) {
      return res.status(400).json({ error: 'Title, email, and message are required' });
    }
    const id = await getNextId('contact_us');
    await ContactUs.create({
      id,
      user_id: req.auth?.userId || 0,
      title: title.trim(),
      email: email.trim(),
      description: description.trim(),
      created: new Date(),
    });
    res.status(201).json({ id, message: 'Your inquiry has been submitted successfully.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
