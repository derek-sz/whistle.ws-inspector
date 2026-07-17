# 架构与扩展边界

[English](ARCHITECTURE.md) | [简体中文](ARCHITECTURE.zh-CN.md)

## 依赖方向

检查器的解码和应用服务不依赖 Whistle：

```text
Option / 独立 UI
        |
        v
HTTP 应用 + 能力发现
        |
        +-- frame-service --> decode
        +-- SessionStore（独立导入）

浏览器数据源适配器
        +-- Whistle CGI（被动、只读）
        +-- 独立模式版本化 API
```

- `lib/decode.js`：纯二进制解码核心。
- `lib/frame-service.js`：校验限制并将批次转换为已解码帧。
- `lib/http-app.js`：负责显式 HTTP 路由和能力发现。
- `lib/ui-server.js`：仅适配 Whistle `uiServer` 生命周期。
- `lib/session-store.js`：为独立导入和未来适配器提供内存数据源。
- `public/source.js`：向 UI 隐藏 Whistle 与独立模式的游标/API 差异。

## 能力模型

`GET /api/v1/capabilities` 是 UI 功能的权威来源。被动 Whistle 会话始终只有检查能力；
独立导入也不代表允许连接、发送、mock 或重放。

当前版本明确禁用主动能力：

```json
{
  "inspect": true,
  "connect": false,
  "send": false,
  "mock": false,
  "replay": false
}
```

未来只有在显式启用时才能注册主动路由。它们必须默认只监听回环地址，使用短期能力 token，
按 allowlist 校验目标，限制连接数、帧大小、速率和背压，并且不得作用于 Whistle 已捕获的被动
会话。

## 稳定扩展契约

新的帧数据源应实现基于游标的 `listSessions(cursor)` 和
`listFrames(sessionId, cursor, signal)`，并返回 UI 已使用的通用会话/帧字段。数据源专用游标
在适配器之外始终视为不透明值。

主动客户端连接和 mock 服务应使用独立适配器：connection manager 负责 `connect`、`send`
和 `close`；mock server 负责 `start`、`publish` 和 `stop`。Replay 可以调用 connection
manager，但不得共享它的 UI 生命周期状态。

## 版本化本地 API

- `GET /api/v1/capabilities`
- `GET /api/v1/sessions?cursor=...`（独立模式）
- `GET /api/v1/sessions/:id/frames?cursor=...`（独立模式）
- `POST /api/v1/decode`
- `POST /api/v1/import`（独立模式，要求 bearer token）

`POST /api/decode` 继续作为 Whistle Option 页面的兼容别名。
