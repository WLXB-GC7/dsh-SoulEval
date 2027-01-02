# dsh-SoulEval · 外部评审交接

> **历史快照**：本文对应 v1.5.0（commit `ee6ff9c`）。其后的 v1.6 整改已修复文中的 P0 项并补了测试，见 [CHANGELOG.md](CHANGELOG.md)；以下内容保留为评审记录。

> 快照日期：2027-01-02 ｜ 版本：v1.5.0 ｜ 仓库：<https://github.com/WLXB-GC7/dsh-SoulEval>
>
> 这份文档是给外部评审者（人或 AI）的入口。请先读这里，再决定看哪些代码。
> 需要的反馈：**产品方向、首次使用体验、可信度/证据、工程质量与下一步优先级**。可以直接提修改建议或 diff 草案，但**不要修改/重启正在运行的 DSH profile，也不要把真实用户数据发到外部**。

## 一句话

一个 DeepSeek Harness（DSH）原生插件：左侧栏出现 **SoulEval** 入口，右侧主面板显示它的界面。它只读当前 DSH profile 的 `package.json` 与 `cordis.patch.yml`，把已启用的 bundles 按六个维度归类，并用独立规则库做「证据门控」诊断；另外有 110 款插件目录、5 套养鱼配方（Loadouts）、脱敏灵魂名片、5 文件快照/回滚保险丝。

**「零主观打分」是底线**：它不是给大肥鱼打 0–100 分，也不评价人格高低；它只说清单上能验证的包名、启用状态、互斥/缺配套等事实。评审时请把「分寸」当成产品约束。

## 当前状态（截至 2027-01-02）

- GitHub：`WLXB-GC7/dsh-SoulEval`，public，`main`，MIT；有 tag/Release `v1.5.0`。
- 已收录：`awesome-dsh-plugin` PR #27619 已合并（2026-12-28），dsh-market 的公开目录里有这条（`category: market`）。
- 验证环境：DSH **0.3.0-rc.5** 的 **desktop** profile（Windows、Electron）。真实窗口里点过：侧栏入口、总览扫描、同步、诊断、快照、回滚、重载。
- 自动化测试：`node --test tests/souleval.test.mjs` → **7/7** 通过（扫描 / 规则 / 维度 / 同步成功与超时 / 备份回滚 / HTTP 路由与同源校验）。
- 已知未做：没有完全退出重开 DSH 的冷启动确认；没有在 0.4.0-rc.1 上跑完整回归；浏览器端没有自动化 E2E。
- 真实用户反馈：**issue #1** —— 在 DSH 0.4.0-rc.1 上 27 个已启用 bundle 里 21 个「未分类」，六维只识别出 2 项，用户以为「这些维度没装东西」。
- 仓库新增的 issue 表单（2027-01-01）里把项目描述成「判分 / 得分」——这与「零主观打分」冲突（见 `OPTIMIZATION_NOTES.md` P0-1）。
- 当前 star 数约 3，已经有真实 issue；这个阶段更重要的是**可信度与留存**，不是功能堆叠。

## 目录速读

| 路径 | 作用 |
|---|---|
| `package.json` | DSH bundle 清单：`dsh.bundle.patch` + `dsh.client`、exports、files、npm 包名 `dsh-souleval`、MIT |
| `cordis.patch.yml` | 插入 Host 行 `souleval`；配置目录源、`syncTimeoutMs: 12000`、`autoBackupBeforeInstall: true` |
| `src/host/index.js` | Host：`apply()` 注册 `/souleval/` 与 `/api/souleval/*`；`syncCatalog`、`scanProfile`、`detectDimensions`、`evaluateRules`、`createBackupFuse`、`rollbackBackupFuse`；HTTP 运行时抽取成 `createSoulevalRuntime` 便于测试 |
| `src/client/panel.js` | DSH Client 入口：`sidebar.panellist` id `souleval`、`main` key `souleval`，主面板里是 iframe `/souleval/` |
| `src/client/index.html` | 433 KB 单文件界面：内联 CSS/JS、7 张 base64 立绘、`PLUGINS` 常量、抽屉/弹层、名片与徽章导出、与 API 的 fetch 调用 |
| `data/plugins.json` | 110 款人工精选插件目录（schema：id/name/dim/priority/profile/summary/tags/install/url/source…） |
| `data/dimension-hints.json` | 未收录 bundle 的兜底维度提示（包名/前缀），本地/自研插件用 |
| `rules/souleval-rules.json` | 独立规则库（现在 5 条）：条件字段 `requireAll` / `warnIfMissingAny` / `candidates` / `minMatchCount` / `unlessAny` |
| `tests/souleval.test.mjs` | 7 个 node:test 用例；临时目录里造 profile、挂起 HTTP 服务、跑备份/回滚和路由 |
| `README.md` / `INSTALL_PROMPT.md` | 用户文档；后者是「把整份丢给 DSH，让它从 0 装好并做首次扫描/快照」的提示词 |
| `VERIFICATION.md` / `SECURITY.md` | 实测记录；开源前安全排查与边界 |
| `OPTIMIZATION_NOTES.md` | 我列的优化点（按 P0 / P1 / P2），**请和你的独立判断一起看** |
| `.github/ISSUE_TEMPLATE/` | 2027-01-01 新加；注意其中「判分/score」措辞的问题 |

