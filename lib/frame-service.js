'use strict';

const { decodeFrame } = require('./decode');

const HARD_LIMITS = Object.freeze({
  maxFrames: 500,
  maxFrameBytes: 8 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
  maxInflateBytes: 32 * 1024 * 1024,
  maxRequestBytes: 28 * 1024 * 1024
});
const DEFAULT_LIMITS = Object.freeze({
  maxFrames: 200,
  maxFrameBytes: 4 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxInflateBytes: 16 * 1024 * 1024
});

class DecodeLimitError extends RangeError {
  constructor(message, limits) {
    super(message);
    this.name = 'DecodeLimitError';
    this.limits = limits;
  }
}

function configuredLimits(input = {}) {
  const result = {};
  for (const name of Object.keys(DEFAULT_LIMITS)) {
    const requested = Number(input[name]);
    result[name] = Number.isFinite(requested) && requested > 0
      ? Math.min(Math.floor(requested), HARD_LIMITS[name])
      : DEFAULT_LIMITS[name];
  }
  return result;
}

function decodeBase64(value) {
  if (typeof value !== 'string') throw new TypeError('Frame base64 must be a string.');
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new TypeError('Frame base64 is invalid.');
  }
  return Buffer.from(value, 'base64');
}

function decodeBatch(inputFrames, requestedLimits) {
  const limits = configuredLimits(requestedLimits);
  const frames = Array.isArray(inputFrames) ? inputFrames : [];
  if (frames.length > limits.maxFrames) {
    throw new DecodeLimitError(`Batch contains ${frames.length} frames; limit is ${limits.maxFrames}.`, limits);
  }

  let totalBytes = 0;
  return frames.map((frame) => {
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw new TypeError('Each frame must be an object.');
    const payload = decodeBase64(frame.base64 || '');
    if (payload.length > limits.maxFrameBytes) {
      throw new DecodeLimitError(`A frame is ${payload.length} bytes; per-frame limit is ${limits.maxFrameBytes}.`, limits);
    }
    totalBytes += payload.length;
    if (totalBytes > limits.maxTotalBytes) {
      throw new DecodeLimitError(`Batch payload is larger than the ${limits.maxTotalBytes}-byte limit.`, limits);
    }
    const decoded = decodeFrame(payload, {
      maxInflateBytes: limits.maxInflateBytes,
      maxCompressionDepth: 8,
      maxDepth: 64,
      maxCollectionLength: 100000,
      maxStringBytes: limits.maxInflateBytes
    });
    const result = { ...frame, bytes: payload.length, encoding: decoded.encoding, data: decoded.value };
    delete result.base64;
    return result;
  });
}

module.exports = {
  DEFAULT_LIMITS,
  HARD_LIMITS,
  DecodeLimitError,
  configuredLimits,
  decodeBase64,
  decodeBatch
};
