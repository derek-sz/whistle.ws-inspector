'use strict';

const { randomUUID } = require('node:crypto');
const { decodeForMock, encodeWithCodec } = require('./mock-codec');
const { compileScenario, createRunExpression, dryRunScenario, executeEvent, matchesTarget, validateScenario } = require('./mock-scenario');

class MockConnection {
  constructor(id, url) {
    this.id = id;
    this.url = url;
    this.openedAtMs = Date.now();
    this.state = {};
    this.channels = { 'client-to-server': null, 'server-to-client': null };
    this.runs = new Set();
    this.closed = false;
  }
  public() {
    return { id: this.id, url: this.url, openedAt: new Date(this.openedAtMs).toISOString(), elapsedMs: Date.now() - this.openedAtMs, directions: Object.fromEntries(Object.entries(this.channels).map(([key, value]) => [key, Boolean(value)])), closed: this.closed };
  }
}

class MockRun {
  constructor(compiled, connection, runtime) {
    this.id = randomUUID();
    this.compiled = compiled;
    this.connection = connection;
    this.runtime = runtime;
    this.status = 'running';
    this.startedAtMs = Date.now();
    this.expression = createRunExpression(compiled, connection, () => Date.now());
    this.timers = new Map();
    this.metrics = { scheduled: 0, generated: 0, written: 0, forwarded: 0, dropped: 0, replaced: 0, overflowed: 0, backpressure: 0, errors: 0, bytes: 0, custom: {} };
    this.rateWindow = { startedAt: Date.now(), bytes: 0 };
    this.blockedDirections = new Set();
  }
  public() {
    return { id: this.id, scenarioId: this.compiled.id, scenarioRevision: this.compiled.revision, connectionId: this.connection.id, status: this.status, startedAt: new Date(this.startedAtMs).toISOString(), elapsedMs: Date.now() - this.startedAtMs, metrics: this.metrics };
  }
  stop() {
    this.status = 'stopped';
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

class MockRuntime {
  constructor({ enabled = false, allowDestructive = false, allowedTargets = [], eventStore = null } = {}) {
    this.enabled = enabled;
    this.allowDestructive = allowDestructive;
    this.allowedTargets = allowedTargets.map((value) => new RegExp(value));
    this.eventStore = eventStore;
    this.connections = new Map();
    this.scenarios = new Map();
    this.runs = new Map();
  }
  capabilities() {
    return { enabled: this.enabled, send: this.enabled, mock: this.enabled, replay: false, destructive: this.enabled && this.allowDestructive, schedules: ['fixed-rate', 'ramp'], codecs: ['json', 'utf8', 'base64', 'hex', 'msgpack', 'gzip', 'deflate', 'brotli'], rule: '<target> pipe://ws-inspector', requiresReconnect: true };
  }
  validate(document) { return validateScenario(document, { allowDestructive: this.allowDestructive }); }
  compile(document, testCases = []) {
    const compiled = compileScenario(document, { allowDestructive: this.allowDestructive });
    const testResults = dryRunScenario(compiled, testCases);
    return { valid: true, hash: compiled.hash, normalized: compiled.scenario, risk: compiled.risk, testResults, testsPassed: testResults.every((result) => result.passed) };
  }
  createScenario(document) {
    if (!this.enabled) throw new Error('Active mock runtime is disabled.');
    const compiled = compileScenario(document, { allowDestructive: this.allowDestructive });
    if (!this.targetAllowed(compiled.scenario.spec.target.url.regex)) throw new Error('Scenario target is outside the runtime allowlist.');
    this.scenarios.set(compiled.id, compiled);
    return compiled;
  }
  updateScenario(id, document, expectedHash) {
    const current = this.scenarios.get(id);
    if (!current) return null;
    if (!expectedHash || current.hash !== expectedHash) {
      const error = new Error('Scenario changed after it was read.');
      error.code = 'SCENARIO_HASH_MISMATCH';
      error.details = { expectedHash: expectedHash || null, actualHash: current.hash, revision: current.revision };
      throw error;
    }
    const next = compileScenario(document, { allowDestructive: this.allowDestructive });
    next.id = id; next.revision = current.revision + 1;
    if (!this.targetAllowed(next.scenario.spec.target.url.regex)) throw new Error('Scenario target is outside the runtime allowlist.');
    this.scenarios.set(id, next);
    return next;
  }
  targetAllowed(pattern) {
    return this.allowedTargets.length > 0 && typeof pattern === 'string';
  }
  urlAllowed(url) { return this.allowedTargets.some((allowed) => { allowed.lastIndex = 0; return allowed.test(url); }); }
  listScenarios() { return [...this.scenarios.values()].map((item) => this.publicScenario(item)); }
  getScenario(id) { const item = this.scenarios.get(id); return item && this.publicScenario(item); }
  publicScenario(item) { return { id: item.id, revision: item.revision, hash: item.hash, createdAt: item.createdAt, risk: item.risk, scenario: item.scenario }; }
  removeScenario(id) {
    for (const run of this.runs.values()) if (run.compiled.id === id && run.status !== 'stopped') throw new Error('Stop active runs before deleting a scenario.');
    return this.scenarios.delete(id);
  }
  connectionKey(req) {
    const headers = req.headers || {};
    return String(req.reqId || headers['x-whistle-req-id'] || headers['x-whistle-request-id'] || `${req.url || headers['x-whistle-full-url'] || 'unknown'}:${headers['x-whistle-client-port'] || ''}`);
  }
  attach(direction, req, socket) {
    if (!this.enabled) { socket.on('data', (chunk, opts) => socket.write(chunk, opts)); return null; }
    const id = this.connectionKey(req);
    const url = decodeURIComponent(req.headers?.['x-whistle-full-url'] || req.url || 'ws://unknown.invalid/');
    let connection = this.connections.get(id);
    if (!connection) { connection = new MockConnection(id, url); this.connections.set(id, connection); }
    connection.channels[direction] = socket;
    socket.on('data', (chunk, opts) => this.handleFrame(connection, direction, chunk, opts));
    const close = () => {
      if (connection.channels[direction] === socket) connection.channels[direction] = null;
      if (!Object.values(connection.channels).some(Boolean)) this.closeConnection(connection);
    };
    socket.on('end', close); socket.on('close', close); socket.on('error', close);
    return connection.public();
  }
  closeConnection(connection) {
    if (connection.closed) return;
    connection.closed = true;
    for (const runId of connection.runs) this.stopRun(runId);
    this.connections.delete(connection.id);
  }
  handleFrame(connection, direction, chunk, opts = {}) {
    const decoded = decodeForMock(Buffer.from(chunk));
    const event = { type: direction === 'client-to-server' ? 'frame.client' : 'frame.server', frame: { direction, opcode: opts.binary ? 'binary' : 'text', bytes: chunk.length, ...decoded } };
    const runs = [...connection.runs].map((id) => this.runs.get(id)).filter((run) => run?.status === 'running');
    if (!runs.length) { connection.channels[direction]?.write(chunk, opts); return; }
    let forwarded = false;
    try {
      for (const run of runs) {
        const plan = this.execute(run, event);
        for (const action of plan) {
          if (action.type === 'forward' && !forwarded) { connection.channels[direction]?.write(chunk, opts); run.metrics.forwarded += 1; forwarded = true; }
          else if (action.type === 'drop') run.metrics.dropped += 1;
          else if (action.type === 'replace') { this.write(connection, action.direction || direction, action.buffer, action.binary, run, action); run.metrics.replaced += 1; forwarded = true; }
          else if (action.type === 'emit') this.write(connection, action.direction, action.buffer, action.binary, run, action);
          else if (action.type === 'delay') {
            const timerId = `delay:${Date.now()}:${Math.random()}`;
            const timer = setTimeout(() => { run.timers.delete(timerId); if (run.status !== 'stopped') connection.channels[direction]?.write(chunk, opts); }, Math.max(0, Number(action.ms || 0)));
            run.timers.set(timerId, timer);
          } else if (action.type === 'close') {
            const sides = action.side === 'client' ? ['server-to-client'] : action.side === 'upstream' ? ['client-to-server'] : ['client-to-server', 'server-to-client'];
            sides.forEach((side) => connection.channels[side]?.destroy?.());
            if (sides.length === 2) this.closeConnection(connection);
          }
        }
      }
      if (!forwarded && runs.every((run) => run.compiled.scenario.spec.mode === 'augment')) connection.channels[direction]?.write(chunk, opts);
    } catch {
      runs.forEach((run) => { run.metrics.errors += 1; });
      connection.channels[direction]?.write(chunk, opts);
    }
  }
  execute(run, event) {
    return executeEvent(run, run.connection, event, {
      startProfile: (profile, flowId) => this.startProfile(run, profile, flowId),
      stopProfile: (profile) => this.stopProfile(run, profile),
      recordMetric: (name, value) => { run.metrics.custom[name] = (run.metrics.custom[name] || 0) + value; }
    });
  }
  write(connection, direction, buffer, binary, run, meta = {}) {
    const socket = connection.channels[direction];
    if (!socket || socket.destroyed) { run.metrics.errors += 1; return false; }
    const limits = run.compiled?.scenario?.spec?.limits;
    if (limits) {
      const now = Date.now();
      if (now - run.rateWindow.startedAt >= 1000) run.rateWindow = { startedAt: now, bytes: 0 };
      if (run.rateWindow.bytes + buffer.length > limits.bytesPerSecond) { run.metrics.overflowed += 1; return false; }
      run.rateWindow.bytes += buffer.length;
    }
    const accepted = socket.write(buffer, binary ? { binary: true } : undefined);
    if (accepted === false && run.blockedDirections) {
      run.metrics.backpressure += 1; run.blockedDirections.add(direction);
      socket.once('drain', () => run.blockedDirections.delete(direction));
    }
    run.metrics.written += 1; run.metrics.bytes += buffer.length;
    this.eventStore?.append?.({ source: 'mock', session: { id: connection.id, url: connection.url }, frameId: `mock-${Date.now()}-${run.metrics.written}`, capturedAt: new Date().toISOString(), direction, encoding: decodeForMock(buffer).encoding, bytes: buffer.length, data: decodeForMock(buffer).data, mock: { origin: 'mock', scenarioId: run.compiled.id, scenarioRevision: run.compiled.revision, runId: run.id, flowId: meta.flowId || null, sequence: run.metrics.written } });
    return true;
  }
  startRun({ scenarioId, connectionId }) {
    if (!this.enabled) throw new Error('Active mock runtime is disabled.');
    const compiled = this.scenarios.get(scenarioId); const connection = this.connections.get(connectionId);
    if (!compiled) throw new Error('Scenario not found.');
    if (!connection) throw new Error('Active connection not found.');
    if (!this.urlAllowed(connection.url)) throw new Error('Connection URL is outside the runtime allowlist.');
    if (!matchesTarget(compiled, connection.url)) throw new Error('Scenario does not match the connection URL.');
    if ([...connection.runs].some((id) => this.runs.get(id)?.status !== 'stopped')) throw new Error('Stop the active run on this connection before starting another.');
    const run = new MockRun(compiled, connection, this);
    this.runs.set(run.id, run); connection.runs.add(run.id);
    Object.assign(connection.state, structuredClone(compiled.scenario.spec.initialState));
    this.execute(run, { type: 'control.start' });
    this.execute(run, { type: 'connection.open' });
    run.timers.set('__duration', setTimeout(() => this.stopRun(run.id), compiled.scenario.spec.limits.durationMs));
    return run.public();
  }
  pauseRun(id) { const run = this.runs.get(id); if (!run) return null; run.status = 'paused'; this.execute(run, { type: 'control.pause' }); return run.public(); }
  resumeRun(id) { const run = this.runs.get(id); if (!run) return null; run.status = 'running'; this.execute(run, { type: 'control.resume' }); return run.public(); }
  stopRun(id) { const run = this.runs.get(id); if (!run) return null; if (run.status !== 'stopped') this.execute(run, { type: 'control.stop' }); run.stop(); run.connection.runs.delete(id); return run.public(); }
  listRuns() { return [...this.runs.values()].map((run) => run.public()); }
  getRun(id) { return this.runs.get(id)?.public() || null; }
  startProfile(run, profileName, emitFlowId) {
    const profile = run.compiled.scenario.spec.profiles[profileName];
    if (!profile || run.timers.has(profileName)) return;
    const started = Date.now(); let phaseIndex = 0; let phaseStarted = started;
    const tick = () => {
      if (run.status === 'stopped') return;
      if (run.status === 'paused') { run.timers.set(profileName, setTimeout(tick, 50)); return; }
      if (run.blockedDirections.size) { run.timers.set(profileName, setTimeout(tick, 10)); return; }
      const phase = profile.phases[phaseIndex]; if (!phase) return;
      const elapsed = Date.now() - phaseStarted;
      if (elapsed >= Number(phase.durationMs || Infinity)) { phaseIndex += 1; phaseStarted = Date.now(); return tick(); }
      const schedule = phase.schedule || { type: 'fixed-rate', messagesPerSecond: 1 };
      let rate = Number(schedule.messagesPerSecond || 1);
      if (schedule.type === 'ramp') rate = Number(schedule.fromMessagesPerSecond || 1) + (Number(schedule.toMessagesPerSecond || 1) - Number(schedule.fromMessagesPerSecond || 1)) * Math.min(1, elapsed / Number(phase.durationMs || 1));
      const flow = run.compiled.scenario.spec.flows.find((item) => item.id === emitFlowId);
      if (flow) {
        const eventPlan = executeEvent(run, run.connection, { type: 'timer', profile: profileName }, { onlyFlowId: emitFlowId });
        eventPlan.filter((action) => action.type === 'emit').forEach((action) => { run.metrics.generated += 1; this.write(run.connection, action.direction, action.buffer, action.binary, run, action); });
      }
      run.metrics.scheduled += 1;
      run.timers.set(profileName, setTimeout(tick, Math.max(1, Math.round(1000 / rate))));
    };
    tick();
  }
  stopProfile(run, profileName) { const timer = run.timers.get(profileName); if (timer) clearTimeout(timer); run.timers.delete(profileName); }
  inject(connectionId, input) {
    const connection = this.connections.get(connectionId); if (!connection) throw new Error('Active connection not found.');
    if (!['client-to-server', 'server-to-client'].includes(input.direction)) throw new Error('A valid injection direction is required.');
    if (!['json', 'utf8', 'base64', 'hex'].includes(input.encoding || 'json')) throw new Error('Unsupported manual injection encoding.');
    const encoded = encodeWithCodec(input.data, { frame: input.frame || 'text', encode: [{ type: input.encoding || 'json' }] });
    const buffer = encoded.buffer;
    const synthetic = { id: 'manual', metrics: { written: 0, errors: 0, bytes: 0, backpressure: 0 }, blockedDirections: new Set(), compiled: { id: 'manual', revision: 1 } };
    this.write(connection, input.direction, buffer, encoded.binary, synthetic, { flowId: 'manual-inject' });
    return { bytes: buffer.length, direction: input.direction };
  }
  cleanup() { for (const run of this.runs.values()) run.stop(); this.runs.clear(); this.connections.clear(); }
}

module.exports = { MockRuntime };
