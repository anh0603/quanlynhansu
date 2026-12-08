process.env.HR_DEMO_READ_ONLY = '1';
const app = require('../server');

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('_demoRoute') || url.pathname;
  if (!/^\/(hr|api)\//.test(route) || /[?#\\]/.test(route) || route === '/api/demo') {
    res.statusCode = 404;
    res.end();
    return;
  }
  url.searchParams.delete('_demoRoute');
  req.url = route + url.search;
  app(req, res);
};
