'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_SESSION_LIMIT = 64 * 1024 * 1024;
const DEFAULT_TOTAL_LIMIT = 256 * 1024 * 1024;

class TempFrameCache {
  constructor({ maxBytesPerSession = DEFAULT_SESSION_LIMIT, maxTotalBytes = DEFAULT_TOTAL_LIMIT } = {}) {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-ws-inspector-'));
    this.files = new Map();
    this.closed = false;
    this.maxBytesPerSession = maxBytesPerSession;
    this.maxTotalBytes = maxTotalBytes;
  }

  fileFor(sessionId) {
    const id = String(sessionId);
    if (!/^[\w.-]+$/.test(id)) return null;
    let file = this.files.get(id);
    if (!file) {
      file = path.join(this.dir, `${id}.jsonl`);
      this.files.set(id, file);
    }
    return file;
  }

  append(sessionId, frames) {
    if (this.closed || !Array.isArray(frames) || !frames.length) return;
    const file = this.fileFor(sessionId);
    if (!file) return;
    const lines = frames.map((frame) => JSON.stringify(frame)).join('\n') + '\n';
    fs.appendFileSync(file, lines, 'utf8');
    this.trimSession(file);
    this.trimTotal();
  }

  trimSession(file) {
    if (fs.statSync(file).size <= this.maxBytesPerSession) return;
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    let start = 0;
    let size = Buffer.byteLength(lines.join('\n') + '\n');
    while (start < lines.length && size > this.maxBytesPerSession) {
      size -= Buffer.byteLength(lines[start] + '\n');
      start += 1;
    }
    fs.writeFileSync(file, lines.slice(start).join('\n') + (start < lines.length ? '\n' : ''), 'utf8');
  }

  trimTotal() {
    const files = [...this.files.entries()].filter(([, file]) => fs.existsSync(file))
      .map(([id, file]) => ({ id, file, size: fs.statSync(file).size, time: fs.statSync(file).mtimeMs }))
      .sort((a, b) => a.time - b.time);
    let total = files.reduce((sum, item) => sum + item.size, 0);
    for (const item of files) {
      if (total <= this.maxTotalBytes) break;
      try { fs.rmSync(item.file, { force: true }); } catch {}
      this.files.delete(item.id);
      total -= item.size;
    }
  }

  stats() {
    let bytes = 0;
    for (const file of this.files.values()) if (fs.existsSync(file)) bytes += fs.statSync(file).size;
    return { bytes, maxBytesPerSession: this.maxBytesPerSession, maxTotalBytes: this.maxTotalBytes };
  }

  list(sessionId, after = '-2') {
    const file = this.fileFor(sessionId);
    if (!file || !fs.existsSync(file)) return [];
    const frames = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    if (after === '-2') return frames;
    const index = frames.findIndex((frame) => String(frame.frameId) === String(after));
    return index < 0 ? frames : frames.slice(index + 1);
  }

  removeExcept(activeIds) {
    const active = new Set((activeIds || []).map(String));
    for (const [id, file] of this.files) {
      if (!active.has(id)) {
        try { fs.rmSync(file, { force: true }); } catch {}
        this.files.delete(id);
      }
    }
  }

  cleanup() {
    if (this.closed) return;
    this.closed = true;
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch {}
  }
}

module.exports = { TempFrameCache };
