# dsh-SoulEval 历史交接（v1.5，已归档）

> 2027-01-02：本文是 v1.5 接入时的原始交接说明，已经被 v1.6 整改取代。当前路由、配置与行为以 [README.md](README.md) 与 [CHANGELOG.md](CHANGELOG.md) 为准；实测记录见 [VERIFICATION.md](VERIFICATION.md)。

## 摘要

- 2026-12-27 完成本地 DSH desktop profile 接入与 GitHub 开源：原生左侧栏入口，右侧主面板挂载 `src/client/index.html`。
- 当时的 Host 提供上游目录同步、5 文件快照与回滚；v1.6 已将同步改为**上游目录状态检查**（不改本地 110 款精选目录），并增加哈希校验、失败上报与保留策略。
- `data/plugins.json` 是 110 款人工精选目录；`rules/souleval-rules.json` 是证据门控规则库。
- 当时界面有「PR 规则生成器」等内容，后来为保持用户界面干净已移除；规则只读展示与复制仍保留。
