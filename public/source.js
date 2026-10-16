'use strict';

(function exposeSources(global) {
  class WhistleSource {
    constructor() {
      this.apiToken = null;
      this.feedId = null;
    }
    async listSessions(cursor, sessionIds = []) {
      const params = new URLSearchParams({ startTime: cursor, count: '200', dumpCount: cursor === '0' ? '200' : '0' });
      if (sessionIds.length) params.set('ids', sessionIds.join(','));
      const url = `/cgi-bin/get-data?${params}`;
      const result = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' }).then((response) => response.json());
      const packet = result.data || {};
      return {
        sessions: Object.values(packet.data || {}).filter((session) => /^wss?:\/\//i.test(session.url || '')),
        nextCursor: packet.lastId || cursor
      };
    }

    async listFrames(sessionId, cursor, signal) {
      const url = `/cgi-bin/get-frames?curReqId=${encodeURIComponent(sessionId)}&lastFrameId=${encodeURIComponent(cursor)}`;
      const result = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer', signal }).then((response) => response.json());
      const frames = Array.isArray(result.frames) ? result.frames : [];
      return { frames, nextCursor: frames.at(-1)?.frameId || cursor };
    }
    async cacheFrames(sessionId, frames) {
      await fetch('api/v1/cache/frames', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId, frames }) });
    }
    async listCachedFrames(sessionId, cursor, signal) {
      const result = await fetch(`api/v1/cache/sessions/${encodeURIComponent(sessionId)}/frames?cursor=${encodeURIComponent(cursor)}`, { cache: 'no-store', signal }).then((response) => response.json());
      return { frames: result.frames || [], nextCursor: result.nextCursor || cursor };
    }
    async pruneCache(sessionIds) {
      await fetch('api/v1/cache/prune', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionIds }) });
    }
    async cacheStats() {
      return fetch('api/v1/cache/stats', { cache: 'no-store' }).then((response) => response.json());
    }
    async initializeProcessedEvents() {
      const access = await fetch('api/v1/access', { cache: 'no-store' }).then((response) => response.json());
      this.apiToken = access.token;
    }
    async createProcessedFeed(sessionUrl, signal) {
      await this.deleteProcessedFeed();
      const escaped = String(sessionUrl).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const response = await fetch('api/v1/feeds', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionUrlPattern: `^${escaped}$` }),
        signal
      });
      if (!response.ok) throw new Error('Unable to create processed event feed');
      const result = await response.json();
      this.feedId = result.feed.id;
      return result.cursor || '0';
    }
    async listProcessedEvents(cursor, signal) {
      const response = await fetch(`api/v1/feeds/${encodeURIComponent(this.feedId)}/events?cursor=${encodeURIComponent(cursor)}&limit=200&waitMs=1000`, {
        cache: 'no-store',
        headers: { authorization: `Bearer ${this.apiToken}` },
        signal
      });
      if (!response.ok) throw new Error(`Unable to read processed events (${response.status})`);
      const result = await response.json();
      return {
        frames: (result.events || []).map((event) => ({
          frameId: event.frameId,
          isClient: event.direction === 'client-to-server',
          bytes: event.bytes,
          encoding: event.encoding,
          data: event.data,
          decodeError: event.decodeError
        })),
        nextCursor: result.nextCursor || cursor
      };
    }
    async deleteProcessedFeed() {
      if (!this.feedId || !this.apiToken) return;
      const feedId = this.feedId;
      this.feedId = null;
      try {
        await fetch(`api/v1/feeds/${encodeURIComponent(feedId)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${this.apiToken}` }
        });
      } catch {}
    }
  }

  class StandaloneSource {
    async listSessions(cursor) {
      const result = await fetch(`api/v1/sessions?cursor=${encodeURIComponent(cursor)}`, { cache: 'no-store' }).then((response) => response.json());
      return { sessions: result.sessions || [], nextCursor: result.nextCursor || cursor };
    }

    async listFrames(sessionId, cursor, signal) {
      const url = `api/v1/sessions/${encodeURIComponent(sessionId)}/frames?cursor=${encodeURIComponent(cursor)}`;
      const result = await fetch(url, { cache: 'no-store', signal }).then((response) => response.json());
      return { frames: result.frames || [], nextCursor: result.nextCursor || cursor };
    }
  }

  async function createSource() {
    const response = await fetch('api/v1/capabilities', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unable to discover inspector capabilities');
    const capabilities = await response.json();
    return {
      capabilities,
      source: capabilities.source === 'standalone' ? new StandaloneSource() : new WhistleSource()
    };
  }

  global.WsInspectorSources = { WhistleSource, StandaloneSource, createSource };
}(window));
