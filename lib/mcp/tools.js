'use strict';

const { z } = require('zod');

const id = z.string().min(1).max(256);
const empty = z.object({}).strict();
const scenario = z.record(z.unknown()).describe('Complete ws-inspector.io/mock/v1alpha1 WebSocketMockScenario JSON document.');
const testCase = z.object({ name: z.string().max(200).optional(), connectionUrl: z.string().url().optional(), event: z.record(z.unknown()), expectedActions: z.array(z.string().min(1).max(64)).max(32).optional() }).strict();
const MAX_EVENT_RESPONSE_BYTES = 512 * 1024;

function boundedEventPage(page, cursor) {
  const events = [];
  let bytes = Buffer.byteLength(JSON.stringify({ ...page, events: [] }));
  let omitted = false;
  for (const event of page.events || []) {
    let candidate = event;
    let size = Buffer.byteLength(JSON.stringify(candidate));
    if (!events.length && bytes + size > MAX_EVENT_RESPONSE_BYTES) {
      const { data, ...metadata } = event;
      candidate = { ...metadata, dataOmitted: true, omittedBytes: Buffer.byteLength(JSON.stringify(data) ?? '') };
      size = Buffer.byteLength(JSON.stringify(candidate));
      omitted = true;
    }
    if (bytes + size > MAX_EVENT_RESPONSE_BYTES) break;
    events.push(candidate);
    bytes += size;
  }
  const consumedAll = events.length === (page.events || []).length;
  return {
    ...page,
    events,
    nextCursor: events.at(-1)?.id || cursor,
    hasMore: !consumedAll || page.hasMore,
    ...(omitted ? { warning: 'One event exceeded the MCP response budget; its data was omitted. Narrow the feed or inspect it locally.' } : {}),
    responseBytes: bytes,
    responseByteLimit: MAX_EVENT_RESPONSE_BYTES
  };
}

function result(data, summary) {
  return {
    content: [{ type: 'text', text: summary ? `${summary}\n${JSON.stringify(data, null, 2)}` : JSON.stringify(data, null, 2) }],
    structuredContent: data && typeof data === 'object' && !Array.isArray(data) ? data : { value: data }
  };
}

function errorResult(error) {
  const data = { error: { code: error.code || 'MCP_TOOL_ERROR', message: error.message, ...(error.status ? { status: error.status } : {}), ...(error.details ? { details: error.details } : {}) } };
  return { ...result(data), isError: true };
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const localWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const deleteLocal = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const trafficWrite = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };

function define(name, title, description, inputSchema, annotations, call) {
  return { name, config: { title, description, inputSchema, annotations }, call };
}

