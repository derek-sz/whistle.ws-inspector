#!/usr/bin/env node
'use strict';

const { loadManifest } = require('../lib/mock-platform-config');
const { MockPlatform } = require('../lib/mock-platform');
const { MockPlatformControlServer } = require('../lib/mock-platform-server');

const manifest = loadManifest(process.argv[2] || 'examples/simple-mock-platform.json');
if (process.env.WS_INSPECTOR_MOCK_CONTROL_PORT) manifest.control.port = Number(process.env.WS_INSPECTOR_MOCK_CONTROL_PORT);
const platform = new MockPlatform(manifest); const control = new MockPlatformControlServer(platform, manifest.control);
Promise.all([control.start(), platform.startAll()]).then(([address]) => process.stdout.write(`${JSON.stringify({ status: 'ready', control: address, projects: platform.list(), token: control.token })}\n`));
async function shutdown() { await platform.stopAll(); await control.stop(); process.exit(0); }
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
