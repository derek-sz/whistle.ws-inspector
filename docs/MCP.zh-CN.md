# MCP 集成

[English](MCP.md) | [简体中文](MCP.zh-CN.md)

`whistle.ws-inspector` 内置本地 stdio MCP 服务。它把模型工具调用转换为现有的、带认证的
localhost API；不会进入 WebSocket 转发链路，也不会自动启用 Active Mock。

## 启动与配置

先启动 Whistle，再让 MCP 客户端启动以下命令：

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

服务默认通过 loopback access 接口发现当前运行时 token。无人值守自动化可在 Whistle 与
MCP 服务环境中设置相同的 `WS_INSPECTOR_API_TOKEN`。不要把 token 放进命令行参数或提交到
版本库的配置文件。

默认只允许 loopback base URL。`WS_INSPECTOR_MCP_ALLOW_REMOTE=1` 会关闭该保护，仅应与可信、
已认证的 HTTPS 服务配合使用。
普通请求默认 10 秒超时；事件 long polling 使用 `waitMs` 加 5 秒传输余量。可通过
`WS_INSPECTOR_MCP_TIMEOUT_MS` 提高基础超时，上限为 120 秒。

## 面向大模型的工作流

被动读取：

1. 调用 `ws_get_capabilities`。
2. 用 `ws_create_feed` 创建范围尽量窄的 feed。
3. 用较小的 limit 调用 `ws_read_events`，并保存 `nextCursor`。每页最多 100 个事件、512 KiB；
   单个 payload 超限时只返回元数据并标记 `dataOmitted: true`。
4. 不再需要时删除 feed。

Mock 编写和控制：

1. 调用 `ws_get_mock_authoring_context` 和 `ws_get_mock_capabilities`。
2. 只使用脱敏样本，生成一个完整的 `ws-inspector.io/mock/v1alpha1` 文档。
3. 调用 `ws_validate_mock_scenario`，再用合成 test cases 调用 `ws_compile_mock_scenario`，检查
   normalized document、稳定 hash、actions、state、失败信息和风险。
4. 审查后才用 `ws_create_mock_scenario` 保存。更新时必须传入最近读取的 `expectedHash`，避免
   大模型静默覆盖更新的 revision。
5. 调用 `ws_list_mock_connections`；这里只会出现显式接入 pipe 的连接。
6. 只有用户明确要求改变流量时，才启动 run 或注入帧。
7. 用 `ws_get_mock_run` 监控，并用 `ws_stop_mock_run` 收尾。

服务还通过 MCP Resources 暴露规则规范、LLM 编写指南和 decoded-event API，并提供
`author-websocket-mock` Prompt。

## 安全模型

- 读取工具标注为只读。
- 场景写入只修改本地配置，不会启动流量。
- start、resume、pause 和 inject 标注为会改变流量的操作。
- Active Mock 仍要求 `WS_INSPECTOR_ENABLE_MOCK=1`、窄范围运行时 allowlist、显式 Whistle
  `pipe://ws-inspector` 规则以及重新连接。
- 破坏性场景模式和动作仍要求 `WS_INSPECTOR_ALLOW_DESTRUCTIVE_MOCK=1`。
- MCP 不能修改环境变量或 Whistle rules，也不能把被动 session 原地升级为主动连接。
- 本服务不会提供 Cookie、Authorization 请求头或浏览器存储。

可使用官方 MCP Inspector 验证本地安装命令：

```bash
npx @modelcontextprotocol/inspector ws-inspector-mcp
```
