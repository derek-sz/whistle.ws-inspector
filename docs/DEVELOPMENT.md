# Development guide

[English](DEVELOPMENT.md) | [简体中文](DEVELOPMENT.zh-CN.md)

## Requirements

- Node.js 18+
- Whistle 2.x for local integration testing

## Install the source checkout

```bash
git clone https://github.com/derek-sz/whistle.ws-inspector.git
cd whistle.ws-inspector
npm install
```

## Verify changes

```bash
npm test
npm run check
npm pack --dry-run
```

Decoder changes require the tests and syntax checks. Changes to Whistle session/frame reading or the
Option UI also require testing with real Chrome and local Whistle on port `8899`: the connection must
remain `101`, the page must not reconnect continuously, the Option page must list a real session, and
at least one binary frame must display as structured content.

## Install into local Whistle

```bash
w2 install .
w2 restart -p 8899
```

Before a release, install the actual tarball rather than the working directory.

## Project structure

- `lib/decode.js`: JSON, MessagePack, text, and compressed-content decoding
- `lib/frame-service.js`: batch validation and decoding resource limits
- `lib/http-app.js`: shared routes for Whistle and standalone mode
- `lib/whistle-passive-source.js`: passive Whistle session and frame-copy reader
- `public/`: Option UI and browser-side source adapter
- `test/`: automated tests
- `docs/`: user, API, and architecture documentation

The plugin must remain business-agnostic and passive. Do not hard-code sites or application fields,
and do not make the plugin participate in WebSocket connection, forwarding, or frame modification.
Read [CONTRIBUTING.md](../CONTRIBUTING.md) and [Architecture](ARCHITECTURE.md) before contributing.
