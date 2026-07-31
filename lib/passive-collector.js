'use strict';

const { decodeBatch } = require('./frame-service');

const delay = (milliseconds, signal) => new Promise((resolve) => {
  let timer;
  const finish = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', finish);
    resolve();
  };
  timer = setTimeout(finish, milliseconds);
  signal?.addEventListener('abort', finish, { once: true });
});

function direction(frame) {
  return frame.isClient ? 'client-to-server' : 'server-to-client';
}

class PassiveCollector {
  constructor({ source, feeds, store, discoverInterval = 1000, idleInterval = 250 } = {}) {
    this.source = source;
    this.feeds = feeds;
    this.store = store;
    this.discoverInterval = discoverInterval;
    this.idleInterval = idleInterval;
    this.sessions = new Map();
    this.workers = new Map();
    this.frameCursors = new Map();
    this.sessionCursor = '0';
    this.controller = null;
    this.lastFrameAt = null;
    this.errors = 0;
  }

  start() {
    if (this.controller) return;
    this.controller = new AbortController();
    this.discoveryLoop(this.controller.signal);
  }

  stop() {
    this.controller?.abort();
    this.controller = null;
  }

  async discoveryLoop(signal) {
    while (!signal.aborted) {
      try {
        const page = await this.source.listSessions(this.sessionCursor, signal);
        this.sessionCursor = page.nextCursor || this.sessionCursor;
        for (const session of page.sessions) {
          this.sessions.set(String(session.id), session);
        }
        if (this.sessions.size > 500) {
          const removable = [...this.sessions.values()]
            .filter((session) => !this.workers.has(String(session.id)))
            .sort((a, b) => Number(a.startTime || 0) - Number(b.startTime || 0));
          while (this.sessions.size > 500 && removable.length) {
            const removed = removable.shift();
            this.sessions.delete(String(removed.id));
            this.frameCursors.delete(String(removed.id));
          }
        }
        for (const session of this.sessions.values()) {
          if (this.feeds.matchingSession(session) && !this.workers.has(String(session.id))) {
            const worker = this.frameLoop(session, signal).finally(() => this.workers.delete(String(session.id)));
            this.workers.set(String(session.id), worker);
          }
        }
      } catch (error) {
        if (!signal.aborted) this.errors += 1;
      }
      await delay(this.discoverInterval, signal);
    }
  }

  async frameLoop(session, signal) {
    let cursor = this.frameCursors.get(String(session.id)) || '-2';
    while (!signal.aborted && this.feeds.matchingSession(session)) {
      try {
        const page = await this.source.listFrames(session.id, cursor, signal);
        const frames = page.frames || [];
        for (const raw of frames) {
          cursor = String(raw.frameId || cursor);
          this.frameCursors.set(String(session.id), cursor);
          let decoded;
          try {
            decoded = decodeBatch([raw])[0];
          } catch (error) {
            decoded = {
              ...raw,
              bytes: Buffer.from(raw.base64 || '', 'base64').length,
              encoding: 'binary',
              data: null,
              decodeError: { code: 'DECODE_FAILED', message: error.message }
            };
            delete decoded.base64;
          }
          const capturedAt = Number(String(raw.frameId || '').split('-')[0]) || Date.now();
          this.store.append({
            source: 'whistle',
            session: { id: String(session.id), url: String(session.url || '') },
            frameId: String(raw.frameId || ''),
            capturedAt: new Date(capturedAt).toISOString(),
            direction: direction(raw),
            encoding: decoded.encoding,
            bytes: decoded.bytes,
            data: decoded.data,
            ...(decoded.decodeError ? { decodeError: decoded.decodeError } : {})
          });
          this.lastFrameAt = new Date().toISOString();
        }
        cursor = page.nextCursor || cursor;
        this.frameCursors.set(String(session.id), cursor);
        await delay(frames.length >= 16 ? 0 : this.idleInterval, signal);
      } catch (error) {
        if (!signal.aborted) this.errors += 1;
        await delay(1000, signal);
      }
    }
  }

  stats() {
    return {
      running: Boolean(this.controller),
      sessions: this.sessions.size,
      activeSessions: this.workers.size,
      lastFrameAt: this.lastFrameAt,
      errors: this.errors,
      continuity: 'best-effort'
    };
  }
}

module.exports = { PassiveCollector };
