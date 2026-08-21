# WebSocket Mock 规则规范

[English](MOCK_RULES.md) | [简体中文](MOCK_RULES.zh-CN.md) | [LLM 生成指南](LLM_MOCK_AUTHORING.zh-CN.md)

本文是 `ws-inspector.io/mock/v1alpha1` 的权威中文说明。完整字段、表达式、动作、codec、
Profile、API 和示例以对应的[英文规则规范](MOCK_RULES.md)为准；中英文文档描述同一 JSON 协议。

## 使用边界

Mock 默认关闭，被动抓到的 session 永远不会自动获得发送能力。连接必须在握手时命中用户显式配置
的 `pipe://ws-inspector` 规则；首次从被动模式切到主动模式需要重连一次，之后可以在不重连的情况
下启动、暂停、恢复和停止场景。

```bash
WS_INSPECTOR_ENABLE_MOCK=1 \
WS_INSPECTOR_MOCK_ALLOWLIST='^wss://stream\.example\.test/' \
w2 restart -p 8899
```

Whistle 规则必须限制到明确目标：

```text
wss://stream.example.test/socket pipe://ws-inspector
```

插件不会自动修改 `rules.txt`。规则中不得保存 Cookie、Authorization、token、私钥或个人数据。

## 顶层格式

```json
{
  "apiVersion": "ws-inspector.io/mock/v1alpha1",
  "kind": "WebSocketMockScenario",
  "metadata": { "name": "subscription-reply" },
  "spec": {
    "target": { "url": { "regex": "^wss://stream\\.example\\.test/socket$" } },
    "mode": "augment",
    "seed": 42,
    "limits": {},
    "codecs": {},
    "profiles": {},
    "fixtures": {},
    "initialState": {},
    "flows": []
  }
}
```

- `target` 必填，禁止全匹配，并且必须落在运行时 allowlist 中。
- `observe` 只观察；`augment` 透传真实帧并额外注入，是默认模式。
- `override` 允许替换、丢弃和延迟；`isolate` 允许某方向完全由 Mock 驱动。
- 后两种模式及 `drop/replace/close` 需要显式开启 destructive 权限。

## Flow 与上下文

Flow 监听 `connection.open/close`、`frame.client`、`frame.server`、`timer` 或控制事件。
`frame.client` 表示 client → server，`frame.server` 表示 server → client。

可读取 `event`、`connection`、`frame`、`state` 和 `run`。不能读取 headers、Cookie、授权信息、
浏览器存储、文件、进程或网络。

```json
{
  "id": "reply",
  "on": "frame.client",
  "when": {
    "eq": [{ "path": "frame.data.type" }, { "const": "subscribe" }]
  },
  "do": [
    { "increment": { "path": "state.count", "by": { "const": 1 } } },
    {
      "emit": {
        "direction": "server-to-client",
        "codec": "json",
        "data": {
          "object": {
            "type": { "const": "subscribed" },
            "count": { "path": "state.count" },
            "sequence": { "sequence": "reply" }
          }
        }
      }
    }
  ]
}
```

## 表达式与动作

表达式是单操作符 JSON 对象。主要能力包括：

- `const/path/coalesce`
- `all/any/not`
- `eq/ne/gt/gte/lt/lte/in/exists/matches`
- `add/sub/mul/div/min/max/clamp`
- `length/at/merge/pick/object/array`
- `now/runElapsedMs/connectionElapsedMs`
- `sequence/random/randomInt/choose`

随机操作必须使用稳定的命名 stream；结果由 scenario seed、连接、flow、stream 和调用次序共同决定，
相同输入可以重放。

动作包括 `forward/drop/replace/emit/delay/close`、`set/unset/increment`、
`startProfile/stopProfile` 和 `recordMetric`。状态只能写入安全的 `state.*` 路径。

Mock Receive 使用 `server-to-client`；Mock Send 使用 `client-to-server`。

## Codec 与性能 Profile

支持 JSON、UTF-8、Base64、Hex、MessagePack、gzip、deflate 和 Brotli 的组合编码：

```json
{
  "codecs": {
    "compressed-msgpack": {
      "frame": "binary",
      "encode": [
        { "type": "msgpack" },
        { "type": "gzip", "level": 6 }
      ]
    }
  }
}
```

Profile 用于固定速率和 ramp 压测；协议还预留 once、interval、random、burst、replay 和最大吞吐。
具体可执行类型必须以 `/api/v1/mock/capabilities` 为准。规则必须限制运行时间、消息/字节速率、
单帧、队列、状态、历史和 timer。

## Compile 与更新

`POST /api/v1/mock/scenarios/compile` 接收完整 `scenario` 和最多 100 个合成 `testCases`，不保存
场景；返回 normalized document、稳定 hash、risk、action 摘要、最终 state 和测试结果。

`PUT /api/v1/mock/scenarios/:id` 使用 optimistic concurrency：传入最近 GET 得到的
`expectedHash` 和完整 `scenario`。hash 已过期时返回 `409 SCENARIO_HASH_MISMATCH`，避免覆盖新 revision。

## 验证与失败策略

保存或运行前必须检查版本、target、flow、事件、动作、引用、codec、limits、破坏性权限和预计流量，
并尽量使用合成事件 dry-run。解码、表达式、编码或动作冲突默认 fail-open：转发原始真实帧并增加
可观测错误计数。

需要让大模型生成规则时，同时提供本文、[英文完整规范](MOCK_RULES.md)和
[LLM 生成指南](LLM_MOCK_AUTHORING.zh-CN.md)。
