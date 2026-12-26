require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const { connectDB, mongoose } = require('../config/db');
const { Counter } = require('../models');

const SQL_PATH = process.argv[2] || 'd:/padadiuncle_db.sql';

const TABLE_TO_COLLECTION = {
  admin: { collection: 'admins', idField: 'id' },
  agent: { collection: 'agents', idField: 'id' },
  agent_point: { collection: 'agent_points', idField: 'id' },
  users: { collection: 'users', idField: 'user_id' },
  seller_profile: { collection: 'seller_profiles', idField: 'profile_id' },
  district: { collection: 'districts', idField: 'id' },
  category: { collection: 'categories', idField: 'id' },
  subcategory: { collection: 'subcategories', idField: 'sub_id' },
  banner: { collection: 'banners', idField: 'id' },
  product: { collection: 'products', idField: 'id' },
  product_image: { collection: 'product_images', idField: 'id' },
  product_video: { collection: 'product_videos', idField: 'id' },
  ratings: { collection: 'ratings', idField: 'id' },
  wishlist: { collection: 'wishlists', idField: 'id' },
  chat: { collection: 'chats', idField: 'id' },
  chat_list: { collection: 'chat_lists', idField: 'id' },
  notification: { collection: 'notifications', idField: 'id' },
  video: { collection: 'videos', idField: 'id' },
  report_abuse: { collection: 'report_abuses', idField: 'report_id' },
  contact_us: { collection: 'contact_us', idField: 'id' },
  about_us: { collection: 'about_us', idField: 'id' },
  privacy_policy: { collection: 'privacy_policies', idField: 'id' },
  terms_condition: { collection: 'terms_conditions', idField: 'id' },
  buyer_profile: { collection: 'buyer_profiles', idField: 'profile_id' },
  costomad: { collection: 'custom_ads', idField: 'id' },
  intrest: { collection: 'interests', idField: 'id' },
  block: { collection: 'blocks', idField: 'id' },
  profile_img: { collection: 'profile_imgs', idField: 'id' },
};

const DATE_FIELDS = new Set(['created', 'modified', 'updated', 'chat_created', 'date_created']);
const NUMERIC_FIELDS = new Set([
  'id', 'user_id', 'profile_id', 'sub_id', 'report_id', 'category_id', 'subcategory_id',
  'category', 'status', 'active_status', 'product_available_status', 'stock', 'featured',
  'priority', 'product_id', 'rating', 'sender_id', 'receiver_id', 'read_status',
  'delivered_status', 'delivered', 'read', 'notification_status', 'reported_by',
  'point', 'per_register',
]);

function parseValue(raw, fieldName) {
  if (raw === null) return null;
  if (raw.__quoted) {
    const str = raw.val;
    if (DATE_FIELDS.has(fieldName)) {
      if (!str || str.startsWith('0000-00-00')) return null;
      const d = new Date(str.replace(' ', 'T'));
      return Number.isNaN(d.getTime()) ? str : d;
    }
    return str;
  }
  const s = raw.val;
  if (/^null$/i.test(s)) return null;
  if (NUMERIC_FIELDS.has(fieldName) && /^-?\d+(\.\d+)?$/.test(s)) {
    return Number(s);
  }
  if (/^-?\d+$/.test(s)) return Number(s);
  return s;
}

/**
 * Parse all INSERT INTO `table` (`col1`, ...) VALUES (...), (...); statements from SQL text
 */
