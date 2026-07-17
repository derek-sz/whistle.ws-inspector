# User guide

[English](USAGE.md) | [简体中文](USAGE.zh-CN.md)

## 1. Install and start Whistle

```bash
npm install -g whistle
w2 start -p 8899
npm install -g whistle.ws-inspector
```

For a local source checkout, replace the last command with `w2 install .` from the repository root.
Restart Whistle after updating the plugin:

```bash
w2 restart -p 8899
```

## 2. Route browser traffic through Whistle

Configure the browser or operating system HTTP and HTTPS proxy to:

```text
Host: 127.0.0.1
Port: 8899
```

Open `http://127.0.0.1:8899/` and confirm that new requests appear while **Record** is active. If
the Network list remains empty, fix the proxy before testing the plugin.

For HTTPS/WSS traffic, use Whistle's **HTTPS** menu to download and trust its root certificate.
Follow the official Whistle documentation for the operating-system-specific trust procedure. Do
not install an unverified certificate obtained from another machine.

## 3. Enable the plugin

1. Open Whistle's **Plugins** view.
2. Enable `ws-inspector`.
3. Click **Option** beside the plugin.
4. Keep both the target page and the Option page open while capturing traffic.

The plugin deliberately ships an empty `rules.txt`; no Whistle rule is required.

## 4. Inspect a session

1. Operate a page that uses WebSocket.
2. Confirm the connection appears as `101` in Whistle.
3. In the Option page, use the session filter to narrow by a public host or URL.
4. Select the session and wait for its frames to appear.
5. Select a frame to view direction, time, byte length, encoding and decoded content.

Frame encodings include `json`, `msgpack`, `text`, compressed variants, and `binary`. Unknown binary
data includes both hex and Base64 so it can be reconstructed without loss.

## 5. UI controls

- **Session table:** click a column heading to sort; drag a heading separator to resize a column.
- **Session filter:** enter a case-insensitive regular expression matched against the full URL.
- **Frame filter:** enter a case-insensitive regular expression matched against decoded content.
- **Panel separators:** drag to resize sessions, frames and details; double-click to restore defaults.
- **Clear:** clears only data already loaded into the Option page. It does not delete Whistle data or
  close WebSocket connections. New traffic continues to appear.
- **Settings:** choose the theme and reduce batch, frame, decompression or nesting limits. Browser
  values are always clamped by server-side hard limits.

An invalid regular expression is shown as an error and does not interrupt polling.

## 6. A safe public-site demonstration

TradingView's public BTC/USDT chart is a suitable recognizable demonstration when its terms and
your local policies permit traffic inspection:

```text
https://www.tradingview.com/chart/?symbol=BINANCE%3ABTCUSDT
```

Recommended capture procedure:

1. Use a logged-out/incognito profile with no extensions or unrelated tabs.
2. Confirm Whistle records ordinary requests from that profile.
3. Open the public chart and wait for prices to update.
4. Filter the Option page by `tradingview`.
5. Select a `101` session and a non-sensitive market-data frame.
6. Before taking a screenshot, ensure only the public host, public path and public market payload are
   visible. Crop browser chrome and unrelated sessions.

Websites change their transports and endpoints. If the page produces no WebSocket connection, use
another public, logged-out real-time page; do not fabricate a capture or relabel synthetic data as
real traffic.

## 7. Standalone mode

Run `npm start`, copy the random token printed by the process, and use the versioned local API:

- `GET /api/v1/capabilities`
- `GET /api/v1/sessions?cursor=...`
- `GET /api/v1/sessions/:id/frames?cursor=...`
- `POST /api/v1/decode`
- `POST /api/v1/import`

The import endpoint requires `Authorization: Bearer <token>`. Imported sessions remain in memory
until the process exits. See [Examples](EXAMPLES.md).

## Troubleshooting

### No sessions appear

- Confirm Whistle is online and recording.
- Confirm normal page requests appear in Whistle's Network list.
- Confirm the browser proxy points to the same Whistle port.
- Confirm `ws-inspector` is enabled.
- Remove the session filter or correct an invalid regular expression.

### A connection appears but has no frames

- Confirm it is a real WebSocket upgrade (`101`), not SSE or long polling.
- Generate new activity after selecting the session.
- Check whether the site closes and replaces the connection.

### The native Frames panel is unreadable

This is expected for some binary formats. Select the same frame in the plugin Option page; readable
content is not injected back into Whistle's native panel.

### A frame shows `binary`

The payload is not recognized as JSON, MessagePack, supported compressed content or UTF-8 text. The
hex and Base64 output is intentional and lossless.

### Decoding is skipped

The frame or batch exceeded a configured resource limit. Increase Settings values within the
server-enforced maximum, or inspect a smaller capture.
