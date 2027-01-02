# 接入与验证记录（2026-12-27）

环境：DSH **0.3.0-rc.5**，当前 profile 为 **desktop**（不是 web）；页面通过本机 DSH 的 Web 界面在 Electron 窗口中运行。

## 安装

- 用 DSH 的插件管理器 `install_bundle` 安装本目录（本地链接）：返回 `application: "applied"`、`warnings: []`。
- profile 的 `package.json` 增加 `dsh-souleval` 依赖与 `dsh.profile.bundles` 条目；Host 行 `include:souleval` 已挂载。
- Client 槽位：`sidebar.panellist` 出现 `souleval`（order 470，active），`main` 出现 key `souleval`（active），两边各一个，没有重复占位。
- 插件管理器元数据：英文 / 中文 title 与 description 可取到；提供自绘 `icon.svg`。

## 实测（通过真实窗口与真实 profile）

- 点击左侧栏 **SoulEval** 后，右侧主面板加载 `/souleval/`，界面正常显示，不是白屏。
- 首次只读扫描：`profile: desktop`，25 个已启用 bundle，27 个依赖；6 维数量为 2 / 3 / 1 / 6 / 4 / 4。
- 诊断页：检查 5 条规则，命中 0 条。可展开看到 5 条规则的证据；其中皮肤规则因检测到 `@smalltailqwq/dsh-client-ui-skin-deep-whale-manager` 而按 `unlessAny` 不触发。
- 目录同步：点「立即同步」经 `/api/souleval/sync` 成功，显示 `上游索引 9256 条（本地精选 110 款）`。超时回退路径由测试里的悬空 HTTP 服务覆盖（250ms 预算 → `local-snapshot`、110 款）。
- 快照：在「保险丝」抽屉点「创建新快照」，生成 `backup-souleval-…-manual`，5 个核心文件与清单均在磁盘上，计数从 1 变 2。
- 回滚（真实文件）：向 `pnpm-workspace.yaml` 追加一行测试注释 → 在抽屉里点该 manual 快照的「回滚」→ 确认系统弹窗。回滚后注释消失，文件哈希与快照内的副本一致；并自动生成 `backup-souleval-…-pre-rollback` 安全快照，计数变为 3。
- 重载：`plugin_manager set_plugin include:souleval enabled:true` 返回 `application: "applied"`。主面板回到会话（槽位被重建），再点左侧栏 **SoulEval**，页面重新加载并显示正常数据。该流程走的是插件卸载 / 重新加载同一路径。
- 冷组合检查：把 profile 核心文件与 `node_modules` 链接到临时 `DSH_HOME` 的另一个 profile 名，`dsh --profile … --dump-config` 退出码 0，输出包含 `id: souleval`、`name: dsh-souleval` 与 12000ms 同步配置。临时目录已删除。（同一次输出里另有 3 个既存 bundle 因版本不兼容被跳过，与 SoulEval 无关。）
- 窄窗口：把窗口改到 886px 与 654px（该应用的最小宽度附近）宽——首屏立绘改为上下堆叠，顶部按钮与标签换行，市场工具栏换行，未出现明显横向溢出或遮挡；之后已恢复原来的 1920×1020 窗口。
- 自动化测试：`node --test tests/souleval.test.mjs` → 7/7 通过（扫描、规则、目录匹配、同步成功 / 超时、备份 / 回滚、HTTP 路由、同源与越界防护）。

## 没有执行的部分

- **没有完全退出并重新启动 Electron 应用**：这会中断承载本次操作的 Host 进程与当前会话。已用上面的重载（同一插件注册路径）与独立进程的 `--dump-config` 组合检查作为替代。请在方便时彻底退出并重开 DSH 做最后的冷启动确认。
- 窗口截图只作为本次验证证据留在本机会话附件中，不进入仓库（截图包含本机 profile 内容）。
- 本地 profile 里还留有验证产生的快照（含安装前的 baseline）；它们位于 profile 目录，不在本仓库，也不会被打包。

## 2026-12-27 晚：署名确认、界面清理与图标重做

