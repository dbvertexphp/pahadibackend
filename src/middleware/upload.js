const fs = require('fs');
const path = require('path');
const multer = require('multer');

const IMAGES = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'];
const VIDEOS = ['.mp4', '.mov', '.3gp', '.webm', '.mkv'];

function createUploader(subfolder, { extensions = IMAGES, maxMb = 10 } = {}) {
  const dest = path.join(__dirname, '..', '..', 'uploads', subfolder);
  fs.mkdirSync(dest, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dest),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.jpg').toLowerCase();
      const base = path
        .basename(file.originalname || 'file', ext)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 32);
      cb(null, `${Date.now()}_${base}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxMb * 1024 * 1024 },
    // Anything else (html, svg, php...) would be served from our own domain.
    fileFilter: (_req, file, cb) => {
      if (extensions.includes(path.extname(file.originalname || '').toLowerCase())) return cb(null, true);
      const err = new Error('This file type is not allowed');
      err.status = 400;
      cb(err);
    },
  });
}

module.exports = { createUploader, IMAGES, VIDEOS };
