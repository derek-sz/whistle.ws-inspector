# whistle.ws-inspector

[English](README.md) | [简体中文](README.zh-CN.md)

A passive WebSocket frame inspector for [Whistle](https://wproxy.org/whistle/). It reads frames
already captured by Whistle and displays readable JSON, MessagePack, UTF-8 text, compressed data,
or a lossless binary summary in the plugin's Option page.

The default runtime does not create WebSocket connections, forward or modify frames, or require an
interception rule. Version 0.3 also provides an explicitly enabled, allowlisted Active Mock runtime;
installing or upgrading never enables it automatically. Version 0.4 adds the local MCP adapter.
Version 0.5 adds an independent local Mock Platform for simple fixed-rate projects and trusted code apps.

## Features

- Detects JSON, MessagePack, and UTF-8 text automatically
- Decodes gzip, deflate, and Brotli content
- Shows unknown binary data as lossless hex and Base64
- Displays frame direction, time, byte length, and encoding
- Filters sessions and decoded content; supports resizing, sorting, and light/dark themes
- Includes a standalone import mode and an authenticated local decoded-event API
- Optionally runs declarative, deterministic two-way mock scenarios and load profiles
- Includes a rule specification designed for configuration files and LLM-assisted authoring
- Provides a local MCP stdio server for LLM-safe event reading, scenario authoring, validation and explicit Mock control
- Runs business-agnostic WebSocket Mock projects using either small JSON configurations or local code apps

## Quick start

Requires Node.js 18+ and Whistle 2.x.

```bash
npm install -g whistle whistle.ws-inspector
w2 start -p 8899
```

Then:

1. Set the browser or system HTTP/HTTPS proxy to `127.0.0.1:8899`.
2. Open `http://127.0.0.1:8899/`; make sure **Record** is active and Network shows requests.
3. Open **Plugins**, enable `ws-inspector`, and click **Option**.
4. Use a page that opens a WebSocket connection.
5. In the Option page, select a `101` session and then a frame.

The plugin is working when the detail panel shows `json`, `msgpack`, `text`, or `binary`. Whistle's
built-in **Frames** panel may still show an unreadable binary summary; decoded content is shown in
the plugin's Option page.

See the [user guide](docs/USAGE.md) for proxy setup, HTTPS certificates, UI controls, and troubleshooting.

## Install from source

```bash
git clone https://github.com/OWNER/whistle.ws-inspector.git
cd whistle.ws-inspector
npm install
npm test
w2 install .
w2 restart -p 8899
```

## More ways to use it

- [Standalone import mode](docs/USAGE.md#standalone-import-mode): inspect saved or synthetic frames without Whistle
- [Decoded-event API](docs/API.md): consume decoded results from another local service with feeds and cursors
- [Development guide](docs/DEVELOPMENT.md): project structure, tests, local installation, and contributions
- [Architecture](docs/ARCHITECTURE.md): passive data flow and extension boundaries
- [Mock rule specification](docs/MOCK_RULES.md): opt-in two-way injection, state, codecs, scheduling and API
- [LLM mock authoring](docs/LLM_MOCK_AUTHORING.md): generate validated rules from requirements and redacted samples
- [MCP integration](docs/MCP.md): connect an LLM client for passive reads and opt-in Mock authoring/control
- [Mock Platform](docs/MOCK_PLATFORM.md): own local WebSocket endpoints with simple rate configuration or custom code

## Privacy and safety

The Option page displays complete WebSocket URLs and frame contents. Data is processed locally and
is not uploaded or persisted by this plugin, but captures may still contain credentials or personal data.

- Inspect only traffic you are authorized to access.
- Redact screenshots, logs, and issue attachments before sharing them.
- Never publish cookies, authorization headers, tokens, private hostnames, or full production payloads.
- Prefer synthetic frames in bug reports and examples.

See [SECURITY.md](SECURITY.md) for the complete security boundary and vulnerability reporting process.

## License

[MIT](LICENSE)
