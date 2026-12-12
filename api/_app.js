const { createApp } = require('../server');

let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = createApp({ disableScheduler: true }).catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

async function resetAppForTests() {
  if (!appPromise) return;
  try {
    const app = await appPromise;
    await app.db.close();
  } finally {
    appPromise = null;
  }
}

module.exports = { getApp, resetAppForTests };
