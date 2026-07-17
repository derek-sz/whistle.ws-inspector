'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  configuredLimits,
  decodeBase64,
  decodeBatch,
  HARD_LIMITS
} = require('../lib/frame-service');

test('clamps browser decode settings to server hard limits', () => {
  const limits = configuredLimits({
    maxFrames: 9999,
    maxFrameBytes: Infinity,
    maxTotalBytes: HARD_LIMITS.maxTotalBytes + 1,
    maxInflateBytes: HARD_LIMITS.maxInflateBytes + 1
  });
  assert.equal(limits.maxFrames, HARD_LIMITS.maxFrames);
  assert.equal(limits.maxTotalBytes, HARD_LIMITS.maxTotalBytes);
  assert.equal(limits.maxInflateBytes, HARD_LIMITS.maxInflateBytes);
});

test('rejects a whole batch above its configured limit', () => {
  assert.throws(
    () => decodeBatch([{ base64: 'eA==' }, { base64: 'eQ==' }], { maxFrames: 1 }),
    /2 frames/
  );
});

test('strictly validates frame base64', () => {
  assert.deepEqual(decodeBase64('eA=='), Buffer.from('x'));
  assert.throws(() => decodeBase64('%$#'), /invalid/);
  assert.throws(() => decodeBase64(42), /must be a string/);
});
