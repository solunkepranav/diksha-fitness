const webPush = require('web-push');

let cachedKeys = null;

function resolveVapidKeys() {
  if (cachedKeys) return cachedKeys;

  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY || '';
  const subject = process.env.VAPID_SUBJECT || 'mailto:coach@dikshafit.com';

  if (publicKey && privateKey) {
    webPush.setVapidDetails(subject, publicKey, privateKey);
    cachedKeys = { publicKey, privateKey, subject, configured: true };
    return cachedKeys;
  }

  if (process.env.NODE_ENV === 'production') {
    cachedKeys = { publicKey: '', privateKey: '', subject, configured: false };
    return cachedKeys;
  }

  // Dev/test ephemeral VAPID keypair
  const generated = webPush.generateVAPIDKeys();
  webPush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
  cachedKeys = { ...generated, subject, configured: true };
  return cachedKeys;
}

function getPublicVapidKey() {
  return resolveVapidKeys().publicKey;
}

async function sendPushNotification(subscription, payload) {
  const keys = resolveVapidKeys();
  if (!keys.configured) {
    return { ok: false, error: 'VAPID keys not configured' };
  }
  try {
    await webPush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      JSON.stringify(payload)
    );
    return { ok: true, gone: false };
  } catch (err) {
    const gone = err.statusCode === 404 || err.statusCode === 410;
    return { ok: false, gone, error: err.message };
  }
}

exports.getPublicVapidKey = getPublicVapidKey;
exports.sendPushNotification = sendPushNotification;
module.exports = {
  getPublicVapidKey,
  sendPushNotification,
};
