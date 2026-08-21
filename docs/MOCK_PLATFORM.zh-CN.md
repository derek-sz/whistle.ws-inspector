# 本地 WebSocket Mock Platform

Mock Platform 用于显式启动并拥有本地 WebSocket 测试端点。它与被动 Whistle Inspector 完全分离，不会自动启用流量拦截，也不修改 `rules.txt`。

## 两种逻辑接入方式

`logic.type: "simple"` 适用于静态回复、echo 和固定速率消息。速率属于 project 配置；平台调度器只负责有界补偿、暂停/恢复与延迟指标。

`logic.type: "module"` 适用于复杂有状态协议。本地可信 CommonJS 模块导出 Mock App 定义或 factory，factory 获得 `defineMockApp`、fixture 与 manifest options。Mock App 只获得受控 context：

- connection/session/project state
- `send`、`broadcast`、`subscribe`、`unsubscribe`、`close`
- JSON 解析、fixture 和自定义指标
- project 或 connection 级定时任务

仅加载用户明确配置的本地模块。这些模块是可信开发代码，不是安全沙箱。除非 manifest 显式允许远程 host，网络默认只绑定 loopback。

## 启动中性示例

```bash
npm run mock-server -- examples/simple-mock-platform.json
```

命令会输出带认证的控制页 URL 和每个 project 的 WebSocket 端点。控制页可启动、暂停、恢复、停止或重载 project，并查看连接和指标。

所有连接数、帧大小、缓冲字节、待执行 App hook 和 session 保留时间都有硬上限。调度延迟时最多执行
`maxCatchUpTicks`，其余 tick 记录为 skipped，不会无界回放。每个连接的慢 hook 会串行执行；达到
`maxPendingHooks` 后，新 hook 事件会被丢弃并计入 `backpressure` 与 `eventsDropped`，不会无限占用内存。

浏览器控制 token 只会在控制服务绑定回环地址且请求 Host 也是回环地址时自动提供。显式开启远程控制后，
这个快捷入口会关闭，API 客户端必须使用配置的 bearer token。

专用协议模块和 fixture 必须放在消费它们的业务仓库。ws-inspector 公共包不包含站点名、端点消息类型或业务字段映射。
