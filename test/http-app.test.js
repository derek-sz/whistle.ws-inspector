'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { createHttpHandler } = require('../lib/http-app');
const { SessionStore } = require('../lib/session-store');
const { ProcessedEventStore } = require('../lib/processed-event-store');
const { FeedService } = require('../lib/feed-service');
const { MockRuntime } = require('../lib/mock-runtime');

async function request(handler, { method = 'GET', url = '/', body = '', headers = {} } = {}) {
  const req = Readable.from(body ? [Buffer.from(body)] : []);
  Object.assign(req, { method, url, headers });
  return new Promise((resolve, reject) => {
    const response = { statusCode: 200, headers: {}, body: '' };
    const res = {
      writeHead(statusCode, responseHeaders) {
        response.statusCode = statusCode;
        response.headers = responseHeaders;
      },
      end(chunk = '') {
        response.body += chunk.toString();
        resolve(response);
      }
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

test('decode route is exact and returns structured errors', async () => {
  const handler = createHttpHandler();
  const wrongRoute = await request(handler, { method: 'POST', url: '/api/decode-other' });
  assert.equal(wrongRoute.statusCode, 404);
  const malformed = await request(handler, { method: 'POST', url: '/api/decode', body: '{' });
  assert.equal(malformed.statusCode, 400);
  assert.equal(JSON.parse(malformed.body).error.code, 'INVALID_JSON');
  const invalidBase64 = await request(handler, {
    method: 'POST',
    url: '/api/v1/decode',
    body: JSON.stringify({ frames: [{ base64: '%$#' }] })
  });
  assert.equal(invalidBase64.statusCode, 400);
});

test('standalone capabilities are passive and imports require a token', async () => {
  const store = new SessionStore();
  const handler = createHttpHandler({ mode: 'standalone', store, ingestToken: 'test-token' });
  const capabilities = await request(handler, { url: '/api/v1/capabilities' });
  assert.deepEqual(JSON.parse(capabilities.body), {
    mode: 'standalone', inspect: true, source: 'standalone', ingest: true,
    processedEvents: false,
    connect: false, send: false, mock: false, replay: false
  });
  const unauthorized = await request(handler, { method: 'POST', url: '/api/v1/import', body: '{}' });
  assert.equal(unauthorized.statusCode, 401);
  const imported = await request(handler, {
    method: 'POST',
    url: '/api/v1/import',
    headers: { authorization: 'Bearer test-token' },
    body: JSON.stringify({ session: { id: 's1', url: 'ws://example.test' }, frames: [{ base64: 'eyJvayI6dHJ1ZX0=' }] })
  });
  assert.equal(imported.statusCode, 201);
  assert.equal(store.listFrames('s1').length, 1);
});

test('processed event feeds require authentication and return decoded data by cursor', async () => {
  const eventStore = new ProcessedEventStore();
  const feedService = new FeedService();
  const handler = createHttpHandler({ eventStore, feedService, apiToken: 'local-token' });
  const unauthorized = await request(handler, { method: 'GET', url: '/api/v1/feeds' });
  assert.equal(unauthorized.statusCode, 401);
  const headers = { authorization: 'Bearer local-token' };
  const created = await request(handler, {
    method: 'POST',
    url: '/api/v1/feeds',
    headers,
    body: JSON.stringify({
      sessionUrlPattern: '^wss://stream\\.example\\.test/',
      directions: ['server-to-client'],
      encodings: ['msgpack']
    })
  });
  assert.equal(created.statusCode, 201);
  const feed = JSON.parse(created.body).feed;
  eventStore.append({
    session: { id: 's1', url: 'wss://stream.example.test/ws' },
    direction: 'server-to-client',
    encoding: 'msgpack',
    data: [1, 'value']
  });
  eventStore.append({
    session: { id: 's2', url: 'wss://other.example.test/ws' },
    direction: 'server-to-client',
    encoding: 'msgpack',
    data: [2, 'ignored']
  });
  const events = await request(handler, {
    url: `/api/v1/feeds/${encodeURIComponent(feed.id)}/events?cursor=0`,
    headers
  });
  assert.equal(events.statusCode, 200);
  const page = JSON.parse(events.body);
  assert.deepEqual(page.events.map((event) => event.data), [[1, 'value']]);
  assert.equal(page.nextCursor, '2');
  assert.equal(page.continuity, 'best-effort');
});

test('active mock routes require authentication and validate scenario documents', async () => {
  const mockRuntime = new MockRuntime({ enabled: true, allowedTargets: ['^wss://stream\\.example\\.test/'] });
  const handler = createHttpHandler({ mode: 'whistle', apiToken: 'mock-token', mockRuntime });
  const capabilities = JSON.parse((await request(handler, { url: '/api/v1/capabilities' })).body);
  assert.equal(capabilities.mock, true);
  assert.deepEqual(capabilities.mockRuntime.schedules, ['fixed-rate', 'ramp']);
  assert.equal((await request(handler, { url: '/api/v1/mock/connections' })).statusCode, 401);
  const headers = { authorization: 'Bearer mock-token', 'content-type': 'application/json' };
  const document = {
    apiVersion: 'ws-inspector.io/mock/v1alpha1', kind: 'WebSocketMockScenario', metadata: { name: 'api-test' },
    spec: {
      target: { url: { regex: '^wss://stream\\.example\\.test/socket$' } }, mode: 'augment', codecs: { json: { frame: 'text', encode: [{ type: 'json' }] } },
      flows: [{ id: 'reply', on: 'frame.client', do: [{ emit: { direction: 'server-to-client', codec: 'json', data: { object: { ok: { const: true } } } } }] }]
    }
  };
  const validated = await request(handler, { method: 'POST', url: '/api/v1/mock/scenarios/validate', headers, body: JSON.stringify(document) });
  assert.equal(validated.statusCode, 200);
  assert.equal(JSON.parse(validated.body).valid, true);
  const compiled = await request(handler, {
    method: 'POST', url: '/api/v1/mock/scenarios/compile', headers,
    body: JSON.stringify({ scenario: document, testCases: [{ name: 'reply', event: { type: 'frame.client', frame: { data: {} } }, expectedActions: ['emit'] }] })
  });
  assert.equal(compiled.statusCode, 200);
  assert.equal(JSON.parse(compiled.body).testResults[0].passed, true);
  assert.match(JSON.parse(compiled.body).hash, /^sha256:/);
  const created = await request(handler, { method: 'POST', url: '/api/v1/mock/scenarios', headers, body: JSON.stringify(document) });
  assert.equal(created.statusCode, 201);
  const saved = JSON.parse(created.body);
  assert.equal(saved.scenario.metadata.name, 'api-test');
  const conflict = await request(handler, {
    method: 'PUT', url: `/api/v1/mock/scenarios/${saved.id}`, headers,
    body: JSON.stringify({ expectedHash: 'sha256:stale', scenario: document })
  });
  assert.equal(conflict.statusCode, 409);
  assert.equal(JSON.parse(conflict.body).error.code, 'SCENARIO_HASH_MISMATCH');
  const updated = await request(handler, {
    method: 'PUT', url: `/api/v1/mock/scenarios/${saved.id}`, headers,
    body: JSON.stringify({ expectedHash: saved.hash, scenario: document })
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(JSON.parse(updated.body).revision, 2);
});
