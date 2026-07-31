'use strict';

class WhistlePassiveSource {
  constructor({ baseUrl, fetchImpl = global.fetch } = {}) {
    if (!baseUrl) throw new TypeError('Whistle baseUrl is required.');
    this.baseUrl = new URL(baseUrl);
    this.fetch = fetchImpl;
  }

  async request(path, signal) {
    const response = await this.fetch(new URL(path, this.baseUrl), {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal
    });
    if (!response.ok) throw new Error(`Whistle API returned ${response.status}.`);
    return response.json();
  }

  async listSessions(cursor = '0', signal) {
    const path = `/cgi-bin/get-data?startTime=${encodeURIComponent(cursor)}&count=200&dumpCount=${cursor === '0' ? 200 : 0}`;
    const result = await this.request(path, signal);
    const packet = result.data || {};
    return {
      sessions: Object.values(packet.data || {}).filter((session) => /^wss?:\/\//i.test(session.url || '')),
      nextCursor: packet.lastId || cursor
    };
  }

  async listFrames(sessionId, cursor = '-2', signal) {
    const path = `/cgi-bin/get-frames?curReqId=${encodeURIComponent(sessionId)}&lastFrameId=${encodeURIComponent(cursor)}`;
    const result = await this.request(path, signal);
    const frames = Array.isArray(result.frames) ? result.frames : [];
    return { frames, nextCursor: frames.at(-1)?.frameId || cursor };
  }
}

module.exports = { WhistlePassiveSource };
