# 架构与扩展边界

[English](ARCHITECTURE.md) | [简体中文](ARCHITECTURE.zh-CN.md)

## 目标

项目通过统一的解码与 processed-event 核心支持不同运行 adapter。当前 Whistle runtime
保持被动：只读取 Whistle 已捕获的 session 和 frame 副本。未来可以增加独立 proxy、主动连接、
mock 和 replay，同时不改变 event API，也不把主动流量控制耦合到被动 session。

## 依赖方向

```text
WhistlePassiveSource（当前）──┐
ImportSource                  ├─> RawFrameEnvelope
StandaloneProxySource（未来）─┘          |
                                         v
                                  DecodePipeline
                                         |
                                         v
                                ProcessedEventStore
                                         |
                       +-----------------+-----------------+
                       v                 v                 v
                  Feed/Cursor API    Option UI       MCP stdio adapter
```

主动能力使用独立组件，只有显式配置后才启用：

```text
Mock Control API
        +-- ActiveConnectionAdapter（Whistle wsReqRead/wsResRead pipe）
        +-- Scenario compiler 与确定性 VM
        +-- Codec registry 与 scheduler
        +-- Connection/run store 与 metrics
```

完整协议所有权由另一套显式启用的本地平台提供：

```text
MockPlatform -> Project -> WebSocketServerDriver
                     +-> SimpleApp（echo/reply/固定速率）
                     +-> 可信本地 CodeApp
                     +-> State + BoundedScheduler + Metrics
```

平台核心不包含端点消息名或业务字段。协议模块与 fixture 属于消费方业务仓库，并且只获得受控 context，不接触 socket。

`lib/decode.js` 和 `lib/frame-service.js` 不依赖数据来源。Source 只产生 frame 副本；解码管线
生成 processed event；store 负责有界保留；feed 为本机消费者提供带 cursor 的过滤视图。

## 通用契约

Frame source 提供基于 cursor 的 session 和 frame 读取：

```ts
interface FrameSource {
  listSessions(cursor?: string, signal?: AbortSignal): Promise<SessionPage>;
  listFrames(sessionId: string, cursor?: string, signal?: AbortSignal): Promise<FramePage>;
}
```

来源 cursor 只在 adapter 内部使用。消费者读取的是 processed store cursor。

统一 processed event：

```ts
interface ProcessedFrameEvent {
  id: string;
  source: string;
  session: { id: string; url: string };
  frameId: string;
  capturedAt: string;
  direction: "client-to-server" | "server-to-client";
  encoding: string;
  bytes: number;
  data: unknown;
  decodeError?: { code: string; message: string };
}
```

API 不返回原始 Base64 payload。未知 binary 仍通过 decoder 在 `data` 中提供可无损恢复的
hex 和 Base64。

## 被动采集

Whistle adapter 通过本机只读 CGI 发现 WebSocket session。只有至少被一个 active feed 匹配的
session 才会启动 frame cursor。满批次立即继续读取，空结果退避。每个 frame 独立解码，单个
无效 payload 不会阻塞 cursor。`(sessionId, frameId)` 标识来源 frame。

Whistle 的内存 frame 保留有上限，因此被动采集是 best effort，不是 packet capture 级别的
无损保证。API 返回 `continuity: "best-effort"`；processed store cursor 过期时返回
`410 CURSOR_EXPIRED`，不会静默跳过历史。

## Processed Event API

本机 API 使用 Bearer 认证和调用方持有的 cursor：

- `POST /api/v1/feeds`
- `GET /api/v1/feeds`
- `GET /api/v1/feeds/:id`
- `DELETE /api/v1/feeds/:id`
- `GET /api/v1/feeds/:id/events?cursor=...&limit=...&waitMs=...`
- `GET /api/v1/health`
- `GET /api/v1/stats`

Long polling 是主要传输方式。它支持重启续读、有限 replay 和慢消费者，且不会让采集依赖
持续输出连接。未来 SSE 只能包装同一套 cursor 语义，不应成为另一份数据源。

MCP stdio adapter 是这些 HTTP 契约的本地客户端。它增加面向大模型的 schema、工具副作用标注、
token 刷新、请求超时和更小的响应字节预算；不会读取 Whistle 内部状态，也不参与 WebSocket 转发。

## 保留与背压

Processed store 同时受 event 数量和序列化字节数限制。消费者必须保存 `nextCursor`。
消费者落后于保留窗口时，接口返回当前最早 cursor。采集不会等待 API 消费者。

未来独立 proxy 的转发也必须与检查解耦：

```text
incoming frame
  +-- 在网络路径中原样转发
  +-- 复制一份进入解码队列
```

检查队列满时可以丢弃副本并产生可观测 gap，但不得延迟或修改网络转发。

## Capability 模型

`GET /api/v1/capabilities` 是能力权威来源。当前 Whistle mode 只启用 inspect 和 processed
events：

```json
{
  "inspect": true,
  "processedEvents": true,
  "connect": false,
  "send": false,
  "mock": false,
  "replay": false
}
```

禁用的主动 hook 不修改流量。主动 mode 必须显式选择，默认只绑定 loopback，对控制请求
进行认证，通过 allowlist 校验目标，并限制连接数、frame 大小、速率和背压。被动捕获的
session 永远不获得 send 能力。0.3 只有在 `WS_INSPECTOR_ENABLE_MOCK=1` 时启用 Mock route；
目标连接还必须从握手开始同时命中 runtime allowlist 和用户显式配置的 Whistle
`pipe://ws-inspector` 规则。

## Runtime 边界

- Whistle runtime：被动 source 加统一解码、store 和 API 核心。
- Standalone inspect runtime：imported frame 加同一核心。
- 未来 standalone proxy runtime：proxy source 加同一核心。
- 可选 Mock Runtime：位于显式 capability、目标 allowlist 和 Whistle pipe 规则后的独立 adapter。
- 可选 Mock Platform：由本地 project manifest 和 code app 控制的 loopback 独立端点。

核心中不得出现 host、endpoint、message type 或业务字段。
