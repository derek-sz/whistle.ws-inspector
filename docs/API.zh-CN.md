# 解码事件 API

[English](API.md) | [简体中文](API.zh-CN.md)

该本地 API 供其他进程读取插件已经解码的 WebSocket 事件。它从 `0.2.0` 开始提供，不返回请求
Header、Cookie、Authorization 或原始帧 Base64。

## 1. 获取 Token

```bash
curl http://127.0.0.1:8899/plugin.ws-inspector/api/v1/access
```

Token 在每次 Whistle runtime 启动时随机生成。自动化场景可在启动 Whistle 前设置
`WS_INSPECTOR_API_TOKEN`，使用固定 Token。不要把 Whistle UI 或 Token 暴露到不受信任的网络。

## 2. 创建 Feed

Feed 定义需要收集哪些事件。过滤条件支持会话 URL 正则、帧方向和解码编码。

```bash
curl -X POST http://127.0.0.1:8899/plugin.ws-inspector/api/v1/feeds \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  --data '{
    "sessionUrlPattern": "^wss://stream\\.example\\.test/",
    "directions": ["server-to-client"],
    "encodings": ["msgpack"]
  }'
```

保存响应中的 Feed ID 和 Cursor。插件只做传输层过滤，不解释应用消息类型或业务字段。

## 3. 读取事件

```bash
curl "http://127.0.0.1:8899/plugin.ws-inspector/api/v1/feeds/<feed-id>/events?cursor=<cursor>&limit=200&waitMs=25000" \
  -H "Authorization: Bearer <token>"
```

处理每个事件的 `data`，并保存响应中的 `nextCursor` 供下次请求使用。`waitMs` 用于长轮询：没有
新事件时，服务会等待指定时间再返回。

Whistle 的帧缓存有上限，因此 `continuity` 为 `best-effort`。Cursor 落后于保留窗口时，接口返回
`410 CURSOR_EXPIRED` 和 `earliestCursor`；调用方应从该 Cursor 继续。

## 接口一览

- `POST /api/v1/feeds`：创建 Feed
- `GET /api/v1/feeds`：列出 Feed
- `GET /api/v1/feeds/:id`：读取 Feed
- `DELETE /api/v1/feeds/:id`：删除 Feed
- `GET /api/v1/feeds/:id/events`：读取事件
- `GET /api/v1/health`：查看采集器状态
- `GET /api/v1/stats`：查看保留事件统计

事件结构、保留策略和能力边界见[架构文档](ARCHITECTURE.zh-CN.md)。
