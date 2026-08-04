# Decoded-event API

[English](API.md) | [简体中文](API.zh-CN.md)

This local API lets another process consume WebSocket events already decoded by the plugin. It is
available from `0.2.0` and does not expose request headers, cookies, authorization headers, or raw
frame Base64.

## 1. Get a token

```bash
curl http://127.0.0.1:8899/plugin.ws-inspector/api/v1/access
```

A random token is generated for each Whistle runtime. For automation, set `WS_INSPECTOR_API_TOKEN`
before starting Whistle to use a stable token. Do not expose the Whistle UI or token to an untrusted network.

## 2. Create a feed

A feed selects which events to collect. Filters support a session URL regular expression, frame
directions, and decoded encodings.

```bash
curl -X POST http://127.0.0.1:8899/plugin.ws-inspector/api/v1/feeds \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  --data '{
    "sessionUrlPattern": "^wss://stream\\.example\\.test/",
    "directions": ["server-to-client"],
    "encodings": ["msgpack"]
  }'
```

Save the feed ID and cursor from the response. Filters are transport-level only; the plugin does not
interpret application message types or business fields.

## 3. Read events

```bash
curl "http://127.0.0.1:8899/plugin.ws-inspector/api/v1/feeds/<feed-id>/events?cursor=<cursor>&limit=200&waitMs=25000" \
  -H "Authorization: Bearer <token>"
```

Process each event's `data` and save `nextCursor` for the next request. `waitMs` enables long polling:
the server waits for the requested period when no event is available.

Whistle has bounded frame retention, so `continuity` is `best-effort`. When a cursor falls behind the
retention window, the API returns `410 CURSOR_EXPIRED` and `earliestCursor`; continue from that cursor.

## Endpoint reference

- `POST /api/v1/feeds`: create a feed
- `GET /api/v1/feeds`: list feeds
- `GET /api/v1/feeds/:id`: read a feed
- `DELETE /api/v1/feeds/:id`: delete a feed
- `GET /api/v1/feeds/:id/events`: read events
- `GET /api/v1/health`: inspect collector health
- `GET /api/v1/stats`: inspect retained-event statistics

See [Architecture](ARCHITECTURE.md) for the event shape, retention model, and capability boundaries.
