'use strict';

const { createHash } = require('node:crypto');

class MockExpressionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MockExpressionError';
  }
}

function getPath(root, path) {
  if (typeof path !== 'string' || !path || path.includes('__proto__') || path.includes('constructor') || path.includes('prototype')) return undefined;
  return path.split('.').reduce((value, key) => value == null ? undefined : value[key], root);
}

function setPath(root, path, value) {
  const parts = String(path || '').split('.');
  if (!parts.length || parts[0] !== 'state' || parts.some((part) => !part || ['__proto__', 'prototype', 'constructor'].includes(part))) {
    throw new MockExpressionError('State writes must use a safe state.* path.');
  }
  let target = root.state;
  for (let index = 1; index < parts.length - 1; index += 1) {
    const key = parts[index];
    if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) target[key] = {};
    target = target[key];
  }
  target[parts.at(-1)] = value;
}

function deletePath(root, path) {
  const parts = String(path || '').split('.');
  if (parts[0] !== 'state' || parts.length < 2) throw new MockExpressionError('State deletes must use a state.* path.');
  const parent = getPath(root, parts.slice(0, -1).join('.'));
  if (parent && typeof parent === 'object') delete parent[parts.at(-1)];
}

function hash32(value) {
  return createHash('sha256').update(String(value)).digest().readUInt32BE(0);
}

function randomUnit(runtime, stream = 'default') {
  const counterKey = `${runtime.flowId}:${stream}`;
  const sequence = runtime.randomCounters.get(counterKey) || 0;
  runtime.randomCounters.set(counterKey, sequence + 1);
  let state = hash32(`${runtime.seed}:${runtime.connectionId}:${runtime.flowId}:${stream}:${sequence}`) || 1;
  state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
  return (state >>> 0) / 0x100000000;
}

function evaluate(node, context, runtime, budget = { remaining: 10000 }) {
  if (--budget.remaining < 0) throw new MockExpressionError('Expression operation budget exceeded.');
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return node;
  const keys = Object.keys(node);
  if (keys.length !== 1) throw new MockExpressionError('Each expression must contain exactly one operator.');
  const [op] = keys;
  const arg = node[op];
  const ev = (value) => evaluate(value, context, runtime, budget);
  const list = () => {
    if (!Array.isArray(arg)) throw new MockExpressionError(`${op} expects an array.`);
    return arg.map(ev);
  };
  switch (op) {
    case 'const': return arg;
    case 'path': return getPath(context, arg);
    case 'coalesce': return list().find((value) => value !== null && value !== undefined);
    case 'all': return list().every(Boolean);
    case 'any': return list().some(Boolean);
    case 'not': return !ev(arg);
    case 'eq': { const [a, b] = list(); return Object.is(a, b); }
    case 'ne': { const [a, b] = list(); return !Object.is(a, b); }
    case 'gt': { const [a, b] = list(); return a > b; }
    case 'gte': { const [a, b] = list(); return a >= b; }
    case 'lt': { const [a, b] = list(); return a < b; }
    case 'lte': { const [a, b] = list(); return a <= b; }
    case 'in': { const [value, values] = list(); return Array.isArray(values) && values.includes(value); }
    case 'exists': return getPath(context, arg.path) !== undefined;
    case 'matches': {
      const value = String(ev(arg.value) ?? '');
      if (String(arg.regex || '').length > 512) throw new MockExpressionError('Regular expression is too long.');
      return new RegExp(arg.regex, arg.flags || '').test(value);
    }
    case 'add': return list().reduce((sum, value) => Number(sum) + Number(value), 0);
    case 'sub': { const [a, b] = list(); return Number(a) - Number(b); }
    case 'mul': return list().reduce((value, item) => Number(value) * Number(item), 1);
    case 'div': { const [a, b] = list(); if (Number(b) === 0) throw new MockExpressionError('Division by zero.'); return Number(a) / Number(b); }
    case 'min': return Math.min(...list().map(Number));
    case 'max': return Math.max(...list().map(Number));
    case 'clamp': { const [value, min, max] = list().map(Number); return Math.max(min, Math.min(max, value)); }
    case 'length': { const value = ev(arg); return value == null ? 0 : value.length ?? Object.keys(value).length; }
    case 'at': { const [value, index] = list(); return value?.[Number(index)]; }
    case 'merge': return Object.assign({}, ...list());
    case 'pick': { const [value, fields] = list(); return Object.fromEntries((fields || []).filter((key) => Object.hasOwn(value || {}, key)).map((key) => [key, value[key]])); }
    case 'now': return arg === 'iso' ? new Date(runtime.now()).toISOString() : runtime.now();
    case 'runElapsedMs': return runtime.now() - runtime.runStartedAt;
    case 'connectionElapsedMs': return runtime.now() - runtime.connectionStartedAt;
    case 'sequence': {
      const name = String(arg || 'default');
      const next = (runtime.sequences.get(name) || 0) + 1;
      runtime.sequences.set(name, next);
      return next;
    }
    case 'random': return Number(arg.min ?? 0) + randomUnit(runtime, arg.stream) * (Number(arg.max ?? 1) - Number(arg.min ?? 0));
    case 'randomInt': return Math.floor(Number(arg.min ?? 0) + randomUnit(runtime, arg.stream) * (Number(arg.max ?? 1) - Number(arg.min ?? 0) + 1));
    case 'choose': {
      const values = ev(arg.values);
      if (!Array.isArray(values) || !values.length) return undefined;
      return values[Math.floor(randomUnit(runtime, arg.stream) * values.length)];
    }
    case 'object': return Object.fromEntries(Object.entries(arg).map(([key, value]) => [key, ev(value)]));
    case 'array': return arg.map(ev);
    default: throw new MockExpressionError(`Unknown expression operator: ${op}`);
  }
}

function createExpressionRuntime({ seed = 0, connectionId = '', flowId = '', runStartedAt = Date.now(), connectionStartedAt = Date.now(), now = Date.now } = {}) {
  return { seed, connectionId, flowId, runStartedAt, connectionStartedAt, now, randomCounters: new Map(), sequences: new Map() };
}

module.exports = { MockExpressionError, createExpressionRuntime, deletePath, evaluate, getPath, setPath };
