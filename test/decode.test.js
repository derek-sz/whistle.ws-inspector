'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { decodeFrame, decodeMessagePack, formatFrame } = require('../lib/decode');

test('decodes JSON and text', () => {
  assert.deepEqual(decodeFrame(Buffer.from('{"ok":true}')), { encoding: 'json', value: { ok: true } });
  assert.deepEqual(decodeFrame(Buffer.from('ping')), { encoding: 'text', value: 'ping' });
});

test('decodes MessagePack maps and arrays', () => {
  const packed = Buffer.from([0x82, 0xa7, 0x63, 0x68, 0x61, 0x6e, 0x6e, 0x65, 0x6c, 0xa5, 0x70, 0x75, 0x6c, 0x73, 0x65, 0xa4, 0x64, 0x61, 0x74, 0x61, 0x93, 1, 2, 3]);
  assert.deepEqual(decodeMessagePack(packed), { channel: 'pulse', data: [1, 2, 3] });
  assert.equal(decodeFrame(packed).encoding, 'msgpack');
});

test('decodes compressed payloads recursively', () => {
  const result = decodeFrame(zlib.gzipSync(zlib.gzipSync(Buffer.from('{"price":42}'))));
  assert.deepEqual(result, { encoding: 'gzip+gzip+json', value: { price: 42 } });
});

test('limits compressed nesting independently from MessagePack depth', () => {
  const nested = zlib.gzipSync(zlib.gzipSync(Buffer.from('value')));
  assert.throws(() => decodeFrame(nested, {
    maxInflateBytes: 1024,
    maxCompressionDepth: 1,
    maxDepth: 64,
    maxCollectionLength: 100,
    maxStringBytes: 1024
  }), /Compressed frame nesting/);
});

test('rejects decompressed frames and MessagePack collections above configured limits', () => {
  const limits = { maxInflateBytes: 4, maxDepth: 64, maxCollectionLength: 2, maxStringBytes: 16 };
  assert.throws(() => decodeFrame(zlib.gzipSync(Buffer.from('too large')), limits), /configured decode limit/);
  assert.throws(() => decodeMessagePack(Buffer.from([0x93, 1, 2, 3]), limits), /array exceeds configured decode limit/);
});

test('treats dangerous MessagePack map keys as ordinary own properties', () => {
  const packed = Buffer.from([0x81, 0xa9, 0x5f, 0x5f, 0x70, 0x72, 0x6f, 0x74, 0x6f, 0x5f, 0x5f, 0x81, 0xa1, 0x78, 1]);
  const decoded = decodeMessagePack(packed);
  assert.equal(Object.hasOwn(decoded, '__proto__'), true);
  assert.deepEqual(decoded.__proto__, { x: 1 });
});

test('falls back to lossless binary representations', () => {
  const result = decodeFrame(Buffer.from([0xff, 0x00, 0x81]));
  assert.equal(result.encoding, 'binary');
  assert.equal(result.value.$hex, 'ff0081');
});

test('formats searchable metadata around decoded data', () => {
  const result = JSON.parse(formatFrame(Buffer.from([0x81, 0xa2, 0x6f, 0x6b, 0xc3]), { direction: 'server → client' }));
  assert.equal(result.$wsInspector.encoding, 'msgpack');
  assert.equal(result.$wsInspector.direction, 'server → client');
  assert.deepEqual(result.data, { ok: true });
});
