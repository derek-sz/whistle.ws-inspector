'use strict';

const { getMockRuntime } = require('./mock-context');

function createPipe(direction) {
  return function startPipe(server) {
    server.on('connect', (req, socket, head) => {
      if (head?.length) socket.unshift(head);
      getMockRuntime().attach(direction, req, socket);
    });
  };
}

const wsReqRead = createPipe('client-to-server');
const wsResRead = createPipe('server-to-client');

module.exports = { wsReqRead, wsResRead };
