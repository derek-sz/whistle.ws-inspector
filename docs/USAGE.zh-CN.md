# 使用指南

[English](USAGE.md) | [简体中文](USAGE.zh-CN.md)

## 1. 安装并启动 Whistle

```bash
npm install -g whistle
w2 start -p 8899
npm install -g whistle.ws-inspector
```

使用本地源码时，在仓库根目录用 `w2 install .` 替代最后一条命令。插件更新后重启 Whistle：

```bash
w2 restart -p 8899
```

## 2. 让浏览器流量经过 Whistle

将浏览器或操作系统的 HTTP、HTTPS 代理配置为：

```text
主机：127.0.0.1
端口：8899
```

打开 `http://127.0.0.1:8899/`，确认 **Record** 开启时，新请求会出现在 Network 列表。
如果列表一直为空，应先修复代理，再测试插件。

检查 HTTPS/WSS 时，通过 Whistle 的 **HTTPS** 菜单下载并信任根证书。不同系统的信任步骤
请参考 Whistle 官方文档。不要安装从其他机器取得且未经验证的证书。

## 3. 启用插件

1. 打开 Whistle 的 **Plugins** 页面。
2. 启用 `ws-inspector`。
3. 点击插件旁的 **Option**。
4. 抓包时保持目标页面打开。交互检查需要 Option 页面；创建 processed-data feed 后，关闭
   Option 页面不会停止插件 runtime 中的 feed。

插件发布物中的 `rules.txt` 有意保持为空，不需要配置 Whistle 规则。

## 4. 检查会话

1. 操作一个使用 WebSocket 的页面。
2. 在 Whistle 中确认连接状态为 `101`。
3. 在 Option 页面用会话过滤器按公开域名或 URL 缩小范围。
4. 选择会话并等待帧出现。
5. 选择帧，查看方向、时间、字节数、编码和解码内容。

帧编码可能是 `json`、`msgpack`、`text`、压缩格式或 `binary`。未知二进制内容同时提供 hex
和 Base64，可无损还原。

## 5. 界面操作

- **会话表格：** 点击列头排序，拖动列头分隔线调整列宽。
- **会话过滤：** 输入不区分大小写的正则表达式，匹配完整 URL。
- **帧过滤：** 输入不区分大小写的正则表达式，匹配解码后的内容。
- **面板分隔线：** 拖动调整会话、帧和详情栏宽度；双击恢复默认比例。
- **Clear：** 只清除 Option 页面已经加载的数据，不删除 Whistle 数据，也不会关闭 WebSocket；
  后续新流量仍会出现。
- **Settings：** 设置主题以及批次、帧、解压和嵌套限制；浏览器设置不会超过服务端硬限制。

无效正则会显示错误，但不会中断轮询。

## 6. 让其他本机服务读取解码事件

Processed-event API 输出已经解码的 JSON、MessagePack、text 和 binary summary，不返回
请求 header、Cookie、Authorization 或原始 frame Base64。

先从本机插件 UI origin 读取 runtime token：

```bash
curl http://127.0.0.1:8899/plugin.ws-inspector/api/v1/access
```

自动化环境可以在启动 Whistle 前设置 `WS_INSPECTOR_API_TOKEN`，使同一次 runtime 使用稳定
token。

创建按 URL 匹配的通用 feed：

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

保存返回的 feed ID 和 cursor，然后进行 long polling：

```bash
curl "http://127.0.0.1:8899/plugin.ws-inspector/api/v1/feeds/<feed-id>/events?cursor=<cursor>&limit=200&waitMs=25000" \
  -H "Authorization: Bearer <token>"
```

调用方直接处理每个 event 的 `data`，并持久化 `nextCursor`。由于 Whistle 的 frame 保留有
上限，`continuity` 为 `best-effort`。消费者落后于 processed store 保留窗口时，接口返回
`410 CURSOR_EXPIRED` 和 `earliestCursor`。

Feed 只支持传输层过滤：session URL 正则、方向和解码 encoding。插件不会解释应用 message
type 或业务字段。

常用接口：

- `GET /api/v1/feeds`
- `GET /api/v1/feeds/:id`
- `DELETE /api/v1/feeds/:id`
- `GET /api/v1/health`
- `GET /api/v1/stats`

该 API 只面向本机消费者。不要把 Whistle UI 或 token 暴露到不受信任的网络。

## 7. 使用公开网站制作安全示例

在网站条款和本地政策允许检查流量的前提下，可以使用 TradingView 的公开 BTC/USDT 图表
作为容易识别的演示页面：

```text
https://www.tradingview.com/chart/?symbol=BINANCE%3ABTCUSDT
```

推荐步骤：

1. 使用未登录、没有无关扩展和标签页的浏览器配置。
2. 先确认该配置的普通请求能被 Whistle 记录。
3. 打开公开图表，等待价格更新。
4. 在 Option 页面按 `tradingview` 过滤。
5. 选择状态为 `101` 的会话和不含敏感信息的公开行情帧。
6. 截图前确认画面只有公开域名、公开路径和公开行情内容，并裁掉浏览器工具栏及无关会话。

网站可能随时更换传输方式和接口。如果页面没有产生 WebSocket，请换另一个公开、未登录的实时
页面；不得伪造抓包结果，也不得把合成数据标成真实流量。

## 8. 独立模式

运行 `npm start`，复制进程输出的随机 token，然后使用版本化本地 API：

- `GET /api/v1/capabilities`
- `GET /api/v1/sessions?cursor=...`
- `GET /api/v1/sessions/:id/frames?cursor=...`
- `POST /api/v1/decode`
- `POST /api/v1/import`

导入接口要求 `Authorization: Bearer <token>`。导入会话只保存在内存中，进程退出后即消失。
具体请求见[示例](EXAMPLES.zh-CN.md)。

## 常见问题

### 没有会话

- 确认 Whistle 在线且正在录制。
- 确认普通网页请求能出现在 Whistle Network 列表。
- 确认浏览器代理指向同一个 Whistle 端口。
- 确认 `ws-inspector` 已启用。
- 清空会话过滤条件，或修复无效正则。

### 有连接但没有帧

- 确认它是状态为 `101` 的 WebSocket，而不是 SSE 或长轮询。
- 选中会话后，在目标页面产生新的操作。
- 检查网站是否关闭了旧连接并创建了新连接。

### Whistle 原生 Frames 面板不可读

部分二进制格式出现这种情况是正常的。请在插件 Option 页面选择同一帧；插件不会把解码结果
回写到 Whistle 原生面板。

### 帧显示为 `binary`

内容未被识别为 JSON、MessagePack、支持的压缩内容或 UTF-8 文本。此时展示的 hex 和 Base64
是有意保留的无损结果。

### 解码被跳过

帧或批次超过资源限制。可在服务端允许范围内提高 Settings 配置，或检查更小的抓包内容。
