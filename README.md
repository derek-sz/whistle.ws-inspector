# whistle.ws-inspector

[English](README.md) | [简体中文](README.zh-CN.md)

A business-agnostic, passive WebSocket frame inspector for
[Whistle](https://wproxy.org/whistle/). It reads frames already captured by Whistle and presents
JSON, MessagePack, UTF-8 text, compressed payloads, or a lossless binary summary in the plugin's
Option page.

The plugin is inspect-only: it does not create upstream WebSocket connections, forward frames,
rewrite payloads, or install an interception rule.

## Highlights

- Automatic JSON, MessagePack and UTF-8 text detection
- Recursive gzip, deflate and Brotli decoding
- Lossless hex and Base64 fallback for unknown binary formats
- Direction, byte length, encoding and timestamp metadata
- Regular-expression filters for sessions and decoded frame content
- Adjustable three-column layout, sortable session table, light/dark theme and decode limits
- Passive operation with no host names, endpoints or business fields hard-coded
- Optional standalone, local-only import mode for inspecting saved or synthetic frames
- Authenticated cursor API for local services to consume decoded events

## Requirements

- Node.js 18 or newer
- Whistle 2.x for passive browser traffic inspection

## Quick start with Whistle

Install Whistle and this plugin:

```bash
npm install -g whistle
w2 start -p 8899
npm install -g whistle.ws-inspector
```

Configure the browser or operating system HTTP/HTTPS proxy as `127.0.0.1:8899`, install and trust
Whistle's root certificate when HTTPS inspection is required, then:

1. Open `http://local.whistlejs.com/` or `http://127.0.0.1:8899/`.
2. Open **Plugins**, enable `ws-inspector`, and select **Option**.
3. Visit or operate a page that uses WebSocket while Whistle is recording.
4. Select a `101` session, then select a frame to see the decoded result.

Whistle's built-in **Frames** panel may still show a raw binary summary. That is expected; readable
content is displayed in this plugin's **Option** page.

For certificate setup, proxy troubleshooting, UI controls and safe screenshot guidance, see the
[English user guide](docs/USAGE.md).

## Install from source

```bash
git clone <repository-url>
cd whistle.ws-inspector
npm install
npm test
w2 install .
w2 restart -p 8899
```

## Standalone inspection

Standalone mode is useful when Whistle is unavailable or when frames were exported by another
tool. It binds to loopback, stores imports only in memory, and does not connect to remote WebSocket
servers.

```bash
npm start
```

Copy the random URL and bearer token printed by the process, then import a synthetic frame:

```bash
curl -X POST http://127.0.0.1:8898/api/v1/import \
  -H "Authorization: Bearer <printed-token>" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://stream.example.test/market"},"frames":[{"base64":"eyJzeW1ib2wiOiJCVEMiLCJwcmljZSI6NjAwMDB9"}]}'
```

Open the printed local URL and select the imported session and frame. More examples, including
binary fallback and compressed payloads, are in [Examples](docs/EXAMPLES.md).

## Privacy and safety

The Option page intentionally displays complete WebSocket URLs and frame contents. Data stays in
the local Whistle/plugin process and is not uploaded or persisted by this plugin, but captured data
may contain secrets or personal information.

- Use only traffic you are authorized to inspect.
- Review and redact screenshots, logs and issue attachments.
- Never publish cookies, authorization headers, tokens, private hostnames or production payloads.
- Prefer synthetic frames for bug reports and examples.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and the complete data boundary.

## How it works

1. Whistle captures WebSocket connections and frames with its native parser.
2. The Option page reads session and frame copies through Whistle's local APIs.
3. Raw frame copies are sent to the plugin's local decode endpoint.
4. The UI displays structured content or a lossless binary fallback.

Local services can create authenticated feeds and consume the same decoded event model through a
cursor-based long-poll API. See the [user guide](docs/USAGE.md#6-read-decoded-events-from-another-local-service).

The core does not depend on Whistle. The architecture reserves separate adapters for a future
standalone proxy, active connections, mock servers and replay, while all active capabilities remain
disabled in the current release.

See [Architecture](docs/ARCHITECTURE.md) for component boundaries and extension contracts.

## Development

```bash
npm test
npm run check
npm pack --dry-run
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting a change.

## License

[MIT](LICENSE)