function toolDefinitions(api) {
  const request = (path, options) => api.request(path, options);
  return [
    define('ws_get_capabilities', 'Get ws-inspector capabilities', 'Call first. Reports whether processed events and Active Mock are currently enabled. Disabled Mock cannot be bypassed by MCP.', empty, readOnly, () => request('/api/v1/capabilities', { authenticated: false })),
    define('ws_get_health', 'Get collector health', 'Read passive collector health. Requires the local API token.', empty, readOnly, () => request('/api/v1/health')),
    define('ws_get_stats', 'Get event statistics', 'Read retained-event, feed, and collector statistics without returning frame payloads.', empty, readOnly, () => request('/api/v1/stats')),
    define('ws_create_feed', 'Create decoded-event feed', 'Create a bounded passive feed. Use a narrow WebSocket URL regex and optional transport-level filters; then persist the returned cursor.', z.object({ sessionUrlPattern: z.string().min(1).max(512), directions: z.array(z.enum(['client-to-server', 'server-to-client'])).optional(), encodings: z.array(z.enum(['json', 'msgpack', 'text', 'binary'])).optional() }).strict(), localWrite, (args) => request('/api/v1/feeds', { method: 'POST', body: args })),
    define('ws_list_feeds', 'List decoded-event feeds', 'List active passive feeds. Does not return events.', empty, readOnly, () => request('/api/v1/feeds')),
    define('ws_get_feed', 'Get decoded-event feed', 'Read one feed definition.', z.object({ feedId: id }).strict(), readOnly, ({ feedId }) => request(`/api/v1/feeds/${encodeURIComponent(feedId)}`)),
    define('ws_delete_feed', 'Delete decoded-event feed', 'Delete one passive feed. This stops future collection for that feed but does not affect WebSocket traffic.', z.object({ feedId: id }).strict(), deleteLocal, ({ feedId }) => request(`/api/v1/feeds/${encodeURIComponent(feedId)}`, { method: 'DELETE' })),
    define('ws_read_events', 'Read decoded WebSocket events', 'Read a byte-bounded page from a feed using its cursor. Save nextCursor. Continuity is best-effort; oversized event data is explicitly omitted rather than overflowing model context.', z.object({ feedId: id, cursor: z.string().default('0'), limit: z.number().int().min(1).max(100).default(25), waitMs: z.number().int().min(0).max(30000).default(0) }).strict(), readOnly, async ({ feedId, ...query }) => boundedEventPage(await request(`/api/v1/feeds/${encodeURIComponent(feedId)}/events`, { query }), query.cursor)),
    define('ws_get_mock_capabilities', 'Get Active Mock capabilities', 'Read supported codecs, schedules, reconnect requirement, and destructive permission. Call before authoring or controlling Mock.', empty, readOnly, () => request('/api/v1/mock/capabilities')),
    define('ws_get_mock_authoring_context', 'Get LLM Mock authoring context', 'Return the safe authoring workflow and scenario skeleton. Use this before generating a scenario; validate before saving and never infer unknown binary protocols.', empty, readOnly, async () => ({
      apiVersion: 'ws-inspector.io/mock/v1alpha1',
      workflow: ['get capabilities', 'inspect narrowly filtered redacted samples', 'author complete scenario', 'validate scenario', 'review risk and assumptions', 'save scenario', 'list active connections', 'start only with explicit user intent', 'monitor run', 'stop run'],
      defaults: { mode: 'augment', deterministicSeed: true, perFrameLlmCalls: false },
      safety: ['Never include cookies, authorization, tokens, browser storage, or private keys.', 'Do not infer undocumented binary protocols.', 'Use named random streams.', 'Treat drop, replace, close, override, and isolate as destructive.', 'Mock requires runtime enablement, target allowlist, and an explicit pipe://ws-inspector Whistle rule.'],
      scenarioSkeleton: { apiVersion: 'ws-inspector.io/mock/v1alpha1', kind: 'WebSocketMockScenario', metadata: { name: 'scenario-name', description: '' }, spec: { target: { url: { regex: '^wss://specific\\.example\\.test/socket$' } }, mode: 'augment', seed: 42, limits: {}, codecs: {}, profiles: {}, fixtures: {}, initialState: {}, flows: [] } },
      documents: ['docs/MOCK_RULES.md', 'docs/LLM_MOCK_AUTHORING.md']
    })),
    define('ws_list_mock_connections', 'List active Mock connections', 'List only connections that were explicitly attached through pipe://ws-inspector. Passive captured sessions are not returned and cannot be upgraded in place.', empty, readOnly, () => request('/api/v1/mock/connections')),
    define('ws_validate_mock_scenario', 'Validate Mock scenario', 'Validate a complete scenario without saving or running it. Always call before create/update. Review valid, normalized rule, issues, estimates, and risk.', z.object({ scenario }).strict(), readOnly, ({ scenario: document }) => request('/api/v1/mock/scenarios/validate', { method: 'POST', body: document })),
    define('ws_compile_mock_scenario', 'Compile and dry-run Mock scenario', 'Compile a complete scenario without saving it, return its normalized form and stable hash, and execute up to 100 synthetic test cases. Failed expected actions return a tool error for model repair.', z.object({ scenario, testCases: z.array(testCase).max(100).default([]) }).strict(), readOnly, (body) => request('/api/v1/mock/scenarios/compile', { method: 'POST', body })),
    define('ws_create_mock_scenario', 'Save Mock scenario', 'Save a previously validated complete scenario. This does not start traffic. Present warnings and risk to the user before calling.', z.object({ scenario }).strict(), localWrite, ({ scenario: document }) => request('/api/v1/mock/scenarios', { method: 'POST', body: document })),
    define('ws_list_mock_scenarios', 'List Mock scenarios', 'List saved scenario revisions, hashes, and risk.', empty, readOnly, () => request('/api/v1/mock/scenarios')),
    define('ws_get_mock_scenario', 'Get Mock scenario', 'Read a saved complete scenario by opaque ID.', z.object({ scenarioId: id }).strict(), readOnly, ({ scenarioId }) => request(`/api/v1/mock/scenarios/${encodeURIComponent(scenarioId)}`)),
    define('ws_update_mock_scenario', 'Update Mock scenario', 'Replace a saved scenario with a previously validated complete document. expectedHash is required to prevent overwriting a revision that changed after the model read it.', z.object({ scenarioId: id, expectedHash: z.string().startsWith('sha256:'), scenario }).strict(), localWrite, async ({ scenarioId, expectedHash, scenario: document }) => {
      return request(`/api/v1/mock/scenarios/${encodeURIComponent(scenarioId)}`, { method: 'PUT', body: { expectedHash, scenario: document } });
    }),
    define('ws_delete_mock_scenario', 'Delete Mock scenario', 'Delete a saved scenario. Active runs must be stopped first.', z.object({ scenarioId: id }).strict(), deleteLocal, ({ scenarioId }) => request(`/api/v1/mock/scenarios/${encodeURIComponent(scenarioId)}`, { method: 'DELETE' })),
    define('ws_list_mock_runs', 'List Mock runs', 'List run status and aggregate metrics. Frame payloads are not returned.', empty, readOnly, () => request('/api/v1/mock/runs')),
    define('ws_get_mock_run', 'Get Mock run', 'Read one run status and aggregate metrics.', z.object({ runId: id }).strict(), readOnly, ({ runId }) => request(`/api/v1/mock/runs/${encodeURIComponent(runId)}`)),
    define('ws_start_mock_run', 'Start Mock run', 'Start a saved scenario on an explicitly attached active connection. This can emit or alter WebSocket traffic and requires explicit user intent.', z.object({ scenarioId: id, connectionId: id }).strict(), trafficWrite, (args) => request('/api/v1/mock/runs', { method: 'POST', body: args })),
    define('ws_pause_mock_run', 'Pause Mock run', 'Pause scheduling for a running Mock scenario. Existing network connections remain attached.', z.object({ runId: id }).strict(), trafficWrite, ({ runId }) => request(`/api/v1/mock/runs/${encodeURIComponent(runId)}/pause`, { method: 'POST' })),
    define('ws_resume_mock_run', 'Resume Mock run', 'Resume a paused Mock scenario and its traffic generation.', z.object({ runId: id }).strict(), trafficWrite, ({ runId }) => request(`/api/v1/mock/runs/${encodeURIComponent(runId)}/resume`, { method: 'POST' })),
    define('ws_stop_mock_run', 'Stop Mock run', 'Stop a Mock run and cancel its timers. This is the safe cleanup action.', z.object({ runId: id }).strict(), { ...trafficWrite, destructiveHint: false, idempotentHint: true }, ({ runId }) => request(`/api/v1/mock/runs/${encodeURIComponent(runId)}/stop`, { method: 'POST' })),
    define('ws_inject_mock_frame', 'Inject one Mock frame', 'Inject exactly one synthetic frame into an explicitly attached active connection. Direction is from the browser perspective. Requires explicit user intent.', z.object({ connectionId: id, direction: z.enum(['client-to-server', 'server-to-client']), encoding: z.enum(['json', 'utf8', 'base64', 'hex']).default('json'), frame: z.enum(['text', 'binary']).optional(), data: z.unknown() }).strict(), trafficWrite, ({ connectionId, ...body }) => request(`/api/v1/mock/connections/${encodeURIComponent(connectionId)}/inject`, { method: 'POST', body }))
  ];
}

async function invokeTool(tool, args) {
  try { return result(await tool.call(args), `${tool.config.title} completed.`); } catch (error) { return errorResult(error); }
}

module.exports = { errorResult, invokeTool, result, toolDefinitions };
