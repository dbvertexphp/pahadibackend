const crypto = require('crypto');
const bcrypt = require('bcryptjs');

/**
 * Normalize legacy CodeIgniter URLs or relative filenames to local /uploads/... paths
 */
function normalizeUploadUrl(raw, fallbackFolder = 'product') {
  if (!raw) return '';
  let val = String(raw).trim();
  if (!val) return '';

  // Strip pahadiuncle.com origin (http/https, with or without www, double slashes)
  val = val.replace(/^https?:\/\/(www\.)?pahadiuncle\.com\/+/i, '/');
  val = val.replace(/^\/+/, '/');

  if (val.startsWith('/uploads/') || val.startsWith('/assets/')) {
    return val;
  }

  if (val.startsWith('uploads/') || val.startsWith('assets/')) {
    return '/' + val;
  }

  // External non-pahadiuncle URL
  if (/^https?:\/\//i.test(val)) {
    return val;
  }

  // Bare filename -> prefix with /uploads/<folder>/
  return `/uploads/${fallbackFolder}/${val}`;
}

/**
 * Verify password against bcrypt hash, legacy MD5, or legacy plain text from CodeIgniter DB
 */
async function verifyPassword(inputPassword, storedPassword) {
  if (!storedPassword) return false;
  const stored = String(storedPassword).trim();
  const input = String(inputPassword);

  if (stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$2y$')) {
    return bcrypt.compare(input, stored);
  }
  if (stored === input) {
    return true;
  }
  const md5 = crypto.createHash('md5').update(input).digest('hex');
  return stored.toLowerCase() === md5.toLowerCase();
}

function formatProductRow(row) {
  const thumb = normalizeUploadUrl(row.thumb_image, 'product/thumbnails');
  const firstImg = normalizeUploadUrl(row.first_image, 'product');
  const image = thumb || firstImg || '/assets/images/logoo.jpg';

  const avgRating = Number(row.avg_rating || 0);
  // Map 0..5 to 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50 for .rating-static sprite
  const spriteRating = Math.round(avgRating * 2) * 5;

  const rawPrice = String(row.price || '0').trim();
  const priceFormatted = rawPrice.includes('/-') ? rawPrice : `${rawPrice} /-`;

  return {
    id: row.id,
    title: row.product_name || '',
    price: priceFormatted,
    priceValue: parseInt(rawPrice.replace(/[^0-9]/g, ''), 10) || 0,
    unit: row.unit || '',
    categoryId: row.category_id,
    categoryName: row.category_name || '',
    subcategoryId: row.subcategory_id || 0,
    district: row.district || '',
    city: row.city || row.district || 'Uttarakhand',
    location: row.location || row.district || 'Uttarakhand',
    condition:
      row.product_condition && row.product_condition !== '0'
        ? row.product_condition
        : 'Brand New',
    specification: row.specification || '',
    description: row.description || '',
    image,
    userId: row.user_id,
    isFeatured: Number(row.featured) === 1,
    status: Number(row.status),
    isOutOfStock: Number(row.product_available_status) === 1 || Number(row.stock) === 1,
    isDeactivated: Number(row.owner_deactivated) === 1,
    rating: spriteRating,
    avgRating: Number(avgRating.toFixed(1)),
    ratingCount: Number(row.rating_count || 0),
    created: row.created,
  };
}

module.exports = {
  normalizeUploadUrl,
  verifyPassword,
  formatProductRow,
};
