# 给 DSH 创造模式的接入与 GitHub 开源指引（v1.5）

> 状态（2026-12-27）：本文的接入已完成并在 desktop profile 上验证。路由与配置以 README.md 为准，实测记录见 VERIFICATION.md；下文保留为原始交接说明。

## 1. 目标
把 `dsh-souleval` 接入本地 DeepSeek Harness 作为原生左侧栏入口，右侧主面板挂载 `src/client/index.html`，并协助推送至公开 GitHub 仓库。

## 2. 目录结构
- `package.json`：已声明 `dsh.bundle.patch` -> `./cordis.patch.yml`
- `cordis.patch.yml`：挂载配置（双实时目录源 + 4.5s 超时 + 自动备份）
- `src/host/index.js`：Node Host 端实时同步（无 CORS 限制）+ 5 文件快照备份与一键回滚
- `src/client/index.html`：SoulEval v1.5（极简主页 + 右侧滑出抽屉 + 110 款真实插件 + 5 套养鱼配方 + 双向徽章 + PR 规则生成器 + 脱敏灵魂名片）
- `data/plugins.json`：110 款真实核验插件数据
- `rules/souleval-rules.json`：独立解耦的证据门控诊断规则库

## 3. 建议接线路由
- `GET /api/souleval/sync` -> 调用 `syncCatalog()`
- `POST /api/souleval/fuse/backup` -> 调用 `createBackupFuse()`
- `POST /api/souleval/fuse/rollback` -> 调用 `rollbackBackupFuse()`
- `GET /api/souleval/scan` -> 只读读取当前 profile `package.json` 与 `cordis.patch.yml`

## 4. 推 GitHub 前必检
- 确保不包含 `.env`、API Key、Token、本地绝对路径、个人邮箱或聊天日志。
- 在 `README.md` 中确认立绘/角色署名说明。
