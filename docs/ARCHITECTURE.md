# Architecture and extension boundaries

[English](ARCHITECTURE.md) | [简体中文](ARCHITECTURE.zh-CN.md)

## Goals

The project provides one decoding and processed-event core for multiple runtime adapters. The
current Whistle runtime is passive: it reads copies of sessions and frames already captured by
Whistle. Future standalone proxy, connection, mock and replay capabilities can be added without
changing the event API or coupling active traffic control to passive sessions.

## Dependency direction

```text
WhistlePassiveSource (current) ─┐
ImportSource                    ├─> RawFrameEnvelope
StandaloneProxySource (future) ─┘          |
                                           v
                                    DecodePipeline
                                           |
                                           v
                                  ProcessedEventStore
                                           |
                         +-----------------+-----------------+
                         v                 v                 v
                    Feed/Cursor API    Option UI      MCP stdio adapter
```

Active capabilities use separate components and remain disabled unless explicitly configured:

```text
Mock Control API
        +-- ActiveConnectionAdapter (Whistle wsReqRead/wsResRead pipes)
        +-- Scenario compiler and deterministic VM
        +-- Codec registry and scheduler
        +-- Connection/run store and metrics
```

Standalone protocol ownership uses a separate opt-in platform:

```text
MockPlatform -> Project -> WebSocketServerDriver
                     +-> SimpleApp (echo/reply/fixed rate)
                     +-> trusted local CodeApp
                     +-> State + BoundedScheduler + Metrics
```

The platform core contains no endpoint message names or business fields. Protocol modules and fixtures
live in the consuming repository and receive a controlled context instead of a socket.

`lib/decode.js` and `lib/frame-service.js` are source-independent. A source produces frame copies;
the decode pipeline creates processed events; the store applies bounded retention; feeds expose
filtered, cursor-based views to local consumers.

## Common contracts

A frame source implements cursor-based session and frame reads:

```ts
interface FrameSource {
  listSessions(cursor?: string, signal?: AbortSignal): Promise<SessionPage>;
  listFrames(sessionId: string, cursor?: string, signal?: AbortSignal): Promise<FramePage>;
}
```

Source cursors remain opaque inside the adapter. Consumers receive store cursors instead.

The stable processed event shape is:

```ts
interface ProcessedFrameEvent {
  id: string;
  source: string;
  session: { id: string; url: string };
  frameId: string;
  capturedAt: string;
  direction: "client-to-server" | "server-to-client";
  encoding: string;
  bytes: number;
  data: unknown;
  decodeError?: { code: string; message: string };
}
```

The API omits raw Base64 payloads. Unknown binary data remains lossless inside `data` as hex and
Base64 produced by the decoder.

## Passive collection

The Whistle adapter discovers WebSocket sessions through local read-only CGI calls. It starts a
frame cursor only for sessions matched by at least one active feed. Full frame batches are drained
immediately; empty reads back off. Frames are decoded independently, so one invalid payload cannot
block the cursor. `(sessionId, frameId)` identifies a source frame.

Whistle uses bounded in-memory frame retention. Passive collection is therefore best effort, not a
packet-capture guarantee. API responses report `continuity: "best-effort"`, and an expired processed
store cursor returns `410 CURSOR_EXPIRED` instead of silently skipping retained history.

## Processed event API

The local API uses bearer authentication and client-managed cursors:

- `POST /api/v1/feeds`
- `GET /api/v1/feeds`
- `GET /api/v1/feeds/:id`
- `DELETE /api/v1/feeds/:id`
- `GET /api/v1/feeds/:id/events?cursor=...&limit=...&waitMs=...`
- `GET /api/v1/health`
- `GET /api/v1/stats`

Long polling is the primary delivery mechanism. It supports restart recovery, bounded replay and
slow consumers without coupling collection to a persistent output connection. A future SSE
endpoint should wrap the same cursor semantics rather than become a separate data source.

The MCP stdio adapter is a local client of these same HTTP contracts. It adds LLM-oriented schemas,
tool annotations, token refresh, request timeouts and a smaller response-byte budget; it does not read
Whistle internals or participate in WebSocket forwarding.

## Retention and backpressure

The processed store is bounded by event count and serialized byte size. Consumers must persist
`nextCursor`. If a consumer falls behind retention, it receives the earliest available cursor.
Collection never waits for API consumers.

Future standalone proxy forwarding must also remain independent from inspection:

```text
incoming frame
  +-- forward unchanged on the network path
  +-- enqueue a copy for decoding
```

If the inspection queue is full, the copy may be dropped with an observable gap; forwarding must
not be delayed or modified.

## Capability model

`GET /api/v1/capabilities` is authoritative. Current Whistle mode enables inspection and processed
events only:

```json
{
  "inspect": true,
  "processedEvents": true,
  "connect": false,
  "send": false,
  "mock": false,
  "replay": false
}
```

Disabled active hooks do not mutate traffic. Active mode must be explicitly selected, bind
to loopback by default, authenticate control requests, validate destinations against an allowlist,
and enforce connection, frame, rate and backpressure limits. Captured passive sessions never gain
send capability. Version 0.3 enables mock routes only when `WS_INSPECTOR_ENABLE_MOCK=1`; target
connections must also match the runtime allowlist and an explicit Whistle `pipe://ws-inspector` rule
from their handshake.

## Runtime boundaries

- Whistle runtime: passive source plus the shared decode, store and API core.
- Standalone inspect runtime: imported frames plus the same core.
- Future standalone proxy runtime: proxy source plus the same core.
- Opt-in mock runtime: separate Whistle pipe adapters behind explicit capabilities and target allowlists.
- Opt-in Mock Platform: standalone loopback endpoints controlled by local project manifests and code apps.

No host name, endpoint, message type or business field belongs in the core.