function parseSqlInserts(sqlText) {
  const byTable = new Map();
  const len = sqlText.length;
  let pos = 0;

  while (pos < len) {
    const idx = sqlText.indexOf('INSERT INTO ', pos);
    if (idx === -1) break;

    const headerEnd = sqlText.indexOf('VALUES', idx);
    if (headerEnd === -1) break;

    const header = sqlText.slice(idx, headerEnd);
    const tblMatch = header.match(/INSERT INTO\s+`?([a-zA-Z0-9_]+)`?\s*\(([^)]+)\)/i);
    if (!tblMatch) {
      pos = headerEnd + 6;
      continue;
    }

    const tableName = tblMatch[1];
    const cols = tblMatch[2]
      .split(',')
      .map((c) => c.trim().replace(/^`|`$/g, ''));

    let i = headerEnd + 6;
    const rows = byTable.get(tableName) || [];

    // Parse tuples until semicolon outside quotes
    while (i < len) {
      // skip whitespace and commas
      while (i < len && (sqlText[i] === ' ' || sqlText[i] === '\n' || sqlText[i] === '\r' || sqlText[i] === '\t' || sqlText[i] === ',')) {
        i++;
      }
      if (i >= len || sqlText[i] === ';') {
        i++;
        break;
      }
      if (sqlText[i] !== '(') {
        i++;
        continue;
      }
      i++; // skip '('
      const vals = [];
      while (i < len) {
        while (i < len && (sqlText[i] === ' ' || sqlText[i] === '\n' || sqlText[i] === '\r' || sqlText[i] === '\t')) i++;
        if (sqlText[i] === ')') {
          i++;
          break;
        }
        if (sqlText[i] === "'") {
          i++;
          let buf = '';
          while (i < len) {
            const ch = sqlText[i];
            if (ch === '\\') {
              const next = sqlText[i + 1];
              if (next === 'n') buf += '\n';
              else if (next === 'r') buf += '\r';
              else if (next === 't') buf += '\t';
              else if (next === '0') buf += '\0';
              else buf += next ?? '';
              i += 2;
            } else if (ch === "'" && sqlText[i + 1] === "'") {
              buf += "'";
              i += 2;
            } else if (ch === "'") {
              i++;
              break;
            } else {
              buf += ch;
              i++;
            }
          }
          vals.push({ __quoted: true, val: buf });
        } else {
          let buf = '';
          while (i < len && sqlText[i] !== ',' && sqlText[i] !== ')') {
            buf += sqlText[i++];
          }
          vals.push({ __quoted: false, val: buf.trim() });
        }
        while (i < len && (sqlText[i] === ' ' || sqlText[i] === '\n' || sqlText[i] === '\r' || sqlText[i] === '\t')) i++;
        if (sqlText[i] === ',') i++;
        else if (sqlText[i] === ')') {
          i++;
          break;
        }
      }

      if (vals.length === cols.length) {
        const doc = {};
        for (let c = 0; c < cols.length; c++) {
          doc[cols[c]] = parseValue(vals[c], cols[c]);
        }
        rows.push(doc);
      }
    }

    byTable.set(tableName, rows);
    pos = i;
  }

  return byTable;
}

async function run() {
  console.log(`Reading SQL file: ${SQL_PATH}`);
  const sqlText = fs.readFileSync(SQL_PATH, 'utf8');
  const parsed = parseSqlInserts(sqlText);
  console.log(`Parsed ${parsed.size} tables from SQL.`);

  const conn = await connectDB();
  const db = conn.db;

  for (const [tableName, rows] of parsed.entries()) {
    const map = TABLE_TO_COLLECTION[tableName] || { collection: tableName, idField: 'id' };
    const col = db.collection(map.collection);
    await col.deleteMany({});
    if (rows.length > 0) {
      await col.insertMany(rows, { ordered: false });
    }
    let maxId = 0;
    for (const r of rows) {
      const v = Number(r[map.idField] || 0);
      if (v > maxId) maxId = v;
    }
    await Counter.findByIdAndUpdate(
      map.collection,
      { $set: { seq: maxId } },
      { upsert: true }
    );
    console.log(`  ✔ ${tableName.padEnd(18)} -> ${map.collection.padEnd(18)} : ${rows.length} docs (maxId=${maxId})`);
  }

  console.log('\nMigration to MongoDB Atlas completed successfully!');
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
