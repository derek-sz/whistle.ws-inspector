# Security policy

## Supported versions

Security fixes are provided for the latest released version.

## Reporting a vulnerability

Please use the repository's private security advisory feature instead of opening a public issue.
Include a minimal reproduction using synthetic data, the affected version and the expected impact.
Do not include real WebSocket frames, cookies, authorization headers or access tokens.

You should receive an acknowledgement within seven days. We will coordinate disclosure and a fix
before publishing details when the report is accepted.

## Data boundary

The plugin reads frame copies already held by the local Whistle process and decodes them locally.
It does not provide telemetry, cloud upload or a WebSocket forwarding path. The UI intentionally
shows raw captured data, so users are responsible for reviewing screenshots and exported text.

Processed-event feeds require a bearer token. They expose decoded frame content and complete
WebSocket URLs to authenticated local consumers, but omit request headers and raw frame Base64.
Whistle and the plugin API should remain bound to a trusted loopback environment. Rotate the token
by restarting the runtime or setting a new `WS_INSPECTOR_API_TOKEN`.

Standalone mode binds to loopback by default. Its import endpoint requires the random bearer token
printed at startup and stores imported frames in memory only. It does not enable outbound WebSocket
connections, frame sending, replay or mock servers.
