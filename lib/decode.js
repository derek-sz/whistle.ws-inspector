'use strict';

const zlib = require('node:zlib');

const DEFAULT_DECODE_LIMITS = Object.freeze({
  maxInflateBytes: 16 * 1024 * 1024,
  maxCompressionDepth: 8,
  maxDepth: 64,
  maxCollectionLength: 100000,
  maxStringBytes: 16 * 1024 * 1024
});

function decodeMessagePack(input, limits = DEFAULT_DECODE_LIMITS) {
  const bytes = Buffer.from(input);
  let offset = 0;
  const read = (count) => {
    if (offset + count > bytes.length) throw new Error('truncated MessagePack frame');
    const result = bytes.subarray(offset, offset + count);
    offset += count;
    return result;
  };
  const u8 = () => read(1)[0];
  const u16 = () => read(2).readUInt16BE(0);
  const u32 = () => read(4).readUInt32BE(0);
  const i8 = () => read(1).readInt8(0);
  const boundedLength = (length, maximum, type) => {
    if (length > maximum) throw new RangeError(`${type} exceeds configured decode limit`);
    return length;
  };
  const str = (length) => read(boundedLength(length, limits.maxStringBytes, 'MessagePack string')).toString('utf8');
  const binary = (length) => ({ $binary: read(boundedLength(length, limits.maxStringBytes, 'MessagePack binary')).toString('base64') });
  const array = (length, depth) => {
    boundedLength(length, limits.maxCollectionLength, 'MessagePack array');
    return Array.from({ length }, () => value(depth + 1));
  };
  const map = (length, depth) => {
    boundedLength(length, limits.maxCollectionLength, 'MessagePack map');
    const result = {};
    for (let index = 0; index < length; index += 1) {
      const key = value(depth + 1);
      Object.defineProperty(result, typeof key === 'string' ? key : String(key), {
        value: value(depth + 1), enumerable: true, configurable: true, writable: true
      });
    }
    return result;
  };
  const ext = (length) => ({ $extension: i8(), $data: read(boundedLength(length, limits.maxStringBytes, 'MessagePack extension')).toString('base64') });
  function value(depth = 0) {
    if (depth > limits.maxDepth) throw new RangeError('MessagePack nesting exceeds configured decode limit');
    const type = u8();
    if (type <= 0x7f) return type;
    if (type >= 0xe0) return type - 0x100;
    if (type >= 0xa0 && type <= 0xbf) return str(type & 0x1f);
    if (type >= 0x90 && type <= 0x9f) return array(type & 0x0f, depth);
    if (type >= 0x80 && type <= 0x8f) return map(type & 0x0f, depth);
    switch (type) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xca: return read(4).readFloatBE(0);
      case 0xcb: return read(8).readDoubleBE(0);
      case 0xcc: return u8();
      case 0xcd: return u16();
      case 0xce: return u32();
      case 0xcf: return `${read(8).readBigUInt64BE(0)}n`;
      case 0xd0: return read(1).readInt8(0);
      case 0xd1: return read(2).readInt16BE(0);
      case 0xd2: return read(4).readInt32BE(0);
      case 0xd3: return `${read(8).readBigInt64BE(0)}n`;
      case 0xc4: return binary(u8());
      case 0xc5: return binary(u16());
      case 0xc6: return binary(u32());
      case 0xd9: return str(u8());
      case 0xda: return str(u16());
      case 0xdb: return str(u32());
      case 0xdc: return array(u16(), depth);
      case 0xdd: return array(u32(), depth);
      case 0xde: return map(u16(), depth);
      case 0xdf: return map(u32(), depth);
      case 0xd4: return ext(1);
      case 0xd5: return ext(2);
      case 0xd6: return ext(4);
      case 0xd7: return ext(8);
      case 0xd8: return ext(16);
      case 0xc7: return ext(u8());
      case 0xc8: return ext(u16());
      case 0xc9: return ext(u32());
      default: throw new Error(`unsupported MessagePack type 0x${type.toString(16)}`);
    }
  }
  const result = value();
  if (offset !== bytes.length) throw new Error('trailing bytes after MessagePack value');
  return result;
}

function isUtf8(buffer) {
  return Buffer.from(buffer.toString('utf8'), 'utf8').equals(buffer) && !buffer.includes(0);
}

function tryJson(buffer) {
  if (!isUtf8(buffer)) return null;
  const text = buffer.toString('utf8').trim();
  if (!text) return { encoding: 'text', value: '' };
  try {
    return { encoding: 'json', value: JSON.parse(text) };
  } catch {
    return { encoding: 'text', value: text };
  }
}

function tryInflate(buffer, limits) {
  const options = { maxOutputLength: limits.maxInflateBytes };
  const attempts = [
    ['gzip', zlib.gunzipSync],
    ['deflate', zlib.inflateSync],
    ['brotli', zlib.brotliDecompressSync]
  ];
  for (const [encoding, inflate] of attempts) {
    try {
      const value = inflate(buffer, options);
      if (value.length) return { encoding, value };
    } catch (error) {
      if (error instanceof RangeError || error.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new RangeError('Decompressed frame exceeds configured decode limit');
      }
    }
  }
  return null;
}

function decodeFrame(input, limits = DEFAULT_DECODE_LIMITS, depth = 0) {
  const buffer = Buffer.from(input);
  const inflated = tryInflate(buffer, limits);
  if (inflated) {
    if (depth >= limits.maxCompressionDepth) {
      throw new RangeError('Compressed frame nesting exceeds configured decode limit');
    }
    const nested = decodeFrame(inflated.value, limits, depth + 1);
    return { encoding: `${inflated.encoding}+${nested.encoding}`, value: nested.value };
  }
  const text = tryJson(buffer);
  if (text && text.encoding === 'json') return text;
  try {
    return { encoding: 'msgpack', value: decodeMessagePack(buffer, limits) };
  } catch (error) {
    if (error instanceof RangeError) throw error;
  }
  if (text) return text;
  return { encoding: 'binary', value: { $hex: buffer.toString('hex'), $base64: buffer.toString('base64') } };
}

function formatFrame(input, meta = {}) {
  const buffer = Buffer.from(input);
  const decoded = decodeFrame(buffer);
  return JSON.stringify({
    $wsInspector: {
      encoding: decoded.encoding,
      bytes: buffer.length,
      direction: meta.direction || 'unknown',
      timestamp: meta.timestamp ? new Date(meta.timestamp).toISOString() : new Date().toISOString()
    },
    data: decoded.value
  }, null, 2);
}

module.exports = { DEFAULT_DECODE_LIMITS, decodeFrame, decodeMessagePack, formatFrame };
