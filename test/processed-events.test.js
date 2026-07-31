'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CursorExpiredError, ProcessedEventStore } = require('../lib/processed-event-store');
const { FeedService } = require('../lib/feed-service');
const { PassiveCollector } = require('../lib/passive-collector');

test('processed event store uses stable cursors and reports retention gaps', () => {
  const store = new ProcessedEventStore({ maxEvents: 2 });
  store.append({ data: 1 });
  store.append({ data: 2 });
  store.append({ data: 3 });
  assert.throws(() => store.list({ cursor: '0' }), CursorExpiredError);
  const page = store.list({ cursor: '1' });
  assert.deepEqual(page.events.map((event) => event.data), [2, 3]);
  assert.equal(page.nextCursor, '3');
});

test('feeds validate generic session, direction and decoded encoding filters', () => {
  const feeds = new FeedService();
  const created = feeds.create({
    sessionUrlPattern: '^wss://stream\\.example\\.test/',
    directions: ['server-to-client'],
    encodings: ['msgpack']
  });
  const feed = feeds.get(created.id);
  assert.equal(feed.matchesSession({ url: 'wss://stream.example.test/ws' }), true);
  assert.equal(feed.matchesEvent({
    session: { url: 'wss://stream.example.test/ws' },
    direction: 'server-to-client',
    encoding: 'gzip+msgpack'
  }), true);
  assert.equal(feed.matchesEvent({
    session: { url: 'wss://stream.example.test/ws' },
    direction: 'client-to-server',
    encoding: 'msgpack'
  }), false);
  assert.throws(() => feeds.create({ sessionUrlPattern: '[' }), /valid regular expression/);
});

test('passive collector decodes matching Whistle frame copies without forwarding', async () => {
  const feeds = new FeedService();
  feeds.create({ sessionUrlPattern: 'stream\\.example\\.test' });
  const store = new ProcessedEventStore();
  let frameCalls = 0;
  const source = {
    async listSessions() {
      return {
        sessions: [{ id: 's1', url: 'wss://stream.example.test/ws' }],
        nextCursor: 's1'
      };
    },
    async listFrames() {
      frameCalls += 1;
      return frameCalls === 1
        ? { frames: [{ frameId: '1785484212345-1', isClient: false, base64: 'gqdjaGFubmVspXB1bHNlpGRhdGGTAQID' }], nextCursor: '1785484212345-1' }
        : { frames: [], nextCursor: '1785484212345-1' };
    }
  };
  const collector = new PassiveCollector({
    source,
    feeds,
    store,
    discoverInterval: 5,
    idleInterval: 5
  });
  collector.start();
  await store.waitForAppend(200);
  collector.stop();
  const page = store.list({ cursor: '0' });
  assert.equal(page.events.length, 1);
  assert.equal(page.events[0].encoding, 'msgpack');
  assert.deepEqual(page.events[0].data, { channel: 'pulse', data: [1, 2, 3] });
  assert.equal(page.events[0].source, 'whistle');
});
