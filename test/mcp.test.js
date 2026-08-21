'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { WsInspectorApiClient, normalizeBaseUrl } = require('../lib/mcp/api-client');
const { createMcpServer } = require('../lib/mcp/server');

test('MCP API client stays loopback by default and authenticates requests', async () => {
  assert.throws(() => normalizeBaseUrl('http://example.test/plugin.ws-inspector'), /loopback/);
  const calls = [];
  const api = new WsInspectorApiClient({ token: 'local-token', fetchImpl: async (url, options) => {
    calls.push({ url: url.toString(), options });
    return new Response(JSON.stringify({ feeds: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  } });
  await api.request('/api/v1/feeds', { query: { limit: 10 } });
  assert.match(calls[0].url, /api\/v1\/feeds\?limit=10$/);
  assert.equal(calls[0].options.headers.authorization, 'Bearer local-token');
});

test('MCP API client refreshes discovered tokens once and times out stalled requests', async () => {
  const calls = [];
  const api = new WsInspectorApiClient({ timeoutMs: 100, fetchImpl: async (url, options) => {
    calls.push({ url: url.toString(), authorization: options.headers.authorization });
    if (url.pathname.endsWith('/access')) return new Response(JSON.stringify({ token: calls.length < 3 ? 'old-token' : 'new-token' }));
    if (options.headers.authorization === 'Bearer old-token') return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED' } }), { status: 401 });
    return new Response(JSON.stringify({ feeds: [] }));
  } });
  assert.deepEqual(await api.request('/api/v1/feeds'), { feeds: [] });
  assert.deepEqual(calls.map((call) => call.authorization), [undefined, 'Bearer old-token', undefined, 'Bearer new-token']);

  const stalled = new WsInspectorApiClient({ token: 'fixed', timeoutMs: 100, fetchImpl: async (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })) });
  await assert.rejects(stalled.request('/api/v1/feeds'), (error) => error.code === 'REQUEST_TIMEOUT');
});

test('MCP exposes LLM-oriented tools, docs and prompt with safety annotations', async (t) => {
  const calls = [];
  const api = { request: async (pathname, options = {}) => {
    calls.push({ pathname, options });
    if (pathname === '/api/v1/capabilities') return { inspect: true, processedEvents: true, mock: false };
    if (pathname.includes('/events')) return { events: [{ id: '1', session: { id: 's', url: 'wss://example.test' }, data: 'x'.repeat(600 * 1024) }], nextCursor: '1', hasMore: false, continuity: 'best-effort' };
    return { ok: true };
  } };
  const server = createMcpServer({ api, env: {} });
  const client = new Client({ name: 'mcp-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => { await client.close(); await server.close(); });

  const tools = await client.listTools();
  assert.ok(tools.tools.length >= 20);
  assert.equal(tools.tools.find((item) => item.name === 'ws_read_events').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find((item) => item.name === 'ws_start_mock_run').annotations.destructiveHint, true);
  assert.equal(tools.tools.find((item) => item.name === 'ws_inject_mock_frame').annotations.openWorldHint, true);

  const capabilities = await client.callTool({ name: 'ws_get_capabilities', arguments: {} });
  assert.deepEqual(capabilities.structuredContent, { inspect: true, processedEvents: true, mock: false });
  assert.equal(calls[0].options.authenticated, false);

  const context = await client.callTool({ name: 'ws_get_mock_authoring_context', arguments: {} });
  assert.equal(context.structuredContent.apiVersion, 'ws-inspector.io/mock/v1alpha1');
  assert.equal(calls.length, 1, 'authoring context is local and does not mutate runtime state');

  const events = await client.callTool({ name: 'ws_read_events', arguments: { feedId: 'feed-1' } });
  assert.equal(events.structuredContent.events[0].dataOmitted, true);
  assert.equal(events.structuredContent.nextCursor, '1');
  assert.ok(events.structuredContent.responseBytes <= events.structuredContent.responseByteLimit);

  const resources = await client.listResources();
  assert.ok(resources.resources.some((item) => item.uri === 'ws-inspector://docs/mock-rules'));
  const doc = await client.readResource({ uri: 'ws-inspector://docs/llm-mock-authoring' });
  assert.match(doc.contents[0].text, /Never run model output directly/);

  const prompts = await client.listPrompts();
  assert.ok(prompts.prompts.some((item) => item.name === 'author-websocket-mock'));
  const prompt = await client.getPrompt({ name: 'author-websocket-mock', arguments: { requirement: 'reply with an acknowledgement', targetUrlRegex: '^wss://example\\.test/socket$' } });
  assert.match(prompt.messages[0].content.text, /Do not save or start it/);
});

test('MCP tool errors remain structured for model self-correction', async (t) => {
  const api = { request: async () => { const error = new Error('Scenario target is outside the runtime allowlist.'); error.code = 'INVALID_REQUEST'; throw error; } };
  const server = createMcpServer({ api, env: {} });
  const client = new Client({ name: 'mcp-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => { await client.close(); await server.close(); });
  const response = await client.callTool({ name: 'ws_get_capabilities', arguments: {} });
  assert.equal(response.isError, true);
  assert.equal(response.structuredContent.error.code, 'INVALID_REQUEST');
});

test('packaged MCP bin negotiates over a real stdio child process', async (t) => {
  const client = new Client({ name: 'stdio-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [require.resolve('../bin/ws-inspector-mcp.js')], stderr: 'pipe' });
  await client.connect(transport);
  t.after(async () => client.close());
  const tools = await client.listTools();
  assert.ok(tools.tools.some((tool) => tool.name === 'ws_compile_mock_scenario'));
  const resources = await client.listResources();
  assert.ok(resources.resources.some((resource) => resource.uri === 'ws-inspector://docs/mock-rules'));
});
