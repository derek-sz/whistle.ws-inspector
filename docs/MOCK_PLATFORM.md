# Local WebSocket Mock Platform

The Mock Platform is an opt-in local runtime for owning WebSocket test endpoints. It is separate
from the passive Whistle inspector and does not enable traffic interception or modify `rules.txt`.

## Two ways to add behavior

Use `logic.type: "simple"` for static replies, echo and fixed-rate messages. Timing is project
configuration; the platform scheduler only provides bounded catch-up, pause/resume and observable
lag.

Use `logic.type: "module"` for stateful protocols. A local trusted CommonJS module exports either a
Mock App definition or a factory receiving `defineMockApp`, loaded fixtures and manifest options.
Mock Apps receive a controlled context instead of a socket:

- connection, session and project state
- `send`, `broadcast`, `subscribe`, `unsubscribe` and `close`
- JSON parsing, fixture access and custom metrics
- project- or connection-scoped scheduled jobs

Only explicitly configured local modules are loaded. They are trusted development code, not a
security sandbox. Network binding remains loopback-only unless a manifest explicitly opts into a
remote host.

## Start the neutral example

```bash
npm run mock-server -- examples/simple-mock-platform.json
```

The command prints the authenticated control URL and each project endpoint. Open the control URL to
start, pause, resume, stop or reload projects and inspect connections and metrics.

## Manifest

```json
{
  "control": { "host": "127.0.0.1", "port": 8897 },
  "projects": [{
    "id": "example-stream",
    "driver": {
      "type": "websocket-server",
      "host": "127.0.0.1",
      "port": 8896,
      "paths": ["/stream"]
    },
    "logic": {
      "type": "simple",
      "message": { "mode": "echo" },
      "jobs": [{
        "id": "updates",
        "scope": "connection",
        "intervalMs": 1000,
        "payload": { "type": "update" }
      }]
    }
  }]
}
```

All connection counts, frame sizes, buffered bytes, pending App hooks and retained session durations
have validated hard limits. A delayed scheduler executes at most `maxCatchUpTicks` and records
skipped ticks rather than replaying an unbounded backlog. Slow per-connection hooks are serialized;
once `maxPendingHooks` is reached, new hook events are dropped and reported through `backpressure`
and `eventsDropped` instead of growing memory without a bound.

The browser control token is exposed automatically only when the control server is loopback-bound
and accessed with a loopback Host header. Remote control explicitly disables that shortcut; provide
the configured bearer token to API clients instead.

## Custom App

```js
module.exports = ({ defineMockApp, fixtures, options }) => defineMockApp({
  sessionKey({ request }) {
    return request.query.session;
  },
  onMessage(ctx) {
    const message = ctx.parseJson();
    if (message.type === 'subscribe') ctx.subscribe(message.topic);
    ctx.send({ type: 'ack' });
  },
  jobs: [{
    id: 'updates',
    scope: 'connection',
    intervalMs: 1000,
    onTick(ctx) {
      if (ctx.connection.subscriptions.includes('updates')) ctx.send(fixtures.update);
    }
  }]
});
```

Protocol-specific modules and fixtures belong in the consuming application repository. The public
ws-inspector package contains no site names, endpoint message types or business field mappings.
