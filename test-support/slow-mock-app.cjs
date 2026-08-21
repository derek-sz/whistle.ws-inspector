'use strict';

module.exports = ({ defineMockApp }) => defineMockApp({
  jobs: [{
    id: 'slow-hook',
    scope: 'connection',
    intervalMs: 2,
    async onTick() { await new Promise((resolve) => setTimeout(resolve, 30)); }
  }]
});