## 数据流（读代码时按这个顺序）

1. `cordis.patch.yml` 的 `souleval` 行插入 Host 插件；同 bundle 的 `dsh.client` 让 DSH Client 加载 `src/client/panel.js`。
2. `panel.js` 用 `ctx.slots.inject` 在侧栏注册图标与标签（`label: () => "SoulEval"`），在 `main` 注册 key `souleval`；主面板 div 里是 `<iframe src="/souleval/">`。
3. 页面打开时 `scanCurrentProfile()` → `GET /api/souleval/scan` → Host 读 `<profile>/package.json` 与 `<profile>/cordis.patch.yml`（**只读**，不返回 config 值与绝对路径）→ 返回：profile 名、enabledBundles、六个维度、unclassified、diagnostics（只含触发的规则）、checks（全部规则+证据）、snapshots、ruleLibrary、计数。
4. 六维归类：先按 `data/plugins.json` 的 `dim`（id / name / 短名）匹配，再按 `dimension-hints.json` 的包名/前缀提示，都不命中进 `unclassified`。
5. 规则：`evaluateRules(rulesDoc, enabledBundles)` 只按包名与启用状态判条件；没命中不会出现在 diagnostics，只在 checks 里。
6. `GET /api/souleval/sync` → `syncCatalog(sources, timeoutMs)`：总预算 12 秒、多个来源轮流试；成功只返回 `count` 等摘要；失败 `fallback: true` 用本地 110。**注意：前端目前只有状态文字的变化，不会把远端 9000+ 条并入列表。**
7. `POST /api/souleval/fuse/backup {label}` → `createBackupFuse()`：在 profile 下建 `backup-souleval-<ISO时间>-<label>/`，复制 5 个文件（package.json / pnpm-lock.yaml / pnpm-workspace.yaml / cordis.yml / cordis.patch.yml）并写 `souleval-fuse.json` 清单。
8. `POST /api/souleval/fuse/rollback {snapshot}`：先校验 id 必须是 profile 内 `backup-souleval-*` 目录（防 `../`），**先自动创建 `pre-rollback` 快照**，再复制回去；返回 `restored` 列表。
9. 安全：POST 同源校验；页面带 CSP；日志不回显敏感值；`.gitignore` 排除 `.env*`、密钥、日志、backups。公开仓库里 19–23 个文件做过 secret 扫描，无个人邮箱/本地绝对路径/聊天日志；7 张内嵌 JPEG 无 EXIF。

## 实测过什么（详见 VERIFICATION.md）

- 安装：`plugin_manager install_bundle` → `application: "applied"`、`warnings: []`；侧栏与主面板槽位各一个。
- 扫描：25 个已启用 bundle、27 个依赖、六维 `2/3/1/6/4/4`、0 条诊断（检查 5 条规则）。换到别人 profile 时数字当然不同。
- 同步：CDN 上拉到 9256 条，页面显示；超时路径由测试里的悬空 HTTP 服务覆盖。
- 回滚：向 `pnpm-workspace.yaml` 追加注释 → 点回滚 → 注释消失、哈希与快照一致、生成 `pre-rollback` 快照。
- 窄窗：886px、654px 两档，首屏立绘上下堆叠、按钮换行，无明显横向溢出；之后恢复 1920×1020。
- 重载：`plugin_manager set_plugin include:souleval enabled:true` 后主面板回会话，再点 SoulEval 页面重新加载正常。
- 非实测：完全退出并重开 DSH；DSH 0.4.0-rc.1；真实鼠标/键盘可访问性；10 人以上并发/大目录性能。

