# User guide

[English](USAGE.md) | [简体中文](USAGE.zh-CN.md)

This guide takes you through your first WebSocket frame inspection. For advanced integrations, see
the [decoded-event API](API.md). To work on the project, see the [development guide](DEVELOPMENT.md).

## 1. Install and start

Node.js 18+ is required.

```bash
npm install -g whistle whistle.ws-inspector
w2 start -p 8899
```

Restart Whistle after updating the plugin:

```bash
w2 restart -p 8899
```

## 2. Configure the browser proxy

Set the browser or system HTTP and HTTPS proxy to:

```text
Host: 127.0.0.1
Port: 8899
```

Open `http://127.0.0.1:8899/`. Make sure **Record** is active and ordinary page requests appear in
Network. If the list is empty, fix the proxy before testing the plugin.

For HTTPS/WSS, download and trust the root certificate from Whistle's **HTTPS** menu. Follow the
official Whistle instructions for your operating system; do not reuse a certificate from another machine.

## 3. Inspect WebSocket frames

1. In Whistle, open **Plugins**, enable `ws-inspector`, and click **Option**.
2. Open or use a page that communicates over WebSocket.
3. Confirm that Network contains a connection with status `101`.
4. Select that session in the Option page and wait for frames to appear.
5. Select a frame to inspect its direction, time, byte length, encoding, and decoded content.

Possible encodings include:

- `json`: JSON data
- `msgpack`: MessagePack data
- `text`: UTF-8 text
- compressed variants: content detected after decompression
- `binary`: unknown data preserved as lossless hex and Base64

No Whistle rule is required. The built-in **Frames** panel may remain unreadable; use the plugin's
Option page for decoded content.

## 4. UI controls

- **Session table:** click a heading to sort; drag a heading separator to resize a column.
- **Session filter:** a case-insensitive regular expression matched against the complete URL.
- **Frame filter:** a case-insensitive regular expression matched against decoded content.
- **Panel separators:** drag to resize the three panels; double-click to restore defaults.
- **Clear:** clears only data loaded in the current Option page; it does not delete Whistle data or close connections.
- **Settings:** changes the theme and decoding resource limits.
- **Copy:** right-click a frame message or the detail panel to copy its complete content.

An invalid regular expression shows an error but does not stop frame polling.

## Standalone import mode

When Whistle is unavailable, or when inspecting saved or synthetic frames, run this from a source checkout:

```bash
npm start
```

The terminal prints a local URL and a random Bearer token. Open the URL and use the token with
`POST /api/v1/import`. Imports remain in memory only until the process exits. See [Examples](EXAMPLES.md)
for complete requests.

## Troubleshooting

### The plugin is missing from Plugins

- Check that the install command completed successfully.
- Run `w2 restart -p 8899`, then refresh Whistle.
- For a source install, run `w2 install .` from the repository root.

### No sessions appear

- Make sure Whistle is running and recording.
- Confirm that ordinary requests appear in Network.
- Confirm that the browser proxy also uses port `8899`.
- Enable the plugin and clear the session filter.

### A `101` connection has no frames

- Generate new activity in the target page.
- Confirm that it is WebSocket, not SSE or long polling.
- The site may have replaced the connection; select the new session.

### A frame shows `binary`

The content was not recognized as JSON, MessagePack, supported compressed data, or UTF-8 text. Hex
and Base64 are the expected lossless fallback.

### Decoding is skipped

The frame or batch exceeded a resource limit. Raise the value in Settings or inspect a smaller capture.

### An API endpoint is missing

Run `npm view whistle.ws-inspector version` and confirm that the installed version is `0.2.0` or newer.
Restart Whistle after upgrading the plugin.
