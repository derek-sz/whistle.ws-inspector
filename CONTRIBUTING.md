# Contributing

Thanks for helping improve `whistle.ws-inspector`.

## Scope

Changes must remain business-agnostic and passive. Do not add host-specific behavior, business
field mappings, payload forwarding, persistence, analytics, or a custom WebSocket proxy path.

## Development

Use Node.js 18 or newer:

```bash
npm install
npm test
npm run check
```

Decoder changes should include focused tests. Changes to Whistle session/frame reading or the Option
UI should also be verified with a local Whistle instance: existing WebSocket connections remain
`101`, sessions and frames continue to load, and a selected binary frame displays decoded content.

Use synthetic URLs and payloads in tests, screenshots and issue reports. Never submit cookies,
authorization headers, access tokens, private hostnames or production payloads.

## Pull requests

Keep changes focused, describe user-visible behavior and list the verification performed. By
contributing, you agree that your contribution is licensed under the MIT License.
