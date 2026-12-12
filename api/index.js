const { getApp } = require('./_app');

module.exports = async function vercelHandler(req, res) {
  try {
    const app = await getApp();
    return await app.handler(req, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err.message || 'Server initialization failed' }));
  }
};
