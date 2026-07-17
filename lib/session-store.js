'use strict';

class SessionStore {
  constructor({ maxSessions = 500, maxFramesPerSession = 1000 } = {}) {
    this.maxSessions = maxSessions;
    this.maxFramesPerSession = maxFramesPerSession;
    this.sessions = new Map();
  }

  addSession(input = {}) {
    const now = Date.now();
    const id = String(input.id || `${now}-${this.sessions.size + 1}`);
    const session = {
      id,
      url: String(input.url || 'ws://standalone.local/imported'),
      startTime: Number(input.startTime) || now,
      statusCode: input.statusCode || 'imported',
      method: input.method || 'WS'
    };
    this.sessions.set(id, { session, frames: [] });
    while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
    return session;
  }

  addFrames(sessionId, frames) {
    const entry = this.sessions.get(String(sessionId));
    if (!entry) throw new Error('Unknown session');
    const start = entry.frames.length;
    for (const [index, frame] of (Array.isArray(frames) ? frames : []).entries()) {
      entry.frames.push({
        ...frame,
        frameId: String(frame.frameId || `${Date.now()}-${start + index + 1}`),
        isClient: Boolean(frame.isClient),
        base64: String(frame.base64 || '')
      });
    }
    entry.frames = entry.frames.slice(-this.maxFramesPerSession);
    return entry.frames.length;
  }

  listSessions(after = '0') {
    return Array.from(this.sessions.values(), ({ session }) => session)
      .filter((session) => after === '0' || session.id > after);
  }

  listFrames(sessionId, after = '-2') {
    const entry = this.sessions.get(String(sessionId));
    if (!entry) return [];
    if (after === '-2') return entry.frames.slice();
    const index = entry.frames.findIndex((frame) => frame.frameId === after);
    return index < 0 ? entry.frames.slice() : entry.frames.slice(index + 1);
  }
}

module.exports = { SessionStore };
