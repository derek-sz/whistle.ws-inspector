#!/usr/bin/env node
'use strict';

const { runStdio } = require('../lib/mcp/server');

runStdio().catch((error) => {
  process.stderr.write(`whistle.ws-inspector MCP failed: ${error.message}\n`);
  process.exitCode = 1;
});
