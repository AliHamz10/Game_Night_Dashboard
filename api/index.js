'use strict';

// Vercel serverless entry. All /api/* requests are rewritten here
// (see vercel.json); static files in public/ are served by Vercel's CDN.
const { init } = require('../src/bootstrap');

let ready = null;

module.exports = async function handler(req, res) {
  if (!ready) {
    ready = init().catch((err) => {
      ready = null; // retry on the next request
      throw err;
    });
  }
  // vercel.json rewrites /api/<path> to /api?__path=<path>. Restore the
  // original URL for Express (no-op if the platform already kept it).
  const url = new URL(req.url, 'http://local');
  if (url.searchParams.has('__path')) {
    const path = url.searchParams.get('__path');
    url.searchParams.delete('__path');
    const qs = url.searchParams.toString();
    req.url = `/api/${path}${qs ? `?${qs}` : ''}`;
  }

  try {
    const { app } = await ready;
    return app(req, res);
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Server is not configured yet. ' + err.message }));
  }
};
