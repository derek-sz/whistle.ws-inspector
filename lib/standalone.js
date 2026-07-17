'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const { createHttpHandler } = require('./http-app');
const { SessionStore } = require('./session-store');

function createStandaloneServer(options = {}) {
  const store = options.store || new SessionStore(options.storeOptions);
  const ingestToken = options.ingestToken || crypto.randomBytes(24).toString('base64url');
  const server = http.createServer(createHttpHandler({ mode: 'standalone', store, ingestToken }));
  return { server, store, ingestToken };
}

function startStandaloneServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = Number(options.port) || 8898;
  const runtime = createStandaloneServer(options);
  runtime.server.listen(port, host, () => {
    const address = runtime.server.address();
    process.stdout.write(`WebSocket Inspector: http://${host}:${address.port}\n`);
    process.stdout.write(`Local import token: ${runtime.ingestToken}\n`);
  });
  return runtime;
}

if (require.main === module) startStandaloneServer({ port: process.env.WS_INSPECTOR_PORT });

module.exports = { createStandaloneServer, startStandaloneServer };
