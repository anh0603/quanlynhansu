const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = (app) => {
  app.use(createProxyMiddleware(['/hr', '/api', '/uploads'], {
    target: `http://127.0.0.1:${process.env.HR_API_PORT || 9002}`,
  }));
};
