'use strict';

const zlib = require('node:zlib');
const { decodeFrame } = require('./decode');

function encodeMessagePack(value) {
  const parts = [];
  const push = (buffer) => parts.push(Buffer.from(buffer));
  const encode = (item) => {
    if (item === null) return push([0xc0]);
    if (item === false) return push([0xc2]);
    if (item === true) return push([0xc3]);
    if (Number.isInteger(item) && item >= 0 && item <= 0x7f) return push([item]);
    if (Number.isInteger(item) && item >= -32 && item < 0) return push([0x100 + item]);
    if (Number.isInteger(item) && item >= 0 && item <= 0xff) return push([0xcc, item]);
    if (Number.isInteger(item) && item >= -128 && item < 0) return push([0xd0, item & 0xff]);
    if (typeof item === 'number') { const buffer = Buffer.allocUnsafe(9); buffer[0] = 0xcb; buffer.writeDoubleBE(item, 1); return push(buffer); }
    if (typeof item === 'string') {
      const bytes = Buffer.from(item);
      if (bytes.length <= 31) push([0xa0 | bytes.length]);
      else if (bytes.length <= 0xff) push([0xd9, bytes.length]);
      else { const head = Buffer.allocUnsafe(3); head[0] = 0xda; head.writeUInt16BE(bytes.length, 1); push(head); }
      return push(bytes);
    }
    if (Buffer.isBuffer(item)) {
      if (item.length <= 0xff) push([0xc4, item.length]);
      else { const head = Buffer.allocUnsafe(3); head[0] = 0xc5; head.writeUInt16BE(item.length, 1); push(head); }
      return push(item);
    }
    if (Array.isArray(item)) {
      if (item.length <= 15) push([0x90 | item.length]);
      else { const head = Buffer.allocUnsafe(3); head[0] = 0xdc; head.writeUInt16BE(item.length, 1); push(head); }
      item.forEach(encode); return;
    }
    if (item && typeof item === 'object') {
      const entries = Object.entries(item);
      if (entries.length <= 15) push([0x80 | entries.length]);
      else { const head = Buffer.allocUnsafe(3); head[0] = 0xde; head.writeUInt16BE(entries.length, 1); push(head); }
      entries.forEach(([key, value]) => { encode(key); encode(value); }); return;
    }
    throw new TypeError(`Unsupported MessagePack value: ${typeof item}`);
  };
  encode(value);
  return Buffer.concat(parts);
}

function encodeWithCodec(data, codec = { encode: [{ type: 'json' }] }, maxBytes = 1024 * 1024) {
  let value = data;
  const steps = codec.encode || [{ type: codec.type || 'json' }];
  for (const step of steps) {
    switch (step.type) {
      case 'json': value = Buffer.from(JSON.stringify(value)); break;
      case 'utf8': value = Buffer.from(String(value)); break;
      case 'base64': value = Buffer.from(String(value), 'base64'); break;
      case 'hex': value = Buffer.from(String(value), 'hex'); break;
      case 'msgpack': value = encodeMessagePack(value); break;
      case 'gzip': value = zlib.gzipSync(Buffer.from(value), { level: step.level }); break;
      case 'deflate': value = zlib.deflateSync(Buffer.from(value), { level: step.level }); break;
      case 'brotli': value = zlib.brotliCompressSync(Buffer.from(value)); break;
      default: throw new TypeError(`Unknown codec step: ${step.type}`);
    }
    if (Buffer.byteLength(value) > maxBytes) throw new RangeError('Encoded mock frame exceeds the configured limit.');
  }
  return { buffer: Buffer.from(value), binary: codec.frame === 'binary' || !['json', 'utf8'].includes(steps.at(-1)?.type) };
}

function decodeForMock(buffer) {
  const result = decodeFrame(buffer);
  return { encoding: result.encoding, data: result.value };
}

module.exports = { decodeForMock, encodeMessagePack, encodeWithCodec };
