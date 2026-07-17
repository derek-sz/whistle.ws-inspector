'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  HARD_LIMITS,
  DecodeLimitError,
  decodeBatch
} = require('./frame-service');

const PUBLIC_DIR = path.join(__dirname, '../public');
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/source.js', ['source.js', 'text/javascript; charset=utf-8']]
]);

function commonHeaders(contentType) {
  return {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  };
}

function json(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, { ...commonHeaders('application/json; charset=utf-8'), ...headers });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= HARD_LIMITS.maxRequestBytes) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > HARD_LIMITS.maxRequestBytes) {
        reject(new DecodeLimitError('Request exceeds the server hard limit.', HARD_LIMITS));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new SyntaxError('Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function routeMatch(pathname, pattern) {
  const match = pathname.match(pattern);
  return match && match.slice(1).map(decodeURIComponent);
}

function createHttpHandler({ mode = 'whistle', store = null, ingestToken = null, frameCache = null } = {}) {
  const capabilities = Object.freeze({
    mode,
    inspect: true,
    source: mode === 'whistle' ? 'whistle' : 'standalone',
    ingest: mode === 'standalone',
    connect: false,
    send: false,
    mock: false,
    replay: false
  });

  return async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    try {
      if ((pathname === '/api/decode' || pathname === '/api/v1/decode') && req.method === 'POST') {
        const input = await readJson(req);
        json(res, 200, { frames: decodeBatch(input.frames, input.limits) });
        return;
      }
      if (pathname === '/api/v1/capabilities' && req.method === 'GET') {
        json(res, 200, capabilities);
        return;
      }
      if (mode === 'whistle' && pathname === '/api/v1/cache/frames' && req.method === 'POST') {
        const input = await readJson(req);
        frameCache?.append(input.sessionId, input.frames);
        json(res, 204, {});
        return;
      }
      if (mode === 'whistle' && pathname === '/api/v1/cache/prune' && req.method === 'POST') {
        const input = await readJson(req);
        frameCache?.removeExcept(input.sessionIds);
        json(res, 204, {});
        return;
      }
      if (mode === 'whistle' && pathname === '/api/v1/cache/stats' && req.method === 'GET') {
        json(res, 200, frameCache?.stats() || { bytes: 0 });
        return;
      }
      const cacheFrames = mode === 'whistle' && routeMatch(pathname, /^\/api\/v1\/cache\/sessions\/([^/]+)\/frames$/);
      if (cacheFrames && req.method === 'GET') {
        const frames = frameCache?.list(cacheFrames[0], url.searchParams.get('cursor') || '-2') || [];
        json(res, 200, { frames, nextCursor: frames.at(-1)?.frameId || null });
        return;
      }
      if (mode === 'standalone' && pathname === '/api/v1/sessions' && req.method === 'GET') {
        const sessions = store.listSessions(url.searchParams.get('cursor') || '0');
        json(res, 200, { sessions, nextCursor: sessions.at(-1)?.id || null });
        return;
      }
      const frameRoute = mode === 'standalone' && routeMatch(pathname, /^\/api\/v1\/sessions\/([^/]+)\/frames$/);
      if (frameRoute && req.method === 'GET') {
        const frames = store.listFrames(frameRoute[0], url.searchParams.get('cursor') || '-2');
        json(res, 200, { frames, nextCursor: frames.at(-1)?.frameId || null });
        return;
      }
      if (mode === 'standalone' && pathname === '/api/v1/import' && req.method === 'POST') {
        if (!ingestToken || req.headers.authorization !== `Bearer ${ingestToken}`) {
          json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'A valid local import token is required.' } });
          return;
        }
        const input = await readJson(req);
        const session = store.addSession(input.session);
        store.addFrames(session.id, input.frames);
        json(res, 201, { session });
        return;
      }
      if (pathname.startsWith('/api/')) {
        const knownPath = pathname === '/api/decode' || pathname === '/api/v1/decode' || pathname === '/api/v1/capabilities';
        if (knownPath) json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } }, { allow: knownPath.includes('decode') ? 'POST' : 'GET' });
        else json(res, 404, { error: { code: 'NOT_FOUND', message: 'API route not found.' } });
        return;
      }
      const asset = STATIC_FILES.get(pathname);
      if (asset && req.method === 'GET') {
        const [filename, type] = asset;
        res.writeHead(200, commonHeaders(type));
        res.end(fs.readFileSync(path.join(PUBLIC_DIR, filename)));
        return;
      }
      res.writeHead(404, commonHeaders('text/plain; charset=utf-8'));
      res.end('Not found');
    } catch (error) {
      if (error instanceof DecodeLimitError || error instanceof RangeError) {
        json(res, 413, { error: { code: 'DECODE_LIMIT_EXCEEDED', message: error.message, limits: error.limits } });
      } else if (error instanceof SyntaxError) {
        json(res, 400, { error: { code: 'INVALID_JSON', message: error.message } });
      } else {
        json(res, 400, { error: { code: 'INVALID_REQUEST', message: 'The request could not be processed.' } });
      }
    }
  };
}

module.exports = { createHttpHandler, readJson };
