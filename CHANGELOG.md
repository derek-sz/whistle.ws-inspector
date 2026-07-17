# Changelog

This project follows semantic versioning. Versions used during private development were internal
milestones and were never public releases.

## 0.1.0 - 2026-07-17

First public release.

### Inspection and decoding

- Passively read WebSocket sessions and frames already captured by Whistle.
- Detect JSON, MessagePack and UTF-8 text automatically.
- Decode nested gzip, deflate and Brotli payloads with independent resource limits.
- Preserve unknown binary payloads as lossless hex and Base64 representations.
- Display direction, timestamp, byte length, encoding and structured decoded content.

### User interface

- Add sortable and resizable session columns plus independently resizable session, frame and detail
  panels.
- Add case-insensitive regular-expression filters for full session URLs and decoded frame content.
- Add light/dark theme and configurable decode limits in Settings.
- Add a UI-only Clear action that does not delete Whistle data or affect connections.
- Avoid unnecessary list redraws, duplicate polling chains and stale cursor updates.

### Architecture and safety

- Keep the default Whistle integration passive and ship no interception or forwarding rule.
- Separate decoding, frame batching, HTTP routing, Whistle lifecycle and browser data-source code.
- Add inspect-only standalone mode with loopback binding, random bearer token and in-memory imports.
- Add capability discovery with connect, send, mock and replay explicitly disabled.
- Enforce strict API routing, JSON/Base64 validation, response security headers and decode limits.
- Add English and Simplified Chinese README, usage, examples and architecture documentation.
- Add CI, dependency updates, contribution guidance, security policy, code of conduct and issue/PR
  templates for public development.
