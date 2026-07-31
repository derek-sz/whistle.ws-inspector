'use strict';

const { randomUUID } = require('node:crypto');

const DIRECTIONS = new Set(['client-to-server', 'server-to-client']);
const ENCODINGS = new Set(['json', 'msgpack', 'text', 'binary']);

function stringList(value, allowed, name) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.some((item) => !allowed.has(item))) {
    throw new TypeError(`${name} contains an unsupported value.`);
  }
  return new Set(value);
}

function compilePattern(source) {
  if (typeof source !== 'string' || !source || source.length > 512) {
    throw new TypeError('sessionUrlPattern must be a non-empty regular expression of at most 512 characters.');
  }
  try {
    return new RegExp(source, 'i');
  } catch {
    throw new TypeError('sessionUrlPattern must be a valid regular expression.');
  }
}

class FeedService {
  constructor({ maxFeeds = 32 } = {}) {
    this.maxFeeds = maxFeeds;
    this.feeds = new Map();
  }

  create(input = {}) {
    if (this.feeds.size >= this.maxFeeds) throw new RangeError('The maximum number of feeds has been reached.');
    const pattern = compilePattern(input.sessionUrlPattern);
    const directions = stringList(input.directions, DIRECTIONS, 'directions');
    const encodings = stringList(input.encodings, ENCODINGS, 'encodings');
    const feed = {
      id: `feed_${randomUUID()}`,
      createdAt: new Date().toISOString(),
      status: 'active',
      sessionUrlPattern: input.sessionUrlPattern,
      directions: directions ? [...directions] : null,
      encodings: encodings ? [...encodings] : null,
      matchesSession: (session) => pattern.test(session.url || ''),
      matchesEvent: (event) => pattern.test(event.session?.url || '')
        && (!directions || directions.has(event.direction))
        && (!encodings || encodings.has(String(event.encoding).split('+').at(-1)))
    };
    this.feeds.set(feed.id, feed);
    return this.serialize(feed);
  }

  get(id) {
    return this.feeds.get(id) || null;
  }

  list() {
    return [...this.feeds.values()].map((feed) => this.serialize(feed));
  }

  remove(id) {
    return this.feeds.delete(id);
  }

  matchingSession(session) {
    return [...this.feeds.values()].some((feed) => feed.matchesSession(session));
  }

  serialize(feed) {
    return {
      id: feed.id,
      createdAt: feed.createdAt,
      status: feed.status,
      sessionUrlPattern: feed.sessionUrlPattern,
      directions: feed.directions,
      encodings: feed.encodings
    };
  }
}

module.exports = { FeedService };
