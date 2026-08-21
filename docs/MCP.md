# MCP integration

[English](MCP.md) | [简体中文](MCP.zh-CN.md)

`whistle.ws-inspector` includes a local stdio MCP server. It translates model tool calls into the
existing authenticated localhost API; it does not join the WebSocket forwarding path and does not
enable Active Mock.

## Start and configure

Start Whistle first, then configure an MCP client to spawn:

```json
{
  "mcpServers": {
    "ws-inspector": {
      "command": "ws-inspector-mcp",
      "env": {
        "WS_INSPECTOR_BASE_URL": "http://127.0.0.1:8899/plugin.ws-inspector"
      }
    }
  }
}
```

The server discovers the current runtime token through the loopback access endpoint. For unattended
automation, set the same stable `WS_INSPECTOR_API_TOKEN` in both Whistle and the MCP server environment.
Do not put tokens in command-line arguments or source-controlled configuration.

The base URL is restricted to loopback by default. `WS_INSPECTOR_MCP_ALLOW_REMOTE=1` disables this
protection and should only be used with a trusted, authenticated HTTPS endpoint.
Requests time out after 10 seconds by default, while event long polling gets `waitMs` plus a five-second
transport allowance. Set `WS_INSPECTOR_MCP_TIMEOUT_MS` to raise the base timeout, up to 120 seconds.

## LLM workflow

For passive reading:

1. Call `ws_get_capabilities`.
2. Create a narrowly filtered feed with `ws_create_feed`.
3. Call `ws_read_events` with a small limit and persist `nextCursor`. Pages are capped at 100 events
   and 512 KiB; an individually oversized payload is returned as metadata with `dataOmitted: true`.
4. Delete the feed when it is no longer needed.

For Mock authoring and control:

1. Call `ws_get_mock_authoring_context` and `ws_get_mock_capabilities`.
2. Use redacted samples only and author one complete `ws-inspector.io/mock/v1alpha1` document.
3. Call `ws_validate_mock_scenario`, then `ws_compile_mock_scenario` with synthetic test cases; review
   the normalized document, stable hash, actions, state, failures and risk.
4. Save with `ws_create_mock_scenario` only after review. Updates require the last-read `expectedHash`
   so an LLM cannot silently overwrite a newer revision.
5. Call `ws_list_mock_connections`. Only explicitly piped connections appear.
6. Start or inject only when the user explicitly requested traffic mutation.
7. Monitor with `ws_get_mock_run` and finish with `ws_stop_mock_run`.

The server also publishes the rule specification, LLM authoring guide and decoded-event API as MCP
resources, plus an `author-websocket-mock` prompt.

## Safety model

- Read tools are annotated read-only.
- Scenario writes are local configuration mutations and never start traffic.
- start, resume, pause and inject tools are annotated as traffic-changing operations.
- Active Mock still requires `WS_INSPECTOR_ENABLE_MOCK=1`, a narrow runtime allowlist, an explicit
  Whistle `pipe://ws-inspector` rule, and a reconnect.
- Destructive scenario modes/actions still require `WS_INSPECTOR_ALLOW_DESTRUCTIVE_MOCK=1`.
- MCP cannot edit environment variables or Whistle rules and cannot upgrade a passive session.
- Cookies, authorization headers and browser storage are not available through this server.

Use the official MCP Inspector to exercise a locally installed command:

```bash
npx @modelcontextprotocol/inspector ws-inspector-mcp
```
