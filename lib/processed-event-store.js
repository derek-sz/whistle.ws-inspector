'use strict';

const { EventEmitter } = require('node:events');

class CursorExpiredError extends Error {
  constructor(earliestCursor) {
    super('Requested events are no longer retained.');
    this.name = 'CursorExpiredError';
    this.earliestCursor = earliestCursor;
  }
}

class ProcessedEventStore {
  constructor({ maxEvents = 50000, maxBytes = 64 * 1024 * 1024 } = {}) {
    this.maxEvents = maxEvents;
    this.maxBytes = maxBytes;
    this.events = [];
    this.bytes = 0;
    this.sequence = 0;
    this.emitter = new EventEmitter();
  }

  append(event) {
    const stored = Object.freeze({ ...event, id: String(++this.sequence) });
    const size = Buffer.byteLength(JSON.stringify(stored));
    this.events.push({ event: stored, size });
    this.bytes += size;
    while (this.events.length > this.maxEvents || this.bytes > this.maxBytes) {
      this.bytes -= this.events.shift().size;
    }
    this.emitter.emit('append');
    return stored;
  }

  earliestCursor() {
    return this.events.length ? String(Number(this.events[0].event.id) - 1) : String(this.sequence);
  }

  list({ cursor = '0', limit = 200, predicate = null } = {}) {
    const after = Number(cursor);
    if (!Number.isSafeInteger(after) || after < 0) throw new TypeError('Cursor must be a non-negative integer.');
    const earliest = Number(this.earliestCursor());
    if (after < earliest) throw new CursorExpiredError(String(earliest));
    const bounded = Math.max(1, Math.min(Number(limit) || 200, 500));
    const matching = [];
    let scannedCursor = after;
    for (const entry of this.events) {
      const id = Number(entry.event.id);
      if (id <= after) continue;
      scannedCursor = id;
      if (!predicate || predicate(entry.event)) matching.push(entry.event);
      if (matching.length >= bounded) break;
    }
    return {
      events: matching,
      nextCursor: String(scannedCursor),
      hasMore: this.events.some((entry) => Number(entry.event.id) > scannedCursor && (!predicate || predicate(entry.event)))
    };
  }

  waitForAppend(timeoutMs, signal) {
    return new Promise((resolve) => {
      let timer;
      const finish = () => {
        clearTimeout(timer);
        this.emitter.removeListener('append', finish);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      this.emitter.once('append', finish);
      signal?.addEventListener('abort', finish, { once: true });
      timer = setTimeout(finish, Math.max(0, Math.min(Number(timeoutMs) || 0, 30000)));
    });
  }

  stats() {
    return {
      events: this.events.length,
      bytes: this.bytes,
      maxEvents: this.maxEvents,
      maxBytes: this.maxBytes,
      earliestCursor: this.earliestCursor(),
      latestCursor: String(this.sequence)
    };
  }
}

module.exports = { CursorExpiredError, ProcessedEventStore };
