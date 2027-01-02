# dsh-SoulEval · DeepSeek Harness 灵魂测评与安全换装市场

> 零主观打分 · 证据门控诊断 · 换装前先开保险丝
>
> 📦 最新已发布 [v1.5.0](https://github.com/WLXB-GC7/dsh-SoulEval/releases) · 当前分支准备 **v1.6.0**（见 [CHANGELOG.md](CHANGELOG.md)，待发布）

dsh-SoulEval 是 DeepSeek Harness（DSH）的原生 bundle 插件：启用后左侧栏出现 **SoulEval** 入口，点击后在右侧主面板打开 SoulEval v1.6 页面。它只读扫描当前 DSH profile 的 `package.json` 与 `cordis.patch.yml`，把已启用的 bundles 归入六个维度，并用独立规则库给出带证据的诊断。

已验证基线：DSH **0.3.0-rc.5** 的 **desktop** profile（v1.5 接入）。v1.6 的改动由 `node:test` 与 Playwright 临时 profile 离线 smoke 验证，详见 [VERIFICATION.md](VERIFICATION.md)；0.4.0-rc.1 的真实宿主回归还没做。

仓库：`https://github.com/WLXB-GC7/dsh-SoulEval`（npm 包名与 DSH 包 ID 仍是小写的 `dsh-souleval`）。

## 功能

- **六维自动识别**：长期记忆 / 人格与心智 / 护栏与账本 / 自主与节律 / 感官与通道 / 形象与界面。先按 `data/plugins.json` 的 `dim` 匹配，本地或新插件再按 `data/dimension-hints.json` 的包名提示归类；两者都没命中的列为「未分类」并显眼提示——**不代表该维度为空**。总览会显示已归类 / 未分类 / 已忽略的统计。
- **证据门控诊断**：规则放在 `rules/souleval-rules.json`（字段说明见 `souleval-rules.schema.json`）。只有满足 `requireAll` / `minMatchCount` 这类可机读条件的规则才会触发；页面上也能展开看每条规则的未触发证据。规则只覆盖包名与启用状态，**不是安全审计**。v1.6 修了 `warnIfMissingAny` 的「任一即可」语义。
- **110 款人工精选插件目录**（`data/plugins.json`，收录截至 `2027-01-02`）：搜索、维度/优先级筛选、Web/桌面端适配提示、仓库链接。目录由 Host 的 `/api/souleval/catalog` 下发，单文件界面不再内嵌一份重复数据。
- **5 套养鱼配方**：轻装省钱流、全感官陪伴流、高定视觉流、工程效率流、本地隐私流；可导出 / 导入只含插件名的配方码。
- **上游目录状态检查**：`GET /api/souleval/sync` 在 Node Host 检查上游索引可达性与条数（总超时 12 秒，响应体上限 16 MB）；**它不会改本地 110 款精选列表**。上游超时不影响本地目录。
- **5 文件快照保险丝**：把 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`cordis.yml`、`cordis.patch.yml` 存进 profile 下的 `backup-souleval-*` 目录；manifest 带每个文件的 `sha256`，回滚先校验再自动存一份 `pre-rollback` 快照；失败会明确上报，快照保留最近 20 份。打开安装准备抽屉不再自动写快照，需要点击「创建安装前快照」。
- **灵魂名片**：导出 PNG / SVG，只有六个维度计数、插件名与 profile 名，不含路径、Key、Token 或对话原文；分享前可勾选隐藏插件名与 profile 名。
- **双向 README 徽章**：生成可贴到插件仓库的 Markdown / HTML 徽章，指向本仓库。

## 安装

开发和验证版本：DSH 0.3.0-rc.5。没有原生依赖，也不需要构建步骤。

**在 DSH 里安装（desktop 用户）**

1. 打开 **插件 → 添加插件**。
2. 选本地文件夹（本目录），或填 GitHub 仓库地址。
3. 确认出现 `dsh-souleval` 并启用；安装结果应为 `applied`，否则重启 DSH。
4. 左侧栏出现 **SoulEval**。点开后第一次会只读扫描当前 profile。

**命令行（web 或其他 CLI profile）**

```sh
dsh plugin --profile <profile> add github:WLXB-GC7/dsh-SoulEval
```

desktop profile 由 Electron 应用管理，请在 DSH 的插件页里安装；不要把 web 与 desktop 的 profile 混装。

**懒人方式：把提示词交给 DSH**

把 [INSTALL_PROMPT.md](INSTALL_PROMPT.md) 整份发给 DSH。它会确认当前 profile、下载仓库、调用 DSH 的安装工具、验证左侧栏入口，并带做第一次扫描、第一份基线快照和结果汇报——从零到完成都不用用户手改 profile 文件。下载 ZIP 只是拿到源码，**不算安装**，还需要上面这一步（或让 DSH 代做）。

**配置（`cordis.patch.yml` 的 `souleval` 行）**

| 配置 | 默认 | 说明 |
|---|---|---|
| `catalogSources` | 两个公共目录 URL | Host 按顺序尝试 |
| `syncTimeoutMs` | `12000` | 一次同步（所有源共享）的总超时，单位毫秒；超时回退本地目录 |

上游目录解压后约 8 MB：4.5 秒的预算在普通网络下会稳定超时，所以默认调到 12 秒。网络更慢可以继续调大；也可以完全靠本地 110 款目录工作。

## 使用

装好后点左侧栏的 **SoulEval**：

1. **总览**：自动只读扫描当前 profile，列出六个维度的已启用插件；点维度卡片可以看具体是哪些 bundle。
2. **大肥鱼市场**：搜索 / 筛选 110 款插件与 5 套养鱼配方。点「安装准备」先手动创建安装前快照；Desktop 按「插件 → 添加插件」粘贴仓库地址，Web / CLI 才使用复制的命令。若装完有问题，在「保险丝」抽屉里对这份快照点「回滚」。
3. **诊断与平替**：看命中的诊断与证据。没有命中时也可以展开，查看每条规则为什么没有触发。
4. **保险丝（顶部按钮）**：查看已保存的 5 文件快照，手动创建快照，或一键回滚（回滚前会自动再存一份安全快照）。
5. **导出灵魂名片**：生成可分享的 PNG / SVG；默认只含六维计数、插件名与 profile 名，不含路径、API Key 或对话原文。可勾选「隐藏插件名与 profile 名」。市场卡片里的「徽章」可以给插件作者生成 README 徽章。

## 在 dsh-market 里搜到

dsh-market 的公开目录来自 `awesome-dsh-plugin`。收录 PR：[awesome-dsh-plugin#27619](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27619) 已于 2026-12-28 合并；在 dsh-market 里搜 `dsh-SoulEval` 即可。若搜不到，先刷新或重开 dsh-market（可能是旧缓存）。

`dsh-market-catalog.json` 是合并前用来提前搜到的补充目录；现在已不需要。如果你在 dsh-market 的目录源里加过它，可以删掉。

## 路由

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/souleval/` | 返回 `src/client/index.html`（带 CSP，只允许同源 iframe 嵌入） |
| GET | `/api/souleval/catalog` | 返回 `data/plugins.json` 的插件与元数据（单真源） |
| GET | `/api/souleval/sync` | 检查上游目录可达性与条数，不改本地列表；`?source=` 只接受 `catalogSources` 中的来源 |
| GET | `/api/souleval/scan` | 只读扫描当前 profile 的 `package.json` 与 `cordis.patch.yml` |
| POST | `/api/souleval/rules/evaluate` | 用规则库只读评估传入的 bundle 名称（用于导入配方校验） |
| POST | `/api/souleval/fuse/backup` | 调用 `createBackupFuse(profileDir, label)`，返回 `snapshot` 与最新快照列表 |
| POST | `/api/souleval/fuse/rollback` | 校验快照 id 位于 profile 的 `backup-souleval-*` 内，校验 manifest 哈希后先生成 `pre-rollback` 快照，再调用 `rollbackBackupFuse()`；部分失败返回 500 与失败文件列表 |

`scan` 返回 profile 名与来源、已启用 bundles、六维归类、未分类/已忽略、分类统计、规则命中与检查证据、规则校验问题、快照列表与规则原文。**不返回任何 config 值或绝对路径**。POST 路由要求同源 Origin；存在 `Sec-Fetch-Site` 时也必须是 `same-origin` / `none`；越界快照 id 和未知来源会被拒绝。

## 开发

```sh
node --test tests/souleval.test.mjs
```

- Host：`src/host/index.js`（ESM，只用 Node 内置模块，注入 `webServer` 服务）
- Client 入口：`src/client/panel.js`（注册左侧栏图标与 main 面板的 iframe）
- 界面：`src/client/index.html`（单文件，内嵌样式、脚本与 7 张立绘）
- 数据：`data/plugins.json`（110 款）、`data/dimension-hints.json`
- 规则：`rules/souleval-rules.json`（schema：`rules/souleval-rules.schema.json`）

接入与实测记录见 [VERIFICATION.md](VERIFICATION.md)。

## 历史评审资料（v1.5）

- [REVIEW_HANDOFF.md](REVIEW_HANDOFF.md)：给外部评审（人/AI）的入口、架构速读、已验证范围、已知问题与可复制提示词。
- [OPTIMIZATION_NOTES.md](OPTIMIZATION_NOTES.md)：按 P0 / P1 / P2 排的优化建议。

## 隐私与开源前检查

- 扫描只读；不读对话日志，不读凭证文件。
- `.gitignore` 排除了 `.env*`、`*.pem`、`*.key`、`*.log`、`node_modules/`、`backup-*/`、`*.local.json` 等。
- 不要把安装后 DSH profile 里的 `link:` 绝对路径带进仓库；它在 profile 里，不在本仓库里。
- 排查记录与可复用的检查命令见 [SECURITY.md](SECURITY.md)。

## 立绘、角色与署名

`src/client/index.html` 内嵌的 **7 张立绘**与「大肥鱼 / DeepSeek娘」角色形象由项目作者（WLXB-GC7）使用 AI 生成。作者已确认可以上传，并随本项目以 **MIT** 协议一同发布。

角色名、作品名与「DeepSeek」等名称仅用于说明兼容目标与用户群体，不代表官方背书。

## License

- 代码、立绘与角色形象：MIT，见 [LICENSE](LICENSE)。
