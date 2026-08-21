'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { clientFromEnvironment } = require('./api-client');
const { invokeTool, toolDefinitions } = require('./tools');
const packageJson = require('../../package.json');

const ROOT = path.resolve(__dirname, '../..');

function createMcpServer({ api = clientFromEnvironment(), env = process.env } = {}) {
  const server = new McpServer({ name: 'whistle-ws-inspector', version: packageJson.version }, {
    instructions: [
      'Call ws_get_capabilities first.',
      'For reading, create a narrow feed and advance nextCursor in small pages.',
      'For Mock, call ws_get_mock_authoring_context and ws_get_mock_capabilities, validate before saving, and never start or inject without explicit user intent.',
      'Mock remains disabled unless the Whistle runtime was explicitly enabled with a target allowlist and pipe rule.',
      'Never request or expose cookies, authorization headers, tokens, browser storage, or complete sensitive production payloads.'
    ].join(' ')
  });

  for (const tool of toolDefinitions(api)) server.registerTool(tool.name, tool.config, (args) => invokeTool(tool, args));

  const resources = [
    ['mock-rules', 'Mock rule specification', 'docs/MOCK_RULES.md'],
    ['llm-mock-authoring', 'LLM Mock authoring guide', 'docs/LLM_MOCK_AUTHORING.md'],
    ['decoded-event-api', 'Decoded-event API', 'docs/API.md']
  ];
  for (const [name, title, filename] of resources) {
    server.registerResource(name, `ws-inspector://docs/${name}`, { title, description: `Local ${title} for whistle.ws-inspector`, mimeType: 'text/markdown' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: fs.readFileSync(path.join(ROOT, filename), 'utf8') }] }));
  }

  server.registerPrompt('author-websocket-mock', {
    title: 'Author a safe WebSocket Mock scenario',
    description: 'Prepare a validated, deterministic ws-inspector scenario from a requirement and redacted samples. This prompt never starts a run.',
    argsSchema: {
      requirement: require('zod').z.string().min(1),
      targetUrlRegex: require('zod').z.string().min(1).max(512),
      redactedSamples: require('zod').z.string().optional()
    }
  }, ({ requirement, targetUrlRegex, redactedSamples = 'No samples supplied.' }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Read ws-inspector://docs/mock-rules and ws-inspector://docs/llm-mock-authoring. Generate a complete ws-inspector.io/mock/v1alpha1 scenario for this requirement: ${requirement}\nTarget URL regex: ${targetUrlRegex}\nRedacted samples: ${redactedSamples}\nDefault to augment mode, list assumptions, never infer an unknown binary protocol, then call ws_validate_mock_scenario. Do not save or start it.` } }] }));

  if (env.WS_INSPECTOR_MCP_EXPOSE_DOC_PATHS === '1') {
    server.registerResource('project-mcp-doc', 'ws-inspector://docs/mcp', { title: 'MCP integration guide', mimeType: 'text/markdown' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: fs.readFileSync(path.join(ROOT, 'docs/MCP.md'), 'utf8') }] }));
  }
  return server;
}

async function runStdio(options) {
  const server = createMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

module.exports = { createMcpServer, runStdio };