- 作者确认：7 张立绘为 AI 生成、可上传，随项目以 MIT 发布；项目名 **dsh-SoulEval**；GitHub 用户名 **WLXB-GC7**。README、LICENSE、SECURITY、package.json、locale 已同步；界面徽章与模板里的 `your-org` 全部换成 `https://github.com/WLXB-GC7/dsh-SoulEval`。
- 去掉页面左上角的 "SE" 方块；`<title>` 与页头改为 dsh-SoulEval；主视觉只保留「导出灵魂名片」。
- 用户界面清理：删除「GitHub 开源前敏感信息脱敏自检清单」「开源模板 / README」（含 README 模板、GIF 分镜、.gitignore 模板）；规则弹窗去掉 PR 片段生成器，只留规则查看与复制；去掉「真实 Host 路由」等内部用语；快照列表改成「手动快照 / 回滚前安全快照 / 首次安装前快照 / 安装前快照 · xxx」，原始 id 收进 tooltip。
- 图标改成「心形 + 对勾」：侧栏是 `currentColor` 线稿，bundle 图标是蓝渐变填充 + 白色对勾。此前试过的鱼、四格、罗盘都因太常见或容易与相邻入口混淆而弃用。
- 新增 `INSTALL_PROMPT.md`（把整份提示词交给 DSH 就能从零安装并验证）；README 增加「使用」与懒人安装说明。
- 重新加载后实测：左侧栏的新图标出现；点开后页面显示 `dsh-SoulEval v1.5` 且没有 SE 方块；保险丝抽屉不再出现开发检查清单，4 条快照显示为友好名称。`node --test` 仍为 7/7。
- 已推送到 GitHub：`https://github.com/WLXB-GC7/dsh-SoulEval`（public，`main`）。GitHub 实际用户名是带连字符的 **WLXB-GC7**（GitHub 不允许下划线；用 SSH 与 GitHub API 核实过），所以所有链接和 noreply 提交邮箱都按这个 handle 生成。API 确认 license 为 MIT，提交作者归到 WLXB-GC7。
- dsh-market 收录：市场目录来自 `awesome-dsh-plugin`，已经通过 fork 分支 `add-dsh-souleval` 提了 [PR #27619](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27619)（新增 `data/plugins/WLXB-GC7__dsh-SoulEval.yml`，category `market`，commit `f6fea30b`），仓库也补上了 `dsh-plugin` topic。PR 的 check 已通过、mergeable_state=clean；等维护者合并后，站点与 dsh-market 会自动收录（dshmarket README 说通常一天内生效）。
- 2026-12-28：为了在官方合并前就能在本机 dsh-market 搜到，新增单条补充目录 `dsh-market-catalog.json`（来源名 `dsh-SoulEval`），把它的 jsDelivr 地址加进本机 dsh-market 的 `userCatalogs`，重载 dshmarket。实测在 dsh-market 搜索框输入 `dsh-SoulEval`，能看到 `dsh-souleval` 卡片（已安装、v1.5.0、来源 `dsh-SoulEval`）。官方公开目录仍等 PR #27619 合并。
- `INSTALL_PROMPT.md` 升级为从零到完成的开箱流程：确认当前 profile → 下载 → 安装 → 验证扫描确实来自该用户已启用 bundles → 第一次诊断汇报 → 第一份基线快照 → 结束清单。文中还明确写了诊断只看当前 profile 的包名和启用状态证据，不读插件源码。

## 2027-01-02：合并后状态与评审包

- `awesome-dsh-plugin#27619` 已于 2026-12-28 19:58 UTC 合并，`data/plugins/WLXB-GC7__dsh-SoulEval.yml` 已存在；仓库同时有了 tag / Release `v1.5.0`。
- 仓库之后新增了 5 个提交（README 的 Release 入口、issue 模板）；本轮只写评审资料（`REVIEW_HANDOFF.md`、`OPTIMIZATION_NOTES.md`）并把 README 的 dsh-market 段落更新为「已收录」。
- 当前打开的 issue：[#1](https://github.com/WLXB-GC7/dsh-SoulEval/issues/1) —— DSH 0.4.0-rc.1 上 27 个启用 bundle 中 21 个「未分类」，六维只识别 2 项。本轮没有改业务逻辑；这条列在优化清单 P0。
- 本地验证环境仍是 DSH **0.3.0-rc.5** / desktop；0.4.0-rc.1 尚未在本机回归。

## 2027-01-02：v1.6 整改的离线验证

- `node --test tests/souleval.test.mjs` → **15/15 通过**（约 1s）。新增覆盖：`warnIfMissingAny` 正反例与大小写、嵌套 YAML / insert / flow 边界、`validateRulesDocument`、issue #1 fixture、目录 API、规则评估路由、响应体超限与坏 JSON、快照 `sha256` / manifest 校验 / 失败上报 / 保留策略、同源 `Sec-Fetch-Site`、页面无内嵌目录、实际规则库回归。
- 用 Playwright + 临时 profile 做了一轮离线 UI smoke（**未触碰正在运行的 DSH profile**）：分类覆盖条显示 `已归类 13 · 未分类 1 · 已忽略 1 / 15`，未分类抽屉可打开、ESC 可关闭；市场搜索 `dsh-mnemon` 有结果；打开「安装准备」显示 Desktop 引导且不自动创建快照，点「创建安装前快照」后才增加快照；名片勾选隐藏后不再出现插件名；浏览器无 pageerror。
- 用 `pnpm pack --dry-run` 确认文件清单，并生成 `dsh-souleval-1.6.0.tgz`（18 个文件，只含运行所需文件）；GitHub Actions 里用 `npm pack --dry-run` 做同一项检查。
- 没有对本地正在运行的 DSH 做重载、重启或冷启动验证；没有 DSH 0.4.0-rc.1 宿主可供回归，issue #1 只做了离线 fixture。