## 已知问题与可疑点（别只看“已通过”）

- **未分类 UI 弱**（issue #1）：总览只显示「0 项/2 项」，不强调「有 21 个未分类」；hints 词库小，只覆盖本机常见包。
- **同步 ≠ 数据同步**：只改状态文字，不改列表；`PLUGINS` 还在 HTML 里内嵌了一份，和 `data/plugins.json` 是双份真实来源。
- **Desktop 安装**：`保险丝安装` 只复制 `dsh plugin --profile … add …` 命令；desktop profile 由 Electron 管理，CLI 管不了。用户会在这一步卡住。
- **Issue 表单**：写着判分/score，和「零主观打分」冲突（P0）。
- **dsh-market 文档**：`README` 仍写「PR #27619 等合并」，实际已合并；补充目录设置可以清理。
- **快照**：没有保留上限；manifest 没有哈希；复制失败会静默跳过，少于 5 个文件时 UI 只报「已回滚 N 个」。
- **规则少**：5 条规则 + 0 命中容易被误读为「安全」；需要更清楚地说明覆盖范围。
- **iframe 与主题**：页面有自己的明暗开关，不自动跟随 DSH 主题；也不跟随 locale。
- **可访问性**：卡片点击不是键盘可达；抽屉没有 dialog 语义、焦点环、Esc 关闭；关闭按钮只有 `×` 符号。
- **工程**：没有 CI、没有 `engines.dsh`；只有 7 个单测；HTML 是 433 KB 单文件；YAML 解析是手写的子集解析器；无 CHANGELOG/issue 模板之外的贡献指南。

## 我希望你重点回答的问题

1. 如果只能再改三件事，你会选哪三件？为什么？（请具体到问题、收益、风险）
2. 「六维识别」怎样才算对普通用户可信？ issue #1 这种 21/27 未分类的情况，信息架构该怎么改？
3. 「110 款已核验」和「上游 9000+ 条」应该怎样呈现与同步，才能既真实又不把用户淹没？
4. 这个插件的「证据门控诊断」应该再补哪些规则/数据才配得上这个名字？哪些东西它其实做不到、应该明说？
5. 从 DSH 插件规范看，iframe 页面应该怎么渐进迁到原生 UI？还是目前这样更划算？
6. v1.6 的合理范围是什么？哪些应该明确不做？

## 可以直接贴给评审 AI 的话

```text
请阅读本包里的 REVIEW_HANDOFF.md、OPTIMIZATION_NOTES.md、README.md，再按需看 src/host/index.js、src/client/index.html、src/client/panel.js、tests/souleval.test.mjs、data/ 和 rules/。

你是 DeepSeek Harness（DSH）插件 / 产品体验 / 工程质量的资深评审。这是 dsh-SoulEval v1.5.0 的源码快照（2027-01-02），已经上线 GitHub 与 dsh-market。请给一份严格但可执行的评审：

1. 先读文档与实现，找出「文档承诺 / 界面文案 / 实际实现」对不上的地方；
2. 给出 Top 3 最值得先做的改进（用户问题 + 为什么现在做 + 验收标准）；
3. 逐项指出 P0/P1 的 bug、体验断点、隐私/安全风险（附文件与行号/函数名）；
4. 对 issue #1（0.4.0-rc.1 上 21/27 未分类）给具体方案；
5. 评审「110 款已核验 / 实时同步 / 证据门控 / 零主观打分」这些卖点是否有夸大，应该怎么改文案或功能；
6. 给出 v1.6 的范围建议：做什么、不做什么、怎样测量效果。

请只给建议，不改代码、不安装、不重启、不上传任何数据。不要泛泛而谈；每条建议要能落到一个文件或一次验收。
```
