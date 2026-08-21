# Changelog

This project follows semantic versioning. Versions used during private development were internal
milestones and were never public releases.

## 0.5.0 - 2026-08-21

### Generic Mock Platform

- Add project, WebSocket driver and Mock App contracts without site-specific fields or message types.
- Support a small JSON mode for echo, static replies and configurable fixed-rate output.
- Support explicitly loaded trusted local code apps with controlled connection, state, fixture and action APIs.
- Add bounded scheduling, pause/resume/reload, validated hard limits, backpressure and aggregate/per-connection metrics.
- Add an authenticated loopback control API and Projects/Connections management UI.
- Keep protocol-specific code and fixtures in their consuming application repositories.

## 0.4.0 - 2026-08-04

### MCP integration

- Add a local stdio MCP server for capability discovery, bounded decoded-event reads and explicit
  Active Mock authoring and control.
- Publish Mock rule, LLM authoring and decoded-event documentation as MCP resources, plus a safe
  scenario-authoring prompt.
- Add compile-time synthetic test cases, stable hashes and atomic expected-hash checks for scenario
  updates.
- Refresh automatically discovered runtime tokens once after a Whistle restart and bound HTTP waits.
- Limit MCP event pages by event count and serialized bytes, with explicit oversized-data omission.

## 0.3.0 - 2026-08-04

### Opt-in active mock runtime

- Add explicitly enabled Whistle WebSocket request/response pipe adapters while preserving passive defaults.
- Add active connection discovery, one-shot two-way injection, scenario revisions and run lifecycle APIs.
- Add deterministic flow expressions, connection state, JSON/MessagePack/compression encoding and rate profiles.
- Add target allowlists, destructive-action gates, resource limits and fail-open traffic handling.
- Add an Active Mock Option workspace for rules, connections, injection, runs and metrics.

### Rules and LLM authoring

- Publish the versioned `ws-inspector.io/mock/v1alpha1` rule specification in English and Chinese.
- Publish LLM authoring contracts, copyable prompts, test-case envelopes and JSON Patch repair guidance.
- Add automated tests for codecs, deterministic expressions, rule safety, transparent forwarding and two-way injection.

## 0.2.1 - 2026-08-04

### Documentation

- Restructure the README around a short, verifiable first-run path for new developers.
- Separate everyday usage, decoded-event API integration and source development into focused guides.
- Add explicit success checks and troubleshooting for installation, missing sessions and version mismatches.
- Keep the English and Simplified Chinese documentation structures aligned.

## 0.2.0 - 2026-07-31

### Processed event feeds

- Add background passive collection for sessions matched by authenticated local feeds.
- Add a bounded processed-event store with client-managed cursors and explicit cursor-expiry errors.
- Add feed creation, listing, deletion, long polling, health and statistics endpoints.
- Return decoded JSON, MessagePack, text and binary summaries without raw request headers or raw
  frame Base64.
- Make the Option UI consume the same processed-event path while keeping connections unchanged.
- Add context-menu copy actions for complete frame messages and formatted detail JSON.

### Architecture and safety

- Define source-independent frame and processed-event contracts.
- Keep future standalone proxy, active connection, mock and replay adapters behind disabled
  capabilities.
- Preserve passive Whistle operation with no interception or forwarding rule.
- Add bearer authentication, bounded filters, request limits and best-effort continuity metadata.
- Replace environment-specific documentation examples with synthetic reserved-domain examples.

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
