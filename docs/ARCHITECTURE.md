# Architecture and extension boundaries

[English](ARCHITECTURE.md) | [简体中文](ARCHITECTURE.zh-CN.md)

## Dependency direction

The inspector is organized so that decoding and application services do not depend on Whistle:

```text
Option / standalone UI
        |
        v
HTTP app + capability discovery
        |
        +-- frame-service --> decode
        +-- SessionStore (standalone imports)

Browser data-source adapter
        +-- Whistle CGI (passive, read-only)
        +-- standalone versioned API
```

- `lib/decode.js` is the pure binary decoding core.
- `lib/frame-service.js` validates limits and converts batches into decoded frames.
- `lib/http-app.js` owns explicit HTTP routing and capability discovery.
- `lib/ui-server.js` is only the Whistle lifecycle adapter.
- `lib/session-store.js` is an in-memory source for standalone imports and future adapters.
- `public/source.js` hides Whistle and standalone cursor/API differences from the UI.

## Capability model

`GET /api/v1/capabilities` is the authority for UI features. Passive Whistle sessions always have
inspection capability only. Standalone import does not imply permission to connect, send, mock or
replay.

Active capabilities are intentionally disabled in this release:

```json
{
  "inspect": true,
  "connect": false,
  "send": false,
  "mock": false,
  "replay": false
}
```

Future implementations must register active routes only when explicitly enabled. They must default
to loopback, use a short-lived capability token, validate destinations against an allowlist, enforce
connection/frame/rate/backpressure limits, and never operate on Whistle's captured passive sessions.

## Stable extension contracts

A new frame source should provide cursor-based `listSessions(cursor)` and
`listFrames(sessionId, cursor, signal)` operations and return the common session/frame fields already
consumed by the UI. Source-specific cursors remain opaque outside the adapter.

Active client connections and mock servers should be separate adapters. A connection manager owns
`connect`, `send`, and `close`; a mock server owns `start`, `publish`, and `stop`. Replay may call the
connection manager but must not share its UI lifecycle state.

## Versioned local API

- `GET /api/v1/capabilities`
- `GET /api/v1/sessions?cursor=...` (standalone)
- `GET /api/v1/sessions/:id/frames?cursor=...` (standalone)
- `POST /api/v1/decode`
- `POST /api/v1/import` (standalone, bearer token required)

`POST /api/decode` remains as a compatibility alias for the Whistle Option page.
