'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const {
  HARD_LIMITS,
  DecodeLimitError,
  decodeBatch
} = require('./frame-service');
const { CursorExpiredError } = require('./processed-event-store');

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

function authorized(req, token) {
  if (!token) return false;
  const supplied = req.headers.authorization || '';
  const expected = `Bearer ${token}`;
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function publicFeed(feed) {
  return feed && {
    id: feed.id,
    createdAt: feed.createdAt,
    status: feed.status,
    sessionUrlPattern: feed.sessionUrlPattern,
    directions: feed.directions,
    encodings: feed.encodings
  };
}

function createHttpHandler({
  mode = 'whistle',
  store = null,
  ingestToken = null,
  frameCache = null,
  eventStore = null,
  feedService = null,
  collector = null,
  apiToken = null
} = {}) {
  const capabilities = Object.freeze({
    mode,
    inspect: true,
    source: mode === 'whistle' ? 'whistle' : 'standalone',
    ingest: mode === 'standalone',
    processedEvents: Boolean(eventStore && feedService),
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
      if (pathname === '/api/v1/access' && req.method === 'GET' && apiToken) {
        json(res, 200, { token: apiToken, scope: 'processed-events', transport: 'bearer' });
        return;
      }
      if (pathname.startsWith('/api/v1/feeds') || pathname === '/api/v1/health' || pathname === '/api/v1/stats') {
        if (!authorized(req, apiToken)) {
          json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'A valid local API token is required.' } });
          return;
        }
      }
      if (pathname === '/api/v1/feeds' && req.method === 'POST' && feedService) {
        const input = await readJson(req);
        const feed = feedService.create(input);
        json(res, 201, { feed, cursor: eventStore?.stats().latestCursor || '0' });
        return;
      }
      if (pathname === '/api/v1/feeds' && req.method === 'GET' && feedService) {
        json(res, 200, { feeds: feedService.list() });
        return;
      }
      const feedRoute = feedService && routeMatch(pathname, /^\/api\/v1\/feeds\/([^/]+)$/);
      if (feedRoute && req.method === 'GET') {
        const feed = feedService.get(feedRoute[0]);
        if (!feed) {
          json(res, 404, { error: { code: 'FEED_NOT_FOUND', message: 'Feed not found.' } });
          return;
        }
        json(res, 200, { feed: publicFeed(feed) });
        return;
      }
      if (feedRoute && req.method === 'DELETE') {
        if (!feedService.remove(feedRoute[0])) {
          json(res, 404, { error: { code: 'FEED_NOT_FOUND', message: 'Feed not found.' } });
          return;
        }
        res.writeHead(204, commonHeaders('application/json; charset=utf-8'));
        res.end();
        return;
      }
      const feedEvents = feedService && routeMatch(pathname, /^\/api\/v1\/feeds\/([^/]+)\/events$/);
      if (feedEvents && req.method === 'GET') {
        const feed = feedService.get(feedEvents[0]);
        if (!feed) {
          json(res, 404, { error: { code: 'FEED_NOT_FOUND', message: 'Feed not found.' } });
          return;
        }
        const query = {
          cursor: url.searchParams.get('cursor') || '0',
          limit: url.searchParams.get('limit') || 200,
          predicate: feed.matchesEvent
        };
        let page = eventStore.list(query);
        const waitMs = Math.max(0, Math.min(Number(url.searchParams.get('waitMs')) || 0, 30000));
        if (!page.events.length && waitMs) {
          const controller = new AbortController();
          res.once('close', () => controller.abort());
          await eventStore.waitForAppend(waitMs, controller.signal);
          if (!controller.signal.aborted) page = eventStore.list(query);
        }
        json(res, 200, { ...page, continuity: 'best-effort' });
        return;
      }
      if (pathname === '/api/v1/health' && req.method === 'GET' && collector) {
        json(res, 200, { status: 'ok', collector: collector.stats() });
        return;
      }
      if (pathname === '/api/v1/stats' && req.method === 'GET' && eventStore) {
        json(res, 200, { store: eventStore.stats(), collector: collector?.stats() || null, feeds: feedService?.list().length || 0 });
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
      if (error instanceof CursorExpiredError) {
        json(res, 410, { error: { code: 'CURSOR_EXPIRED', message: error.message, earliestCursor: error.earliestCursor } });
      } else if (error instanceof DecodeLimitError || error instanceof RangeError) {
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
