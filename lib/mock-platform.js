'use strict';

const fs = require('node:fs');
const { BoundedScheduler } = require('./mock-scheduler');
const { createSimpleApp, defineMockApp, isMockApp } = require('./mock-app-sdk');
const { WebSocketServerDriver } = require('./mock-websocket-driver');

function emptyMetrics() { return { connectionsOpened: 0, connectionsClosed: 0, framesReceived: 0, framesSent: 0, bytesReceived: 0, bytesSent: 0, backpressure: 0, eventsDropped: 0, errors: 0, schedulerTicks: 0, skippedTicks: 0, overlappingTicks: 0, schedulerLagMaxMs: 0, custom: {} }; }
function loadFixtures(files) { return Object.fromEntries(Object.entries(files || {}).map(([name, filename]) => { const data = fs.readFileSync(filename); return [name, filename.endsWith('.json') ? JSON.parse(data) : data]; })); }

class MockProject {
  constructor(definition, options = {}) {
    this.definition = definition; this.id = definition.id; this.status = 'stopped'; this.metrics = emptyMetrics(); this.projectState = {}; this.connections = new Map(); this.sessions = new Map(); this.fixtures = loadFixtures(definition.fixtures); this.now = options.now || (() => Date.now()); this.scheduler = null; this.driver = null; this.app = null; this.startedAtMs = 0;
  }
  loadApp({ reload = false } = {}) {
    if (this.definition.logic.type === 'simple') return createSimpleApp(this.definition.logic);
    const entry = this.definition.logic.entry;
    if (reload) delete require.cache[require.resolve(entry)];
    const exported = require(entry); const factory = exported.default || exported;
    const candidate = typeof factory === 'function' && !isMockApp(factory) ? factory({ defineMockApp, fixtures: this.fixtures, options: structuredClone(this.definition.logic.options || {}) }) : factory;
    return isMockApp(candidate) ? candidate : defineMockApp(candidate);
  }
  async start({ reload = false } = {}) {
    if (this.status === 'running') return this.public();
    if (this.status === 'paused') return this.resume();
    this.app = this.loadApp({ reload }); this.scheduler = new BoundedScheduler(); this.driver = new WebSocketServerDriver(this.definition.driver, this); this.startedAtMs = this.now();
    await this.driver.start(); this.status = 'running'; await this.invoke('onStart', this.context(null, { type: 'project.start' }));
    for (const job of this.app.jobs) this.scheduler.add({ ...job, id: `${this.id}:${job.id}` }, (tick) => this.tick(job, tick), this.metrics);
    return this.public();
  }
  async pause() { if (this.status !== 'running') return this.public(); this.scheduler.pause(); this.status = 'paused'; return this.public(); }
  async resume() { if (this.status !== 'paused') return this.public(); this.scheduler.resume(); this.status = 'running'; return this.public(); }
  async reload() { await this.stop(); return this.start({ reload: true }); }
  async stop() {
    if (this.status === 'stopped') return this.public();
    this.scheduler?.stop(); await this.invoke('onStop', this.context(null, { type: 'project.stop' })); await this.driver?.stop(); this.connections.clear(); this.sessions.clear(); this.status = 'stopped'; return this.public();
  }
  sessionKey(handle) {
    if (typeof this.app.sessionKey !== 'function') return handle.id;
    try { return String(this.app.sessionKey({ endpoint: handle.endpoint, request: structuredClone(handle.request) }) || handle.id); } catch { this.metrics.errors += 1; return handle.id; }
  }
  openConnection(handle) {
    const key = this.sessionKey(handle); const saved = this.sessions.get(key); const now = this.now();
    const connection = { handle, sessionKey: key, state: {}, sessionState: saved?.expiresAt > now ? saved.state : {}, subscriptions: new Set(), openedAtMs: now, queue: Promise.resolve(), pendingHooks: 0, metrics: { framesReceived: 0, framesSent: 0, bytesReceived: 0, bytesSent: 0, backpressure: 0, eventsDropped: 0, errors: 0 } };
    this.connections.set(handle.id, connection); this.metrics.connectionsOpened += 1; this.invoke('onConnect', this.context(connection, { type: 'connection.open', resumed: Boolean(saved?.expiresAt > now) }));
  }
  receive(id, data, options) { const connection = this.connections.get(id); if (!connection) return; connection.metrics.framesReceived += 1; connection.metrics.bytesReceived += data.length; this.metrics.framesReceived += 1; this.metrics.bytesReceived += data.length; this.invoke('onMessage', this.context(connection, { type: 'message', data, text: data.toString('utf8'), binary: Boolean(options.binary) })); }
  closeConnection(id, detail) { const connection = this.connections.get(id); if (!connection) return; this.invoke('onDisconnect', this.context(connection, { type: 'connection.close', ...detail })); this.connections.delete(id); this.metrics.connectionsClosed += 1; this.sessions.set(connection.sessionKey, { state: connection.sessionState, expiresAt: this.now() + this.definition.driver.limits.sessionTtlMs }); }
  connectionError(id) { this.metrics.errors += 1; const connection = this.connections.get(id); if (connection) connection.metrics.errors += 1; }
  async invoke(name, context) {
    if (typeof this.app?.[name] !== 'function') return;
    const run = async () => { try { await this.app[name](context, context.event); } catch { this.metrics.errors += 1; if (context.connection) context.connection.metrics.errors += 1; } };
    if (!context.connection) return run();
    const internal = this.connections.get(context.connection.id);
    if (!internal) return run();
    return this.enqueue(internal, run);
  }
  tick(job, tick) {
    if (this.status !== 'running') return;
    if (job.scope === 'connection') for (const connection of this.connections.values()) this.invokeJob(job, this.context(connection, { type: 'timer', jobId: job.id, ...tick }));
    else this.invokeJob(job, this.context(null, { type: 'timer', jobId: job.id, ...tick }));
    const now = this.now(); for (const [key, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(key);
  }
  async invokeJob(job, context) {
    const run = async () => { try { await job.onTick(context, context.event); } catch { this.metrics.errors += 1; if (context.connection) context.connection.metrics.errors += 1; } };
    if (!context.connection) return run();
    const internal = this.connections.get(context.connection.id); if (!internal) return;
    return this.enqueue(internal, run);
  }
  enqueue(connection, run) {
    if (connection.pendingHooks >= this.definition.driver.limits.maxPendingHooks) {
      this.metrics.backpressure += 1; this.metrics.eventsDropped += 1;
      connection.metrics.backpressure += 1; connection.metrics.eventsDropped += 1;
      return Promise.resolve(false);
    }
    connection.pendingHooks += 1;
    const queued = connection.queue.then(run, run).finally(() => { connection.pendingHooks -= 1; });
    connection.queue = queued;
    return queued;
  }
  send(id, payload, options) {
    const connection = this.connections.get(id); if (!connection) return false;
    const result = connection.handle.send(payload, options);
    if (!result.accepted) { if (result.reason === 'backpressure') { this.metrics.backpressure += 1; connection.metrics.backpressure += 1; } else if (result.reason === 'frame-limit') { this.metrics.errors += 1; connection.metrics.errors += 1; } return false; }
    this.metrics.framesSent += 1; this.metrics.bytesSent += result.bytes; connection.metrics.framesSent += 1; connection.metrics.bytesSent += result.bytes; return true;
  }
  context(connection, event) {
    const project = this;
    return Object.freeze({
      event, connection: connection ? this.publicConnection(connection) : null, fixtures: this.fixtures, projectState: this.projectState,
      connectionState: (id = connection?.handle.id) => project.connections.get(id)?.state || null,
      sessionState: connection?.sessionState || null,
      connections: () => [...project.connections.values()].map((item) => project.publicConnection(item)),
      parseJson: (value = event.data) => JSON.parse(Buffer.from(value).toString('utf8')),
      send: (payload, id = connection?.handle.id, options) => project.send(id, payload, options),
      broadcast: (payload, predicate = () => true, options) => { let sent = 0; for (const item of project.connections.values()) if (predicate(project.publicConnection(item)) && project.send(item.handle.id, payload, options)) sent += 1; return sent; },
      subscribe: (topic, id = connection?.handle.id) => { const item = project.connections.get(id); if (item) item.subscriptions.add(String(topic)); },
      unsubscribe: (topic, id = connection?.handle.id) => project.connections.get(id)?.subscriptions.delete(String(topic)) || false,
      close: (id = connection?.handle.id, code, reason) => project.connections.get(id)?.handle.close(code, reason),
      metric: (name, value = 1) => {
        if (!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)) throw new TypeError('Metric name is invalid.');
        const amount = Number(value); if (!Number.isFinite(amount)) throw new TypeError('Metric value must be finite.');
        project.metrics.custom[name] = (project.metrics.custom[name] || 0) + amount;
      }
    });
  }
  publicConnection(connection) { return { id: connection.handle.id, endpoint: connection.handle.endpoint, request: { pathname: connection.handle.request.pathname, queryKeys: Object.keys(connection.handle.request.query) }, openedAt: new Date(connection.openedAtMs).toISOString(), elapsedMs: this.now() - connection.openedAtMs, subscriptions: [...connection.subscriptions], metrics: { ...connection.metrics } }; }
  public() { return { id: this.id, name: this.definition.name || this.id, logicType: this.definition.logic.type, driverType: this.definition.driver.type, status: this.status, address: this.driver?.address() || null, connections: this.connections.size, startedAt: this.startedAtMs ? new Date(this.startedAtMs).toISOString() : null, elapsedMs: this.startedAtMs ? this.now() - this.startedAtMs : 0, metrics: structuredClone(this.metrics) }; }
  listConnections() { return [...this.connections.values()].map((connection) => this.publicConnection(connection)); }
}

class MockPlatform {
  constructor(manifest) { this.manifest = manifest; this.projects = new Map(manifest.projects.map((definition) => [definition.id, new MockProject(definition)])); }
  async startAll() { try { for (const [id, project] of this.projects) if (project.definition.autostart) { try { await project.start(); } catch (error) { error.message = `Project ${id}: ${error.message}`; throw error; } } return this.list(); } catch (error) { await this.stopAll(); throw error; } }
  async stopAll() { await Promise.all([...this.projects.values()].map((project) => project.stop())); }
  list() { return [...this.projects.values()].map((project) => project.public()); }
  get(id) { return this.projects.get(id) || null; }
  async action(id, action) { const project = this.get(id); if (!project) return null; if (!['start', 'pause', 'resume', 'stop', 'reload'].includes(action)) throw new Error('Unknown project action.'); return project[action](); }
}

module.exports = { MockPlatform, MockProject, emptyMetrics };
