'use strict';

const { createHttpHandler } = require('./http-app');
const { TempFrameCache } = require('./temp-frame-cache');
const { ProcessedEventStore } = require('./processed-event-store');
const { FeedService } = require('./feed-service');
const { WhistlePassiveSource } = require('./whistle-passive-source');
const { PassiveCollector } = require('./passive-collector');
const { randomBytes } = require('node:crypto');

function createUiServer(server, options = {}) {
  const frameCache = new TempFrameCache();
  const eventStore = new ProcessedEventStore();
  const feedService = new FeedService();
  const apiToken = process.env.WS_INSPECTOR_API_TOKEN || randomBytes(24).toString('base64url');
  const source = options.baseUrl ? new WhistlePassiveSource({ baseUrl: options.baseUrl }) : null;
  const collector = source ? new PassiveCollector({ source, feeds: feedService, store: eventStore }) : null;
  collector?.start();
  server.on('request', createHttpHandler({
    mode: 'whistle',
    frameCache,
    eventStore,
    feedService,
    collector,
    apiToken
  }));
  const cleanup = () => {
    collector?.stop();
    frameCache.cleanup();
  };
  process.once('exit', cleanup);
  process.once('SIGINT', () => { cleanup(); process.exit(0); });
  process.once('SIGTERM', () => { cleanup(); process.exit(0); });
}

module.exports = { createUiServer };
