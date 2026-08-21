'use strict';

module.exports = ({ defineMockApp, fixtures, options }) => defineMockApp({
  id: 'custom-example',
  sessionKey({ request }) { return request.query.session || null; },
  onConnect(ctx, event) { ctx.sessionState.connects = (ctx.sessionState.connects || 0) + 1; ctx.send({ type: 'ready', resumed: event.resumed, connects: ctx.sessionState.connects, fixture: fixtures.sample.name }); },
  onMessage(ctx) { const message = ctx.parseJson(); if (message.type === 'subscribe') ctx.subscribe(message.topic); ctx.send({ type: 'ack', requestType: message.type, option: options.label }); },
  jobs: [{ id: 'pulse', scope: 'connection', intervalMs: 20, maxCatchUpTicks: 1, onTick(ctx) { if (ctx.connection.subscriptions.includes('updates')) ctx.send({ type: 'update', sequence: ctx.event.sequence }); } }]
});
