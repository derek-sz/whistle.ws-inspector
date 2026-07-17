# Examples

[English](EXAMPLES.md) | [简体中文](EXAMPLES.zh-CN.md)

These examples use synthetic, non-sensitive data. Start standalone mode with `npm start`, then set
the values printed by the process:

```bash
export WS_INSPECTOR_URL=http://127.0.0.1:8898
export WS_INSPECTOR_TOKEN='<printed-token>'
```

## JSON frame

`eyJzeW1ib2wiOiJCVEMiLCJwcmljZSI6NjAwMDB9` is Base64 for
`{"symbol":"BTC","price":60000}`.

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://stream.example.test/market"},"frames":[{"base64":"eyJzeW1ib2wiOiJCVEMiLCJwcmljZSI6NjAwMDB9","direction":"server"}]}'
```

Expected encoding: `json`.

## UTF-8 text frame

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://chat.example.test/socket"},"frames":[{"base64":"aGVsbG8gd2Vic29ja2V0","direction":"client"}]}'
```

Expected encoding: `text`; decoded value: `hello websocket`.

## Unknown binary frame

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://binary.example.test/socket"},"frames":[{"base64":"AP+AQUI=","direction":"server"}]}'
```

Expected encoding: `binary`, with lossless hex and Base64 fields.

## Decode a batch without importing a session

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/decode" \
  -H "Content-Type: application/json" \
  --data '{"frames":[{"base64":"eyJvayI6dHJ1ZX0="}]}'
```

This endpoint decodes copies only. It does not create a session or persist the input.

## Notes for scripts

- Treat the session and frame cursor values as opaque strings.
- Send strict Base64; malformed input is rejected.
- Keep batches within the advertised limits from `GET /api/v1/capabilities`.
- Do not place the bearer token in URLs, logs, screenshots or committed files.
