# AI 开发约束

## 项目目标

这是一个业务无关的 Whistle 插件，用于被动读取 Whistle 已捕获的 WebSocket 帧，
并在插件 Option 页面显示可读的 JSON、文本或二进制摘要。插件不得硬编码特定站点
字段，也不参与业务连接和帧转发。

## 开发前必读

1. `README.md`
2. `docs/ARCHITECTURE.md`
3. 当前任务对应的 `.workflow/` 文档（如存在）

## 并行任务协作

- 开始工作前先读取 `.workflow/ACTIVE_TASKS.md`，并登记自己的任务、状态和涉及文件。
- 修改范围变化时及时更新自己的任务记录；完成后将状态改为“已完成”。
- 修改新文件前重新检查活动任务，避免与其他任务同时修改同一文件。
- 只更新自己的任务记录，不删除或覆盖其他任务的记录。
- 如果目标文件正被其他任务修改，暂停修改并告知用户协调。
- 不还原来源不明的工作区改动；并行期间不得切换 Git 分支。
- 暂存时必须明确指定本任务文件，不得使用 `git add .`。

## 验证要求

- 修改解码逻辑后运行 `npm test` 和 `npm run check`。
- 修改 Whistle 会话读取、帧读取或 Option UI 后，必须使用真实 Chrome + 本机 Whistle
  `8899` 验证：业务连接保持 `101`、页面不持续重连、Option 页面能列出真实会话，
  并能把至少一个二进制帧显示为结构化内容。
- Whistle 原生 Frames 摘要仍可能是乱码；不得把“原生 Frames 中出现可读 JSON”作为
  当前被动方案的验收条件。
- 不得把“HTTP 101 成功”当作帧解码成功的证据；必须在 Option 页面选中真实帧并
  检查解码结果。
- 调试日志只能写入 `/tmp`，交付前删除临时日志代码。

## 代码约定

- Node.js 18+，CommonJS。
- 生产依赖保持最小；优先使用 Node 内置模块。
- 不记录 Cookie、Authorization 或完整敏感业务数据。
- 每次发布都更新版本号并重新 `npm pack`、`w2 install`、`w2 restart -p 8899`。

## Chrome 调试

- 使用已配置的 Chrome 工具连接真实 Chrome 当前会话。
- 只调试用户已经打开的 tab，不新建 Chrome 窗口或 tab。
- 不读取 Cookie、Local Storage、密码或会话存储。
