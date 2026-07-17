'use strict';

const { createHttpHandler } = require('./http-app');
const { TempFrameCache } = require('./temp-frame-cache');

function createUiServer(server) {
  const frameCache = new TempFrameCache();
  server.on('request', createHttpHandler({ mode: 'whistle', frameCache }));
  const cleanup = () => frameCache.cleanup();
  process.once('exit', cleanup);
  process.once('SIGINT', () => { cleanup(); process.exit(0); });
  process.once('SIGTERM', () => { cleanup(); process.exit(0); });
}

module.exports = { createUiServer };
