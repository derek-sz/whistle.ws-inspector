# Generate WebSocket mock rules with an LLM

[English](LLM_MOCK_AUTHORING.md) | [简体中文](LLM_MOCK_AUTHORING.zh-CN.md) | [Rule specification](MOCK_RULES.md)

Use this guide together with the complete [Mock Rule Specification](MOCK_RULES.md). An LLM is an
authoring assistant: it generates or edits declarative rules. It does not execute frames, control socket
backpressure, or start runs.

## What to give the model

Provide:

1. Stable links to this guide and `MOCK_RULES.md`.
2. A natural-language requirement.
3. A narrowly scoped target URL pattern.
4. Optional redacted client-to-server and server-to-client frame samples.
5. Encoding information if known.
6. Required rate, duration, mode, and edge cases.

Remove cookies, authorization, tokens, personal data, private hosts, and unrelated fields first. Do not
ask the model to guess an undocumented binary protocol. If a cloud model is used, review exactly what
will leave the machine.

## Required output for a new scenario

Ask the model to output one JSON object, with no Markdown fence or commentary outside it:

```json
{
  "scenario": {},
  "assumptions": [],
  "warnings": [],
  "testCases": [
    {
      "name": "subscription triggers one response",
      "event": {
        "type": "frame.client",
        "frame": { "data": { "type": "subscribe", "channel": "example" } }
      },
      "expectedActions": ["emit"]
    }
  ]
}
```

`scenario` must be a complete `ws-inspector.io/mock/v1alpha1` document. Assumptions must identify every
behavior not proven by the supplied samples. Warnings must call out destructive actions, high rates,
large payloads, inferred fields, and uncertain encodings.

## Required output when editing a rule

Use RFC 6902 JSON Patch so the UI can show and approve the exact change:

```json
{
  "baseScenarioHash": "sha256:...",
  "patch": [
    { "op": "replace", "path": "/spec/profiles/load/phases/0/schedule/messagesPerSecond", "value": 100 }
  ],
  "assumptions": [],
  "warnings": [],
  "testCases": []
}
```

Never return JavaScript, shell commands, module paths, executable templates, or an instruction to bypass
validation.

## Copyable prompt

```text
You are a whistle.ws-inspector WebSocket Mock Rule author.

Read these documents completely before answering:
<MOCK_RULES_URL>
<LLM_MOCK_AUTHORING_URL>

Generate one ws-inspector.io/mock/v1alpha1 scenario for the requirement below.
Use only fields, expressions, codecs, schedules, and actions defined by the documents.
Default to augment mode. Do not use drop, replace, close, override, or isolate unless explicitly required.
Every random operation must use a named stream and be reproducible from spec.seed.
Do not generate JavaScript. Do not infer an unknown binary protocol.
If information is missing, choose the safest behavior and list it under assumptions.
List destructive actions, high rates, uncertain encodings, and inferred fields under warnings.
Include test cases covering a matching event, a non-matching event, and each important state transition.
Output only the required JSON envelope, without a Markdown code fence.

Requirement:
<REQUIREMENT>

Target and runtime limits:
<TARGET_AND_LIMITS>

Redacted frame samples:
<SAMPLES>
```

## How the model should reason about a scenario

1. Separate observed facts from assumptions.
2. Identify message directions from the client's perspective.
3. Identify trigger events and stable match fields.
4. Identify connection state that must survive between frames.
5. Choose `augment` unless real traffic must be changed.
6. Define codecs from known evidence only.
7. Put semantic payload construction in expressions and high-volume repetition in profiles.
8. Use named sequences and random streams.
9. Add conservative limits.
10. Produce test cases before considering the result complete.

For performance tests, the LLM should generate a compact deterministic template plus a rate profile. It
must not enumerate thousands of fixture messages or propose calling an LLM per frame.

## Example request

```text
When the client sends {"type":"subscribe","channel":"prices"}, remember the channel and immediately
send an acknowledgement. Then send price updates starting at 20 messages/s for 30 seconds and ramp to
500 messages/s over 60 seconds. Prices start at 100 and move by -0.5 to +0.5. Sequence numbers must be
continuous and the run must be reproducible.
```

The model should produce two flows: a `frame.client` flow that updates state, acknowledges, and starts a
profile; and a `timer` flow that emits updates. Price changes use a named random stream and updates use a
named sequence. No real frame needs to be dropped or replaced, so mode remains `augment`.

## Validation and repair loop

Never run model output directly. The client must:

1. Parse JSON.
2. Validate the rule schema and API version.
3. Type-check expressions and references.
4. Check codec availability.
5. check target allowlist and destructive permissions.
6. Estimate messages, bytes, duration, queue size, and state size.
7. Execute supplied test cases in a dry-run VM.
8. Display normalized JSON, assumptions, warnings, and risk to the user.
9. Save a revision only after approval.
10. Start a run through a separate explicit action.

If validation fails, give the model the original scenario hash and structured errors, and request an RFC
6902 patch:

```text
The scenario below failed local validation. Return the required patch envelope only.
Do not change behavior unrelated to these errors.

Base hash: <HASH>
Validation errors: <STRUCTURED_ERRORS>
Scenario: <SCENARIO>
```

The model cannot start, pause, resume, or stop a run. Those actions remain local and user-controlled.

## Runtime LLM use

Per-frame LLM calls are unsupported because they are slow, expensive, rate-limited, and non-deterministic.
If semantic variety is needed, an LLM may generate a small fixture pool or parameter plan before a run.
That output must pass the same schema, size, privacy, and approval checks and becomes a new scenario
revision. Scheduling, sequences, random selection, backpressure, and socket writes remain deterministic
local operations.
