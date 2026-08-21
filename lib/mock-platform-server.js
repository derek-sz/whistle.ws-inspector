'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');

const PUBLIC = path.join(__dirname, '../public');
function json(res, status, value) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(value)); }
function authorized(req, token) { const supplied = Buffer.from(req.headers.authorization || ''); const expected = Buffer.from(`Bearer ${token}`); return supplied.length === expected.length && timingSafeEqual(supplied, expected); }
function loopbackHost(req) {
  try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(`http://${req.headers.host}`).hostname); } catch { return false; }
}

class MockPlatformControlServer {
  constructor(platform, config = {}) { this.platform = platform; this.config = { host: '127.0.0.1', port: 8897, ...config }; this.token = config.token || randomBytes(24).toString('base64url'); this.server = null; }
  async handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost'); const pathname = url.pathname;
    if (pathname === '/' || pathname === '/index.html') { this.static(res, 'platform.html', 'text/html; charset=utf-8'); return; }
    if (pathname === '/platform.js') { this.static(res, 'platform.js', 'text/javascript; charset=utf-8'); return; }
    if (pathname === '/api/v1/access' && req.method === 'GET') {
      if (this.config.allowRemote === true || this.config.exposeTokenInUi === false || !loopbackHost(req)) { json(res, 403, { error: { code: 'TOKEN_UI_DISABLED' } }); return; }
      json(res, 200, { token: this.token, scope: 'mock-platform-control' }); return;
    }
    if (pathname === '/api/v1/health' && req.method === 'GET') { json(res, 200, { status: 'ok', projects: this.platform.list() }); return; }
    if (!pathname.startsWith('/api/v1/') || !authorized(req, this.token)) { json(res, pathname.startsWith('/api/v1/') ? 401 : 404, { error: { code: pathname.startsWith('/api/v1/') ? 'UNAUTHORIZED' : 'NOT_FOUND' } }); return; }
    if (pathname === '/api/v1/projects' && req.method === 'GET') { json(res, 200, { projects: this.platform.list() }); return; }
    const connectionMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/connections$/);
    if (connectionMatch && req.method === 'GET') { const project = this.platform.get(decodeURIComponent(connectionMatch[1])); json(res, project ? 200 : 404, project ? { connections: project.listConnections() } : { error: { code: 'PROJECT_NOT_FOUND' } }); return; }
    const actionMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/(start|pause|resume|stop|reload)$/);
    if (actionMatch && req.method === 'POST') { const result = await this.platform.action(decodeURIComponent(actionMatch[1]), actionMatch[2]); json(res, result ? 200 : 404, result || { error: { code: 'PROJECT_NOT_FOUND' } }); return; }
    json(res, 404, { error: { code: 'NOT_FOUND' } });
  }
  static(res, filename, type) { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" }); fs.createReadStream(path.join(PUBLIC, filename)).pipe(res); }
  async start() { if (this.server?.listening) return this.address(); this.server = http.createServer((req, res) => this.handle(req, res).catch((error) => json(res, 500, { error: { code: error.code || 'INTERNAL_ERROR', message: error.message, issues: error.issues } }))); await new Promise((resolve, reject) => { this.server.once('error', reject); this.server.listen(this.config.port, this.config.host, resolve); }); return this.address(); }
  address() { const address = this.server?.address(); return address && { host: this.config.host, port: address.port, url: `http://${this.config.host}:${address.port}/` }; }
  async stop() { if (!this.server) return; await new Promise((resolve) => this.server.close(resolve)); this.server = null; }
}

module.exports = { MockPlatformControlServer };
