# 使用 LLM 生成 WebSocket Mock 规则

[English](LLM_MOCK_AUTHORING.md) | [简体中文](LLM_MOCK_AUTHORING.zh-CN.md) | [规则规范](MOCK_RULES.zh-CN.md)

LLM 只负责生成、解释和修正规则，不负责逐帧执行、背压、socket 写入或启动运行。使用时应向模型
提供规则规范链接、本文链接、自然语言需求、目标范围、编码信息以及可选的脱敏双向帧样本。

## 新建规则的固定输出

要求模型只输出 JSON，不加 Markdown code fence：

```json
{
  "scenario": {},
  "assumptions": [],
  "warnings": [],
  "testCases": [
    {
      "name": "订阅触发一次响应",
      "event": {
        "type": "frame.client",
        "frame": { "data": { "type": "subscribe" } }
      },
      "expectedActions": ["emit"]
    }
  ]
}
```

`scenario` 必须是完整的 `ws-inspector.io/mock/v1alpha1` 文档。不能从样本确定的行为写入
`assumptions`；破坏性动作、高速率、大 payload、推断字段和不确定编码写入 `warnings`。

## 修改规则的固定输出

使用 RFC 6902 JSON Patch，方便本地展示精确 diff：

```json
{
  "baseScenarioHash": "sha256:...",
  "patch": [
    { "op": "replace", "path": "/spec/profiles/load/phases/0/schedule/messagesPerSecond", "value": 100 }
  ],
  "assumptions": [],
  "warnings": [],
  "testCases": []
}
```

## 可直接复制的提示词

```text
你是 whistle.ws-inspector WebSocket Mock Rule 作者。

回答前完整阅读：
<MOCK_RULES_URL>
<LLM_MOCK_AUTHORING_URL>

根据下面需求生成一个 ws-inspector.io/mock/v1alpha1 场景。
只能使用文档声明的字段、表达式、codec、schedule 和 action。
默认使用 augment。需求未明确要求时，不得使用 drop、replace、close、override 或 isolate。
所有随机操作必须使用命名 stream，并能通过 spec.seed 重放。
不得生成 JavaScript，不得猜测未知二进制协议。
信息不足时采用最安全行为，并写入 assumptions，不得虚构业务字段。
破坏性动作、高速率、不确定编码、推断字段和大 payload 写入 warnings。
testCases 至少覆盖匹配事件、不匹配事件以及每个重要状态变化。
只输出规定的 JSON envelope，不要 Markdown code fence。

用户需求：
<REQUIREMENT>

目标和运行时限制：
<TARGET_AND_LIMITS>

脱敏帧样本：
<SAMPLES>
```

## 生成原则

1. 区分样本事实与假设。
2. 按客户端视角确定方向。
3. 找出触发事件和稳定匹配字段。
4. 找出需要跨帧保存的连接状态。
5. 除非需要改变真实流量，否则使用 `augment`。
6. 只根据明确证据选择 codec。
7. 用表达式生成语义 payload，用 profile 承担高频重复。
8. 使用命名 sequence 和 random stream。
9. 给出保守 limits。
10. 生成 testCases 后才算完成。

性能 Mock 不应枚举几千条 fixture，更不能逐帧调用模型。模型应生成紧凑模板与 rate profile，本地
Scheduler 再确定性地扩展为高频帧。

## 本地验证闭环

模型输出不得直接运行。客户端依次执行 JSON 解析、Schema/版本校验、表达式和引用校验、codec
检查、target allowlist、破坏性权限、资源估算和 dry-run，然后展示规范化规则、假设、警告、预计
流量及风险。用户确认后只能保存 revision，启动 run 必须是另一个显式操作。

校验失败时，将原规则 hash 和结构化错误交给模型，要求它只输出 RFC 6902 Patch：

```text
下面场景未通过本地校验。只返回规定的 patch envelope，不要修改与错误无关的行为。

Base hash: <HASH>
Validation errors: <STRUCTURED_ERRORS>
Scenario: <SCENARIO>
```

云端模型调用前必须移除 Cookie、Authorization、token、个人数据、私有 hostname 和无关字段，
并向用户展示实际会发送的内容。
