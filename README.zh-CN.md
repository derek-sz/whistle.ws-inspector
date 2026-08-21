# whistle.ws-inspector

[English](README.md) | [简体中文](README.zh-CN.md)

一个用于 [Whistle](https://wproxy.org/whistle/) 的被动 WebSocket 帧检查插件。它读取 Whistle
已经捕获的帧，并在插件 Option 页面中显示可读的 JSON、MessagePack、UTF-8 文本、压缩内容，
或可无损还原的二进制摘要。

默认运行模式不会建立 WebSocket 连接、转发或修改帧，也不需要配置拦截规则。0.3 版本另外提供
需要显式开启并受 allowlist 限制的 Active Mock Runtime；安装或升级不会自动启用它。0.4 版本
增加本地 MCP 适配器。0.5 版增加独立的本地 Mock Platform，支持简单固定速率项目和可信本地代码 App。

## 功能

- 自动识别 JSON、MessagePack 和 UTF-8 文本
- 解码 gzip、deflate 和 Brotli 压缩内容
- 未知二进制内容显示为 hex 和 Base64
- 显示帧方向、时间、字节数和编码
- 支持会话和帧内容过滤、栏宽调整、排序和明暗主题
- 提供独立导入模式和带认证的本地解码事件 API
- 可选运行声明式、可复现的双向 Mock 场景和性能 Profile
- 提供适合配置文件与 LLM 辅助生成的规则规范
- 提供本地 MCP stdio 服务，支持大模型安全读取事件、编写和校验场景，以及显式 Mock 控制
- 使用简单 JSON 配置或本地代码 App 运行业务无关的 WebSocket Mock 项目

## 快速开始

需要 Node.js 18+ 和 Whistle 2.x。

```bash
npm install -g whistle whistle.ws-inspector
w2 start -p 8899
```

接下来：

1. 将浏览器或系统的 HTTP/HTTPS 代理设为 `127.0.0.1:8899`。
2. 打开 `http://127.0.0.1:8899/`，确认 **Record** 已开启且 Network 中有请求。
3. 进入 **Plugins**，启用 `ws-inspector`，然后点击 **Option**。
4. 操作一个使用 WebSocket 的页面。
5. 在 Option 页面选择状态为 `101` 的会话，再选择一个帧。

看到 `json`、`msgpack`、`text` 或 `binary` 解码详情，即表示插件工作正常。Whistle 原生
**Frames** 面板仍可能显示不可读的二进制摘要，这是正常现象；解码结果以 Option 页面为准。

代理、HTTPS 证书、界面操作和常见问题见[使用指南](docs/USAGE.zh-CN.md)。

## 从源码安装

```bash
git clone https://github.com/OWNER/whistle.ws-inspector.git
cd whistle.ws-inspector
npm install
npm test
w2 install .
w2 restart -p 8899
```

## 其他使用方式

- [独立导入模式](docs/USAGE.zh-CN.md#独立导入模式)：不连接 Whistle，仅查看已保存或合成的帧
- [解码事件 API](docs/API.zh-CN.md)：让其他本机服务通过 Feed 和 Cursor 读取解码结果
- [开发指南](docs/DEVELOPMENT.zh-CN.md)：项目结构、测试、本地安装和贡献流程
- [架构说明](docs/ARCHITECTURE.zh-CN.md)：被动读取的数据流与扩展边界
- [Mock 规则规范](docs/MOCK_RULES.zh-CN.md)：双向注入、状态、编码、调度和控制 API
- [LLM Mock 生成指南](docs/LLM_MOCK_AUTHORING.zh-CN.md)：根据需求和脱敏样本生成可校验规则
- [MCP 集成](docs/MCP.zh-CN.md)：连接大模型客户端，进行被动读取和显式启用的 Mock 编写与控制
- [Mock Platform](docs/MOCK_PLATFORM.zh-CN.md)：通过简单速率配置或自定义代码拥有本地 WebSocket 端点

## 隐私与安全

Option 页面会显示完整 WebSocket URL 和帧内容。数据只在本机处理，不会由插件上传或持久化，
但内容仍可能包含凭据或个人信息。

- 只检查你有权访问的流量。
- 分享截图、日志或 Issue 附件前先脱敏。
- 不要公开 Cookie、Authorization、Token、私有域名或生产环境完整载荷。
- Bug 报告和示例优先使用合成帧。

完整安全边界和漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 许可证

[MIT](LICENSE)
