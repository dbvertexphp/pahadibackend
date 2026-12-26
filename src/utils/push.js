const fs = require('fs');

// Push is optional: it stays off until FIREBASE_SERVICE_ACCOUNT (path to the
// service account JSON of the app's Firebase project) is set in .env.
let messaging = null;
const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT;
if (keyPath) {
  try {
    const { initializeApp, cert } = require('firebase-admin/app');
    const { getMessaging } = require('firebase-admin/messaging');
    initializeApp({ credential: cert(JSON.parse(fs.readFileSync(keyPath, 'utf8'))) });
    messaging = getMessaging();
  } catch (err) {
    console.error('[push] disabled:', err.message);
  }
}

// Data-only message: the app builds the notification from { type, message }.
function sendPush(token, type, message) {
  if (!messaging || !token) return;
  messaging
    .send({ token, data: { type, message: String(message) }, android: { priority: 'high' } })
    .catch((err) => console.error('[push]', err.message));
}

module.exports = { sendPush };
