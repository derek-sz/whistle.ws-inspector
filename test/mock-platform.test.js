'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { WebSocket } = require('ws');
const { BoundedScheduler } = require('../lib/mock-scheduler');
const { normalizeManifest, validateManifest } = require('../lib/mock-platform-config');
const { MockPlatform } = require('../lib/mock-platform');
const { MockPlatformControlServer } = require('../lib/mock-platform-server');

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function open(url) { return new Promise((resolve, reject) => { const ws = new WebSocket(url); ws.once('open', () => resolve(ws)); ws.once('error', reject); }); }
function inbox(ws) { const messages = []; ws.on('message', (data) => messages.push(JSON.parse(data))); return messages; }
function openWithInbox(url) { return new Promise((resolve, reject) => { const ws = new WebSocket(url); const messages = inbox(ws); ws.once('open', () => resolve({ ws, messages })); ws.once('error', reject); }); }
function requestStatus(url, headers) { return new Promise((resolve, reject) => { const request = http.get(url, { headers }, (response) => { response.resume(); response.once('end', () => resolve(response.statusCode)); }); request.once('error', reject); }); }
function project(logic, extra = {}) { return { id: 'test-project', driver: { type: 'websocket-server', host: '127.0.0.1', port: 0, paths: ['/stream'], limits: { maxClients: 4, maxBufferedBytes: 1024 * 1024, maxFrameBytes: 1024 * 1024, sessionTtlMs: 1000 } }, logic, ...extra }; }

test('manifest validates loopback, ports and every resource limit', () => {
  const valid = { projects: [project({ type: 'simple', message: { mode: 'echo' }, jobs: [] })] };
  assert.equal(validateManifest(valid).valid, true);
  const invalid = structuredClone(valid); invalid.projects[0].driver.host = '0.0.0.0'; invalid.projects[0].driver.limits.maxClients = -1;
  const result = validateManifest(invalid); assert.equal(result.valid, false); assert.ok(result.issues.some((item) => item.path.endsWith('/host'))); assert.ok(result.issues.some((item) => item.path.endsWith('/maxClients')));
});

test('scheduler skips an unbounded backlog after a long stall', async () => {
  let now = 0; let armed;
  const metrics = { schedulerTicks: 0, skippedTicks: 0, overlappingTicks: 0, schedulerLagMaxMs: 0, errors: 0 };
  const scheduler = new BoundedScheduler({ now: () => now, setTimer: (callback) => { armed = callback; return 1; }, clearTimer: () => {} });
  let calls = 0; scheduler.add({ id: 'job', intervalMs: 50, maxCatchUpTicks: 1 }, () => { calls += 1; }, metrics);
  now = 1050; armed(); await Promise.resolve(); await Promise.resolve();
  assert.equal(calls, 1); assert.equal(metrics.schedulerTicks, 1); assert.equal(metrics.skippedTicks, 20); assert.equal(metrics.schedulerLagMaxMs, 1000); scheduler.stop();
});

test('simple logic offers echo and configurable fixed-rate messages', async (t) => {
  const manifest = normalizeManifest({ projects: [project({ type: 'simple', message: { mode: 'echo' }, jobs: [{ id: 'rate', scope: 'connection', intervalMs: 25, payload: { type: 'tick' }, sequenceField: 'sequence' }] })] });
  const platform = new MockPlatform(manifest); await platform.startAll(); t.after(() => platform.stopAll());
  const target = platform.get('test-project').public().address.endpoints[0]; const { ws, messages } = await openWithInbox(target); t.after(() => ws.close());
  ws.send(JSON.stringify({ hello: true })); await wait(140);
  assert.ok(messages.some((message) => message.hello === true));
  const ticks = messages.filter((message) => message.type === 'tick'); assert.ok(ticks.length >= 4 && ticks.length <= 7); assert.deepEqual(ticks.map((message) => message.sequence), ticks.map((_, index) => index + 1));
});

test('custom code app uses fixtures, state, subscriptions and reconnect sessions', async (t) => {
  const base = path.join(__dirname, '../test-support');
  const manifest = normalizeManifest({ projects: [project({ type: 'module', entry: './custom-mock-app.cjs', options: { label: 'custom' } }, { fixtures: { sample: './sample-fixture.json' } })] }, base);
  const platform = new MockPlatform(manifest); await platform.startAll(); t.after(() => platform.stopAll()); const projectRuntime = platform.get('test-project');
  const url = `${projectRuntime.public().address.endpoints[0]}?session=stable`; const firstOpened = await openWithInbox(url); const first = firstOpened.ws; const firstMessages = firstOpened.messages; first.send(JSON.stringify({ type: 'subscribe', topic: 'updates' })); await wait(75);
  assert.equal(firstMessages[0].fixture, 'neutral-fixture'); assert.ok(firstMessages.some((message) => message.type === 'ack' && message.option === 'custom')); assert.ok(firstMessages.some((message) => message.type === 'update'));
  first.close(); await new Promise((resolve) => first.once('close', resolve)); const secondOpened = await openWithInbox(url); const second = secondOpened.ws; const secondMessages = secondOpened.messages; t.after(() => second.close()); await wait(20);
  assert.equal(secondMessages[0].resumed, true); assert.equal(secondMessages[0].connects, 2);
});

test('slow connection hooks have a bounded queue and observable drops', async (t) => {
  const base = path.join(__dirname, '../test-support');
  const definition = project({ type: 'module', entry: './slow-mock-app.cjs' }); definition.driver.limits.maxPendingHooks = 2;
  const platform = new MockPlatform(normalizeManifest({ projects: [definition] }, base)); await platform.startAll(); t.after(() => platform.stopAll());
  const runtime = platform.get('test-project'); const ws = await open(runtime.public().address.endpoints[0]); t.after(() => ws.close()); await wait(80);
  const connection = [...runtime.connections.values()][0];
  assert.ok(connection.pendingHooks <= 2); assert.ok(runtime.metrics.backpressure > 0); assert.equal(runtime.metrics.eventsDropped, runtime.metrics.backpressure);
});

test('control API authenticates and manages project lifecycle', async (t) => {
  const manifest = normalizeManifest({ control: { port: 0 }, projects: [project({ type: 'simple', message: { mode: 'ignore' }, jobs: [] }, { autostart: false })] });
  const platform = new MockPlatform(manifest); const control = new MockPlatformControlServer(platform, { host: '127.0.0.1', port: 0 }); const address = await control.start(); t.after(async () => { await platform.stopAll(); await control.stop(); });
  const denied = await fetch(`${address.url}api/v1/projects`); assert.equal(denied.status, 401);
  assert.equal(await requestStatus(`${address.url}api/v1/access`, { host: 'example.test' }), 403);
  const headers = { authorization: `Bearer ${control.token}` }; const started = await fetch(`${address.url}api/v1/projects/test-project/start`, { method: 'POST', headers }).then((response) => response.json()); assert.equal(started.status, 'running');
  const paused = await fetch(`${address.url}api/v1/projects/test-project/pause`, { method: 'POST', headers }).then((response) => response.json()); assert.equal(paused.status, 'paused');
  const stopped = await fetch(`${address.url}api/v1/projects/test-project/stop`, { method: 'POST', headers }).then((response) => response.json()); assert.equal(stopped.status, 'stopped');
});
