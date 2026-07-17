# 示例

[English](EXAMPLES.md) | [简体中文](EXAMPLES.zh-CN.md)

以下示例只使用不敏感的合成数据。先运行 `npm start`，再设置进程输出的地址和 token：

```bash
export WS_INSPECTOR_URL=http://127.0.0.1:8898
export WS_INSPECTOR_TOKEN='<printed-token>'
```

## JSON 帧

`eyJzeW1ib2wiOiJCVEMiLCJwcmljZSI6NjAwMDB9` 是
`{"symbol":"BTC","price":60000}` 的 Base64：

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://stream.example.test/market"},"frames":[{"base64":"eyJzeW1ib2wiOiJCVEMiLCJwcmljZSI6NjAwMDB9","direction":"server"}]}'
```

预期编码：`json`。

## UTF-8 文本帧

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://chat.example.test/socket"},"frames":[{"base64":"aGVsbG8gd2Vic29ja2V0","direction":"client"}]}'
```

预期编码：`text`；解码值：`hello websocket`。

## 未知二进制帧

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/import" \
  -H "Authorization: Bearer $WS_INSPECTOR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"session":{"url":"wss://binary.example.test/socket"},"frames":[{"base64":"AP+AQUI=","direction":"server"}]}'
```

预期编码：`binary`，并同时包含可无损还原的 hex 与 Base64 字段。

## 不导入会话，直接解码批次

```bash
curl -X POST "$WS_INSPECTOR_URL/api/v1/decode" \
  -H "Content-Type: application/json" \
  --data '{"frames":[{"base64":"eyJvayI6dHJ1ZX0="}]}'
```

该接口只解码数据副本，不创建会话，也不持久化输入。

## 脚本接入注意事项

- 将会话和帧 cursor 当作不透明字符串处理。
- 必须发送严格 Base64；格式错误会被拒绝。
- 批次不得超过 `GET /api/v1/capabilities` 公布的限制。
- 不要把 bearer token 写进 URL、日志、截图或提交到仓库的文件。
