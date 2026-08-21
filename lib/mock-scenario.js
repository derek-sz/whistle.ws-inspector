'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { createExpressionRuntime, deletePath, evaluate, getPath, setPath } = require('./mock-expression');
const { encodeWithCodec } = require('./mock-codec');

const API_VERSION = 'ws-inspector.io/mock/v1alpha1';
const KIND = 'WebSocketMockScenario';
const MODES = new Set(['observe', 'augment', 'override', 'isolate']);
const EVENTS = new Set(['connection.open', 'connection.close', 'frame.client', 'frame.server', 'timer', 'control.start', 'control.pause', 'control.resume', 'control.stop']);
const ACTIONS = new Set(['forward', 'drop', 'replace', 'emit', 'delay', 'close', 'set', 'unset', 'increment', 'startProfile', 'stopProfile', 'recordMetric']);
const DESTRUCTIVE = new Set(['drop', 'replace', 'close']);
const EXPRESSION_OPERATORS = new Set(['const', 'path', 'coalesce', 'all', 'any', 'not', 'eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'exists', 'matches', 'add', 'sub', 'mul', 'div', 'min', 'max', 'clamp', 'length', 'at', 'merge', 'pick', 'now', 'runElapsedMs', 'connectionElapsedMs', 'sequence', 'random', 'randomInt', 'choose', 'object', 'array']);
const CODEC_STEPS = new Set(['json', 'utf8', 'base64', 'hex', 'msgpack', 'gzip', 'deflate', 'brotli']);
const SCHEDULES = new Set(['fixed-rate', 'ramp']);

const DEFAULT_LIMITS = Object.freeze({
  durationMs: 10 * 60 * 1000,
  messagesPerSecond: 1000,
  bytesPerSecond: 16 * 1024 * 1024,
  frameBytes: 1024 * 1024,
  pendingFrames: 5000,
  pendingBytes: 16 * 1024 * 1024,
  stateBytes: 1024 * 1024,
  historyFrames: 100,
  timers: 32
});

class MockRuleError extends Error {
  constructor(message, issues = []) {
    super(message);
    this.name = 'MockRuleError';
    this.issues = issues;
  }
}

function issue(path, code, message) { return { path, code, message }; }
function plainObject(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function stableHash(value) { return `sha256:${createHash('sha256').update(JSON.stringify(value)).digest('hex')}`; }

function walkExpression(node, path, issues, depth = 0) {
  if (depth > 64) { issues.push(issue(path, 'EXPRESSION_DEPTH', 'Expression nesting exceeds 64 levels.')); return; }
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((child, index) => walkExpression(child, `${path}/${index}`, issues, depth + 1)); return; }
  const keys = Object.keys(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'matches' && String(value?.regex || '').length > 512) issues.push(issue(path, 'REGEX_LIMIT', 'Regular expressions are limited to 512 characters.'));
    walkExpression(value, `${path}/${key}`, issues, depth + 1);
  }
}

function requireExpression(node, path, issues) {
  if (!plainObject(node) || Object.keys(node).length !== 1 || !EXPRESSION_OPERATORS.has(Object.keys(node)[0])) {
    issues.push(issue(path, 'EXPRESSION_OPERATOR', 'Expected one supported expression operator.'));
    return;
  }
  walkExpression(node, path, issues);
}

function validateScenario(document, { allowDestructive = false, hardLimits = DEFAULT_LIMITS } = {}) {
  const issues = [];
  if (!plainObject(document)) return { valid: false, issues: [issue('', 'DOCUMENT_TYPE', 'Scenario must be an object.')] };
  if (document.apiVersion !== API_VERSION) issues.push(issue('/apiVersion', 'API_VERSION', `Expected ${API_VERSION}.`));
  if (document.kind !== KIND) issues.push(issue('/kind', 'KIND', `Expected ${KIND}.`));
  if (!document.metadata?.name || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(document.metadata.name)) issues.push(issue('/metadata/name', 'NAME', 'Name must use lowercase letters, digits, and hyphens.'));
  const spec = document.spec;
  if (!plainObject(spec)) return { valid: false, issues: [...issues, issue('/spec', 'SPEC', 'spec must be an object.')] };
  if (!plainObject(spec.target) || typeof spec.target.url?.regex !== 'string' || !spec.target.url.regex) issues.push(issue('/spec/target/url/regex', 'TARGET_REQUIRED', 'An explicit target URL regex is required.'));
  else {
    if (spec.target.url.regex.length > 512) issues.push(issue('/spec/target/url/regex', 'REGEX_LIMIT', 'Target regex is limited to 512 characters.'));
    try { new RegExp(spec.target.url.regex); } catch { issues.push(issue('/spec/target/url/regex', 'REGEX_INVALID', 'Target regex is invalid.')); }
    if (['.*', '^.*$', '*'].includes(spec.target.url.regex)) issues.push(issue('/spec/target/url/regex', 'TARGET_TOO_BROAD', 'A match-all target is not allowed.'));
  }
  const mode = spec.mode || 'augment';
  if (!MODES.has(mode)) issues.push(issue('/spec/mode', 'MODE', `Unknown mode: ${mode}.`));
  if ((mode === 'override' || mode === 'isolate') && !allowDestructive) issues.push(issue('/spec/mode', 'DESTRUCTIVE_DISABLED', 'override/isolate require explicit destructive permission.'));
  const limits = { ...DEFAULT_LIMITS, ...(spec.limits || {}) };
  for (const [key, hard] of Object.entries(hardLimits)) {
    if (!Number.isFinite(limits[key]) || limits[key] <= 0 || limits[key] > hard) issues.push(issue(`/spec/limits/${key}`, 'LIMIT', `${key} must be positive and no greater than ${hard}.`));
  }
  if (!Array.isArray(spec.flows) || !spec.flows.length) issues.push(issue('/spec/flows', 'FLOWS', 'At least one flow is required.'));
  const ids = new Set();
  (spec.flows || []).forEach((flow, index) => {
    const base = `/spec/flows/${index}`;
    if (!flow.id || ids.has(flow.id)) issues.push(issue(`${base}/id`, 'FLOW_ID', 'Flow id is required and must be unique.'));
    ids.add(flow.id);
    if (!EVENTS.has(flow.on)) issues.push(issue(`${base}/on`, 'EVENT', `Unknown event: ${flow.on}.`));
    if (flow.when) requireExpression(flow.when, `${base}/when`, issues);
    if (!Array.isArray(flow.do) || !flow.do.length) issues.push(issue(`${base}/do`, 'ACTIONS', 'Flow must contain at least one action.'));
    (flow.do || []).forEach((action, actionIndex) => {
      const names = Object.keys(action || {});
      const actionPath = `${base}/do/${actionIndex}`;
      if (names.length !== 1 || !ACTIONS.has(names[0])) issues.push(issue(actionPath, 'ACTION', 'Action must contain one known action.'));
      if (DESTRUCTIVE.has(names[0]) && !allowDestructive) issues.push(issue(actionPath, 'DESTRUCTIVE_DISABLED', `${names[0]} requires explicit destructive permission.`));
      const input = action[names[0]] || {};
      if (mode === 'observe' && ['emit', 'replace', 'drop', 'delay', 'close', 'startProfile'].includes(names[0])) issues.push(issue(actionPath, 'MODE_ACTION', `${names[0]} is not allowed in observe mode.`));
      if (mode === 'augment' && ['replace', 'drop', 'delay', 'close'].includes(names[0])) issues.push(issue(actionPath, 'MODE_ACTION', `${names[0]} requires override or isolate mode.`));
      if (['emit', 'replace'].includes(names[0])) {
        if (!['client-to-server', 'server-to-client'].includes(input.direction)) issues.push(issue(`${actionPath}/${names[0]}/direction`, 'DIRECTION', 'A valid direction is required.'));
        if (!input.codec || !Object.hasOwn(spec.codecs || {}, input.codec)) issues.push(issue(`${actionPath}/${names[0]}/codec`, 'CODEC_REFERENCE', 'Action must reference a declared codec.'));
        requireExpression(input.data, `${actionPath}/${names[0]}/data`, issues);
      }
      if (names[0] === 'set') requireExpression(input.value, `${actionPath}/set/value`, issues);
      if (names[0] === 'increment' && input.by) requireExpression(input.by, `${actionPath}/increment/by`, issues);
      if (names[0] === 'recordMetric' && input.value) requireExpression(input.value, `${actionPath}/recordMetric/value`, issues);
      if (names[0] === 'startProfile') {
        if (!Object.hasOwn(spec.profiles || {}, input.profile)) issues.push(issue(`${actionPath}/startProfile/profile`, 'PROFILE_REFERENCE', 'Unknown profile reference.'));
        if (!(spec.flows || []).some((candidate) => candidate.id === input.emit && candidate.on === 'timer')) issues.push(issue(`${actionPath}/startProfile/emit`, 'FLOW_REFERENCE', 'emit must reference a timer flow.'));
      }
    });
  });
  for (const [name, codec] of Object.entries(spec.codecs || {})) {
    if (!['text', 'binary'].includes(codec.frame)) issues.push(issue(`/spec/codecs/${name}/frame`, 'FRAME_TYPE', 'Codec frame must be text or binary.'));
    if (!Array.isArray(codec.encode) || !codec.encode.length) issues.push(issue(`/spec/codecs/${name}/encode`, 'CODEC_STEPS', 'Codec requires at least one encode step.'));
    for (const [index, step] of (codec.encode || []).entries()) if (!CODEC_STEPS.has(step.type)) issues.push(issue(`/spec/codecs/${name}/encode/${index}/type`, 'CODEC_STEP', `Unknown codec step: ${step.type}.`));
  }
  for (const [name, profile] of Object.entries(spec.profiles || {})) {
    if (!Array.isArray(profile.phases) || !profile.phases.length) issues.push(issue(`/spec/profiles/${name}/phases`, 'PHASES', 'Profile requires phases.'));
    for (const [index, phase] of (profile.phases || []).entries()) {
      const schedule = phase.schedule || {};
      if (!SCHEDULES.has(schedule.type)) issues.push(issue(`/spec/profiles/${name}/phases/${index}/schedule/type`, 'SCHEDULE', `Unsupported schedule: ${schedule.type}.`));
      const rate = Number(schedule.messagesPerSecond ?? schedule.toMessagesPerSecond ?? 1);
      if (rate <= 0 || rate > limits.messagesPerSecond) issues.push(issue(`/spec/profiles/${name}/phases/${index}/schedule`, 'RATE_LIMIT', `Profile rate exceeds ${limits.messagesPerSecond} messages/s.`));
    }
  }
  return { valid: issues.length === 0, issues, normalized: issues.length ? null : normalizeScenario(document, limits), risk: summarizeRisk(document) };
}

function normalizeScenario(document, limits) {
  return {
    ...document,
    metadata: { ...document.metadata },
    spec: {
      mode: 'augment', seed: 0, codecs: {}, profiles: {}, fixtures: {}, initialState: {},
      ...document.spec, limits,
      flows: document.spec.flows.map((flow) => ({ ...flow, priority: Number(flow.priority || 0) })).sort((a, b) => b.priority - a.priority)
    }
  };
}

function summarizeRisk(document) {
  const actions = new Set();
  for (const flow of document.spec?.flows || []) for (const action of flow.do || []) actions.add(Object.keys(action)[0]);
  return { mode: document.spec?.mode || 'augment', destructiveActions: [...actions].filter((name) => DESTRUCTIVE.has(name)), activeTarget: document.spec?.target?.url?.regex || null };
}

function compileScenario(document, options) {
  const validation = validateScenario(document, options);
  if (!validation.valid) throw new MockRuleError('Mock scenario validation failed.', validation.issues);
  const scenario = validation.normalized;
  return { id: randomUUID(), revision: 1, hash: stableHash(scenario), scenario, risk: validation.risk, createdAt: new Date().toISOString() };
}

function matchesTarget(compiled, url) { return new RegExp(compiled.scenario.spec.target.url.regex).test(url); }

function renderValue(value, context, runtime) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => renderValue(item, context, runtime));
  if (Object.keys(value).length === 1 && ['const', 'path', 'coalesce', 'all', 'any', 'not', 'eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'exists', 'matches', 'add', 'sub', 'mul', 'div', 'min', 'max', 'clamp', 'length', 'at', 'merge', 'pick', 'now', 'runElapsedMs', 'connectionElapsedMs', 'sequence', 'random', 'randomInt', 'choose', 'object', 'array'].includes(Object.keys(value)[0])) return evaluate(value, context, runtime);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renderValue(item, context, runtime)]));
}

function executeEvent(run, connection, event, hooks = {}) {
  const scenario = run.compiled.scenario;
  const context = { event, connection: connection.public(), frame: event.frame || null, state: connection.state, run: run.public() };
  const plan = [];
  let terminal = null;
  for (const flow of scenario.spec.flows) {
    if (hooks.onlyFlowId && flow.id !== hooks.onlyFlowId) continue;
    if (flow.on !== event.type) continue;
    run.expression.flowId = flow.id;
    if (flow.when && !evaluate(flow.when, context, run.expression)) continue;
    for (const action of flow.do) {
      const [name, input] = Object.entries(action)[0];
      if (['forward', 'drop', 'replace', 'delay'].includes(name)) {
        if (terminal) throw new MockRuleError(`Conflicting terminal actions: ${terminal} and ${name}.`);
        terminal = name;
      }
      if (name === 'set') setPath(context, input.path, renderValue(input.value, context, run.expression));
      else if (name === 'unset') deletePath(context, input.path);
      else if (name === 'increment') setPath(context, input.path, Number(getPath(context, input.path) || 0) + Number(renderValue(input.by ?? { const: 1 }, context, run.expression)));
      else if (name === 'emit' || name === 'replace') {
        const config = name === 'emit' ? input : input;
        const codec = scenario.spec.codecs[config.codec] || { frame: config.frame || 'text', encode: [{ type: config.encoding || 'json' }] };
        const data = renderValue(config.data, context, run.expression);
        const encoded = encodeWithCodec(data, codec, scenario.spec.limits.frameBytes);
        plan.push({ type: name, direction: config.direction, ...encoded, flowId: flow.id });
      } else if (name === 'startProfile') hooks.startProfile?.(input.profile, input.emit, flow.id);
      else if (name === 'stopProfile') hooks.stopProfile?.(input.profile);
      else if (name === 'recordMetric') hooks.recordMetric?.(input.name, Number(renderValue(input.value ?? { const: 1 }, context, run.expression)));
      else if (!['set', 'unset', 'increment'].includes(name)) plan.push({ type: name, ...renderValue(input || {}, context, run.expression), flowId: flow.id });
    }
  }
  if (!terminal && event.type.startsWith('frame.')) plan.unshift({ type: scenario.spec.mode === 'isolate' ? 'drop' : 'forward' });
  if (Buffer.byteLength(JSON.stringify(connection.state)) > scenario.spec.limits.stateBytes) throw new MockRuleError('Connection state exceeds the configured limit.');
  return plan;
}

function createRunExpression(compiled, connection, now) {
  return createExpressionRuntime({ seed: compiled.scenario.spec.seed, connectionId: connection.id, runStartedAt: Date.now(), connectionStartedAt: connection.openedAtMs, now });
}

function dryRunScenario(compiled, testCases = []) {
  if (!Array.isArray(testCases)) throw new MockRuleError('testCases must be an array.');
  if (testCases.length > 100) throw new MockRuleError('testCases is limited to 100 entries.');
  return testCases.map((testCase, index) => {
    const connection = {
      id: `dry-run-${index}`,
      openedAtMs: 0,
      state: structuredClone(compiled.scenario.spec.initialState),
      public: () => ({ id: `dry-run-${index}`, url: testCase.connectionUrl || 'wss://dry-run.example.test/socket', openedAt: new Date(0).toISOString(), elapsedMs: 0, directions: { 'client-to-server': true, 'server-to-client': true }, closed: false })
    };
    const run = {
      compiled,
      expression: createRunExpression(compiled, connection, () => 0),
      public: () => ({ id: `dry-run-${index}`, scenarioId: compiled.id, status: 'dry-run', elapsedMs: 0 })
    };
    const hooks = [];
    try {
      const plan = executeEvent(run, connection, testCase.event || {}, {
        startProfile: (profile, emit) => hooks.push({ type: 'startProfile', profile, emit }),
        stopProfile: (profile) => hooks.push({ type: 'stopProfile', profile }),
        recordMetric: (name, value) => hooks.push({ type: 'recordMetric', name, value })
      });
      const actions = [...plan.map((action) => ({ type: action.type, ...(action.direction ? { direction: action.direction } : {}), ...(action.buffer ? { bytes: action.buffer.length, binary: action.binary } : {}), ...(action.flowId ? { flowId: action.flowId } : {}) })), ...hooks];
      const actionTypes = actions.map((action) => action.type);
      const expectedActions = Array.isArray(testCase.expectedActions) ? testCase.expectedActions : [];
      const missingActions = expectedActions.filter((expected) => !actionTypes.includes(expected));
      return { index, name: testCase.name || `test-${index + 1}`, passed: missingActions.length === 0, expectedActions, missingActions, actions, state: connection.state };
    } catch (error) {
      return { index, name: testCase.name || `test-${index + 1}`, passed: false, expectedActions: testCase.expectedActions || [], error: { code: error.name || 'DRY_RUN_ERROR', message: error.message } };
    }
  });
}

module.exports = { API_VERSION, DEFAULT_LIMITS, KIND, MockRuleError, compileScenario, createRunExpression, dryRunScenario, executeEvent, matchesTarget, stableHash, validateScenario };
