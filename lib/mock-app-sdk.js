'use strict';

const APP_MARK = Symbol.for('ws-inspector.mock-app');

function defineMockApp(definition) {
  if (!definition || typeof definition !== 'object') throw new TypeError('Mock App definition must be an object.');
  const hooks = ['onStart', 'onStop', 'onConnect', 'onMessage', 'onDisconnect'];
  for (const hook of hooks) if (definition[hook] !== undefined && typeof definition[hook] !== 'function') throw new TypeError(`${hook} must be a function.`);
  const jobs = Array.isArray(definition.jobs) ? definition.jobs : [];
  const ids = new Set();
  for (const job of jobs) {
    if (!job?.id || ids.has(job.id)) throw new TypeError('Every Mock App job needs a unique id.');
    if (!Number.isFinite(job.intervalMs) || job.intervalMs < 1) throw new TypeError(`Job ${job.id} intervalMs must be at least 1.`);
    if (typeof job.onTick !== 'function') throw new TypeError(`Job ${job.id} needs onTick.`);
    if (job.scope && !['project', 'connection'].includes(job.scope)) throw new TypeError(`Job ${job.id} scope must be project or connection.`);
    ids.add(job.id);
  }
  return Object.freeze({ ...definition, jobs: jobs.map((job) => Object.freeze({ scope: 'project', maxCatchUpTicks: 1, ...job })), [APP_MARK]: true });
}

function isMockApp(value) { return Boolean(value?.[APP_MARK]); }

function createSimpleApp(logic = {}) {
  const message = logic.message || { mode: 'ignore' };
  if (!['ignore', 'echo', 'reply'].includes(message.mode || 'ignore')) throw new TypeError('Simple message mode must be ignore, echo or reply.');
  const jobs = (logic.jobs || []).map((job) => ({
    id: job.id,
    scope: job.scope || 'connection',
    intervalMs: Number(job.intervalMs),
    maxCatchUpTicks: Number(job.maxCatchUpTicks || 1),
    onTick(ctx) {
      const payload = structuredClone(job.payload);
      if (job.sequenceField && payload && typeof payload === 'object') payload[job.sequenceField] = ctx.event.sequence;
      if (job.scope === 'project') ctx.broadcast(payload); else ctx.send(payload);
    }
  }));
  return defineMockApp({
    id: logic.id || 'simple', jobs,
    onConnect(ctx) { if (logic.onConnect !== undefined) ctx.send(structuredClone(logic.onConnect)); },
    onMessage(ctx, event) {
      if (message.mode === 'echo') ctx.send(Buffer.from(event.data));
      else if (message.mode === 'reply') ctx.send(structuredClone(message.payload));
    }
  });
}

module.exports = { APP_MARK, createSimpleApp, defineMockApp, isMockApp };
