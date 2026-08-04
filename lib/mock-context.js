'use strict';

const { MockRuntime } = require('./mock-runtime');

let runtime = new MockRuntime();
function getMockRuntime() { return runtime; }
function setMockRuntime(next) { runtime = next; return runtime; }

module.exports = { getMockRuntime, setMockRuntime };
