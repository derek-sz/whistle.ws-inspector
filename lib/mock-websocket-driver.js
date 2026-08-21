'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

class WebSocketServerDriver {
  constructor(config, project) {
    this.config = config; this.project = project; this.connections = new Map(); this.server = null; this.wss = null;
  }
  async start() {
    if (this.server?.listening) return this.address();
    this.server = http.createServer((req, res) => {
      if (new URL(req.url || '/', 'http://localhost').pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(this.project.public())); return; }
      res.writeHead(404); res.end();
    });
    this.wss = new WebSocketServer({ noServer: true, maxPayload: this.config.limits.maxFrameBytes, perMessageDeflate: false });
    this.server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
    this.wss.on('connection', (socket, req, endpoint) => this.connected(socket, req, endpoint));
    await new Promise((resolve, reject) => { this.server.once('error', reject); this.server.listen(this.config.port, this.config.host, resolve); });
    return this.address();
  }
  upgrade(req, socket, head) {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (!this.config.paths.includes(pathname) || this.connections.size >= this.config.limits.maxClients) { socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req, pathname));
  }
  connected(socket, req, endpoint) {
    const id = randomUUID(); const requestUrl = new URL(req.url || '/', 'http://localhost');
    const handle = {
      id, endpoint, request: { pathname: requestUrl.pathname, query: Object.fromEntries(requestUrl.searchParams) }, openedAtMs: Date.now(),
      send: (payload, options = {}) => this.send(id, payload, options), close: (code = 1000, reason = 'mock app closed connection') => socket.close(code, reason)
    };
    this.connections.set(id, { socket, handle }); this.project.openConnection(handle);
    socket.on('message', (data, binary) => this.project.receive(id, Buffer.from(data), { binary }));
    socket.on('close', (code, reason) => { this.connections.delete(id); this.project.closeConnection(id, { code, reason: Buffer.from(reason).toString('utf8') }); });
    socket.on('error', (error) => this.project.connectionError(id, error));
  }
  send(id, payload, { binary } = {}) {
    const item = this.connections.get(id); if (!item || item.socket.readyState !== WebSocket.OPEN) return { accepted: false, reason: 'closed', bytes: 0 };
    if (item.socket.bufferedAmount > this.config.limits.maxBufferedBytes) return { accepted: false, reason: 'backpressure', bytes: 0 };
    let encoded = payload;
    if (!Buffer.isBuffer(encoded) && typeof encoded !== 'string') encoded = JSON.stringify(encoded);
    const bytes = Buffer.byteLength(encoded);
    if (bytes > this.config.limits.maxFrameBytes) return { accepted: false, reason: 'frame-limit', bytes };
    item.socket.send(encoded, { binary: binary ?? Buffer.isBuffer(encoded) }, (error) => { if (error) this.project.connectionError(id, error); });
    return { accepted: true, bytes };
  }
  address() {
    const address = this.server?.address(); if (!address) return null;
    return { host: this.config.host, port: address.port, endpoints: this.config.paths.map((pathname) => `ws://${this.config.host}:${address.port}${pathname}`) };
  }
  async stop() {
    if (!this.server) return;
    for (const { socket } of this.connections.values()) socket.terminate();
    await new Promise((resolve) => this.wss.close(() => this.server.close(resolve)));
    this.connections.clear(); this.wss = null; this.server = null;
  }
}

module.exports = { WebSocketServerDriver };
