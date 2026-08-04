# 开发指南

[English](DEVELOPMENT.md) | [简体中文](DEVELOPMENT.zh-CN.md)

## 环境

- Node.js 18+
- Whistle 2.x（本机集成验证时需要）

## 安装源码

```bash
git clone https://github.com/derek-sz/whistle.ws-inspector.git
cd whistle.ws-inspector
npm install
```

## 验证修改

```bash
npm test
npm run check
npm pack --dry-run
```

修改解码逻辑时必须运行测试和语法检查。修改 Whistle 会话读取、帧读取或 Option UI 时，还需在
真实 Chrome 和本机 Whistle `8899` 中确认：连接保持 `101`、页面不持续重连、Option 能列出真实
会话，并能把至少一个二进制帧显示为结构化内容。

## 安装到本机 Whistle

```bash
w2 install .
w2 restart -p 8899
```

发布前应从实际 tarball 安装，而不是直接安装工作目录。

## 项目结构

- `lib/decode.js`：JSON、MessagePack、文本和压缩内容解码
- `lib/frame-service.js`：批量校验和解码资源限制
- `lib/http-app.js`：Whistle 与独立模式共用 HTTP 路由
- `lib/whistle-passive-source.js`：被动读取 Whistle 会话和帧副本
- `public/`：Option 页面和浏览器数据源适配
- `test/`：自动测试
- `docs/`：用户、API 和架构文档

插件必须保持业务无关和被动读取。不要硬编码站点或业务字段，也不要让插件参与 WebSocket
连接、转发或帧修改。提交修改前请阅读 [CONTRIBUTING.md](../CONTRIBUTING.md) 和
[架构文档](ARCHITECTURE.zh-CN.md)。
