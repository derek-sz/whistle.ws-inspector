# 使用指南

[English](USAGE.md) | [简体中文](USAGE.zh-CN.md)

本指南帮助你完成第一次 WebSocket 帧检查。高级接口见[解码事件 API](API.zh-CN.md)，参与开发见
[开发指南](DEVELOPMENT.zh-CN.md)。

## 1. 安装并启动

需要 Node.js 18+。

```bash
npm install -g whistle whistle.ws-inspector
w2 start -p 8899
```

更新插件后执行：

```bash
w2 restart -p 8899
```

## 2. 配置浏览器代理

将浏览器或系统的 HTTP、HTTPS 代理设为：

```text
主机：127.0.0.1
端口：8899
```

打开 `http://127.0.0.1:8899/`，确认 **Record** 已开启，而且普通网页请求会出现在 Network
列表中。如果列表为空，先修复代理配置。

检查 HTTPS/WSS 时，在 Whistle 的 **HTTPS** 菜单中下载并信任根证书。请按照 Whistle 官方文档
完成当前操作系统的信任步骤，不要使用其他机器提供的证书。

## 3. 查看 WebSocket 帧

1. 在 Whistle 的 **Plugins** 页面启用 `ws-inspector`，点击 **Option**。
2. 打开或操作一个使用 WebSocket 的页面。
3. 确认 Whistle Network 中出现状态为 `101` 的连接。
4. 在 Option 页面选择该会话，等待帧出现。
5. 选择一个帧，查看方向、时间、字节数、编码和解码内容。

可能看到的编码：

- `json`：JSON 数据
- `msgpack`：MessagePack 数据
- `text`：UTF-8 文本
- 压缩格式：解压后识别出的内容
- `binary`：未知格式，以 hex 和 Base64 无损保留

插件不需要 Whistle 规则。Whistle 原生 **Frames** 面板可能仍不可读，解码结果以 Option 页面为准。

## 4. 界面操作

- **会话表格：** 点击列头排序；拖动列头分隔线调整列宽。
- **会话过滤：** 使用不区分大小写的正则表达式匹配完整 URL。
- **帧过滤：** 使用不区分大小写的正则表达式匹配解码内容。
- **面板分隔线：** 拖动调整三栏宽度；双击恢复默认比例。
- **Clear：** 只清除当前 Option 页面已加载的数据，不删除 Whistle 数据或关闭连接。
- **Settings：** 设置主题和解码资源限制。
- **右键复制：** 在帧消息或详情区域复制完整内容。

无效正则会显示错误，但不会中断帧读取。

## 独立导入模式

没有 Whistle，或只想检查已保存、合成的帧时，可在源码目录运行：

```bash
npm start
```

终端会输出本地访问地址和随机 Bearer Token。打开该地址，并使用 Token 调用
`POST /api/v1/import`。导入内容只保存在内存中，进程退出后消失。完整请求示例见
[示例文档](EXAMPLES.zh-CN.md)。

## 常见问题

### Plugins 中找不到插件

- 确认安装命令没有报错。
- 执行 `w2 restart -p 8899` 后刷新 Whistle 页面。
- 从源码安装时，确认 `w2 install .` 在仓库根目录执行。

### 没有会话

- 确认 Whistle 正在运行并保持录制。
- 确认普通请求能出现在 Network 列表。
- 确认浏览器代理端口也是 `8899`。
- 确认插件已启用，并清空会话过滤条件。

### 有 `101` 连接但没有帧

- 在目标页面产生新的实时操作。
- 确认连接是 WebSocket，而不是 SSE 或长轮询。
- 网站可能已经关闭旧连接并创建了新连接，请重新选择会话。

### 帧显示为 `binary`

内容未被识别为 JSON、MessagePack、支持的压缩内容或 UTF-8 文本。hex 和 Base64 是正常的
无损回退结果。

### 解码被跳过

帧或批次超过资源限制。可在 Settings 中提高限制，或检查更小的抓包内容。

### API 接口不存在

运行 `npm view whistle.ws-inspector version`，确认安装版本不低于 `0.2.0`，升级插件后重启 Whistle。
