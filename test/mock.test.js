'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { decodeMessagePack } = require('../lib/decode');
const { encodeMessagePack, encodeWithCodec } = require('../lib/mock-codec');
const { createExpressionRuntime, evaluate } = require('../lib/mock-expression');
const { compileScenario, executeEvent, validateScenario } = require('../lib/mock-scenario');
const { MockRuntime } = require('../lib/mock-runtime');

function scenario(overrides = {}) {
  return {
    apiVersion: 'ws-inspector.io/mock/v1alpha1',
    kind: 'WebSocketMockScenario',
    metadata: { name: 'subscription-stream' },
    spec: {
      target: { url: { regex: '^wss://stream\\.example\\.test/socket$' } },
      mode: 'augment', seed: 42,
      codecs: { json: { frame: 'text', encode: [{ type: 'json' }] } },
      profiles: {}, fixtures: {}, initialState: { count: 0 },
      flows: [{
        id: 'reply', on: 'frame.client',
        when: { eq: [{ path: 'frame.data.type' }, { const: 'subscribe' }] },
        do: [
          { increment: { path: 'state.count', by: { const: 1 } } },
          { emit: { direction: 'server-to-client', codec: 'json', data: { object: { type: { const: 'subscribed' }, count: { path: 'state.count' }, sequence: { sequence: 'reply' } } } } }
        ]
      }],
      ...overrides
    }
  };
}

class FakeSocket extends EventEmitter {
  constructor(writeResult = true) { super(); this.writes = []; this.destroyed = false; this.writeResult = writeResult; }
  write(buffer, opts) { this.writes.push({ buffer: Buffer.from(buffer), opts }); return this.writeResult; }
}

test('mock codecs encode JSON, MessagePack and compression deterministically', () => {
  const value = { type: 'price', values: [1, true, null, 'x'] };
  assert.deepEqual(decodeMessagePack(encodeMessagePack(value)), value);
  const encoded = encodeWithCodec(value, { frame: 'binary', encode: [{ type: 'msgpack' }, { type: 'gzip' }] });
  assert.equal(encoded.binary, true);
  assert.ok(encoded.buffer.length > 0);
});

test('expression random streams and sequences are reproducible', () => {
  const make = () => createExpressionRuntime({ seed: 7, connectionId: 'c', flowId: 'f', now: () => 100 });
  const expression = { array: [{ sequence: 's' }, { randomInt: { min: 1, max: 10, stream: 'r' } }] };
  assert.deepEqual(evaluate(expression, {}, make()), evaluate(expression, {}, make()));
});

test('scenario validation rejects broad targets and destructive actions by default', () => {
  const broad = scenario({ target: { url: { regex: '.*' } } });
  assert.equal(validateScenario(broad).valid, false);
  const destructive = scenario({ mode: 'override', flows: [{ id: 'drop', on: 'frame.server', do: [{ drop: {} }] }] });
  assert.equal(validateScenario(destructive).valid, false);
  assert.equal(validateScenario(destructive, { allowDestructive: true }).valid, true);
  const wrongMode = scenario({ mode: 'augment', flows: [{ id: 'drop', on: 'frame.server', do: [{ drop: {} }] }] });
  assert.equal(validateScenario(wrongMode, { allowDestructive: true }).valid, false);
});

test('compiled scenario updates state and creates an encoded action plan', () => {
  const compiled = compileScenario(scenario());
  const connection = { id: 'c1', openedAtMs: 1, state: { count: 0 }, public: () => ({ id: 'c1', url: 'wss://stream.example.test/socket' }) };
  const run = { compiled, expression: require('../lib/mock-scenario').createRunExpression(compiled, connection, () => 100), public: () => ({ id: 'r1' }) };
  const plan = executeEvent(run, connection, { type: 'frame.client', frame: { data: { type: 'subscribe' } } });
  assert.equal(connection.state.count, 1);
  const emit = plan.find((action) => action.type === 'emit');
  assert.deepEqual(JSON.parse(emit.buffer), { type: 'subscribed', count: 1, sequence: 1 });
});

test('active runtime keeps unmatched traffic transparent and injects both directions', () => {
  const runtime = new MockRuntime({ enabled: true, allowedTargets: ['^wss://stream\\.example\\.test/'] });
  const req = { reqId: 'req-1', url: 'wss://stream.example.test/socket', headers: {} };
  const client = new FakeSocket(); const server = new FakeSocket();
  runtime.attach('client-to-server', req, client);
  runtime.attach('server-to-client', req, server);
  client.emit('data', Buffer.from('{"type":"original"}'), {});
  assert.equal(client.writes.length, 1);
  runtime.inject('req-1', { direction: 'server-to-client', encoding: 'json', data: { ok: true } });
  runtime.inject('req-1', { direction: 'client-to-server', encoding: 'json', data: { command: true } });
  assert.deepEqual(JSON.parse(server.writes.at(-1).buffer), { ok: true });
  assert.deepEqual(JSON.parse(client.writes.at(-1).buffer), { command: true });
});

test('runtime executes matching scenario without dropping original augment traffic', () => {
  const runtime = new MockRuntime({ enabled: true, allowedTargets: ['^wss://stream\\.example\\.test/'] });
  const req = { reqId: 'req-2', url: 'wss://stream.example.test/socket', headers: {} };
  const upstream = new FakeSocket(); const downstream = new FakeSocket();
  runtime.attach('client-to-server', req, upstream); runtime.attach('server-to-client', req, downstream);
  const saved = runtime.createScenario(scenario());
  runtime.startRun({ scenarioId: saved.id, connectionId: 'req-2' });
  upstream.emit('data', Buffer.from('{"type":"subscribe"}'), {});
  assert.equal(upstream.writes.length, 1);
  assert.deepEqual(JSON.parse(downstream.writes.at(-1).buffer), { type: 'subscribed', count: 1, sequence: 1 });
  runtime.cleanup();
});

test('active connection is removed after both pipe directions end', () => {
  const runtime = new MockRuntime({ enabled: true, allowedTargets: ['^wss://stream\\.example\\.test/'] });
  const req = { reqId: 'req-end', url: 'wss://stream.example.test/socket', headers: {} };
  const upstream = new FakeSocket(); const downstream = new FakeSocket();
  runtime.attach('client-to-server', req, upstream); runtime.attach('server-to-client', req, downstream);
  upstream.emit('end');
  assert.equal(runtime.connections.has('req-end'), true);
  downstream.emit('end');
  assert.equal(runtime.connections.has('req-end'), false);
});

test('Whistle pipe writes returning undefined are not treated as backpressure', () => {
  const runtime = new MockRuntime({ enabled: true, allowedTargets: ['^wss://stream\\.example\\.test/'] });
  const req = { reqId: 'req-write', url: 'wss://stream.example.test/socket', headers: {} };
  const upstream = new FakeSocket(null); const downstream = new FakeSocket(null);
  runtime.attach('client-to-server', req, upstream); runtime.attach('server-to-client', req, downstream);
  runtime.inject('req-write', { direction: 'server-to-client', encoding: 'json', data: { ok: true } });
  assert.equal(downstream.writes.length, 1);
});
