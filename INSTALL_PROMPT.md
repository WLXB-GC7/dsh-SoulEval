# dsh-SoulEval：从零到完成的开箱提示词

把整份文档发给 DSH（或把本文件当附件交给它）。它会安装插件、确认装到了**当前用户自己的 profile**、完成第一次扫描与第一份基线快照，并回报结果。不需要用户手改 `package.json` 或 `cordis.patch.yml`。

已验证：DSH 0.3.0-rc.5（desktop profile）。web profile 的结构相同，但不要混装到两个 profile。

---

## 给 DSH 的提示词

请执行下面的任务：把 GitHub 仓库 `https://github.com/WLXB-GC7/dsh-SoulEval` 安装到你当前运行的 DeepSeek Harness 的**当前 profile**，完成第一次扫描、第一份基线快照，并把结果告诉用户。请实际执行，不要在只给了操作说明时就停下；只有确实需要用户点击的步骤，才请用户操作并在之后继续。

### 1. 先确认环境和边界

- 查当前 DSH 版本与当前 profile（看 `DSH_PROFILE`，或从运行环境判断，不要猜）。只装当前这一个 profile；不要把 web 与 desktop 混装，也不要去改另一个 profile。
- 如果当前 DSH 低于 `0.3.0-rc.5` 或不能确认兼容（没有 `webServer` / `plugin_manager` 等必要能力），先停下来说明，不要强改 profile。0.4.0-rc.1 上可以加载，但有未分类覆盖度反馈（issue #1）；装完后把未分类数量如实报给用户。
- 只安装插件。不要推送/修改远程仓库；不要读取或上传 `.env`、凭证、Token、个人邮箱、聊天或会话原文；不要改用户的全局 Git 配置。

### 2. 下载并读仓库

- 把仓库 clone（或下载 zip 解压）到当前工作区下的 `dsh-SoulEval` 文件夹。若已经有同名目录：先看 `git remote -v` 与 `git status`，不要覆盖用户改动；必要时换个临时目录。
- 读 `README.md` 与 `VERIFICATION.md`。这是纯 ESM 的 DSH bundle，没有 npm 依赖、没有构建脚本；`package.json` 的 `name` 是 `dsh-souleval`，侧栏显示名是 `SoulEval`。

### 3. 安装

- 优先用 DSH 自带的 `plugin_manager`：`action: install_bundle`，`target` 指向刚下载的本地目录（绝对路径）。看返回的 `application` 与 `warnings`：`application: "applied"` 表示成功；其他状态按 `nextStep` / `warnings` 处理。
- 如果装完左侧栏还没有 **SoulEval**：用 `plugin_manager` 对 `include:souleval`（或 `dsh-souleval` 对应的行）执行 `set_plugin`、`enabled: true` 触发热重载；仍没有就请用户完全退出并重开 DSH。
- 如果没有 `plugin_manager` 工具，不要假装安装成功：请用户打开 DSH 的 **插件 → 添加插件**，选择本地目录或填 `https://github.com/WLXB-GC7/dsh-SoulEval`，启用后刷新页面 / 重启 DSH。CLI 的 `dsh plugin --profile <profile> add github:WLXB-GC7/dsh-SoulEval` 只适合 CLI profile；desktop profile 用插件页。不要手改 profile 的 `package.json` 或 `cordis.patch.yml`。

### 4. 验证“装到的是这位用户自己的鱼”

- 确认左侧栏出现 **SoulEval**；点开后页面标题是 `dsh-SoulEval`，第一次打开会自动做一次**只读**扫描。
- 看「当前 profile：<profile>（只读）」：这里的 profile 必须和第 1 步一致。
- 六个维度的「N 项」必须来自**该用户当前已启用的 bundles**（`package.json` 的 `dsh.profile.bundles`，并考虑 `cordis.patch.yml` 的 disabled 覆盖）——不是固定数字或示例数据。对方启用得少、有 0 项或有「未分类」都正常；**未分类不代表对应维度为空**，看总览的「分类覆盖」条里有多少个。
- 确认「大肥鱼市场」标签显示 110 款插件。
- 如果页面空白或报错：先用 `cordis_inspect`（若可用）检查 `sidebar.panellist` 有 id `souleval`、`main` 有 key `souleval`；仍不行就请用户在插件管理器里禁用 / 卸载包名 `dsh-souleval`（显示名 dsh-SoulEval），并如实报告卡在哪一步。

### 5. 第一次诊断（只报告证据）

- 打开「诊断与平替」，报告**当前 profile** 命中了哪些规则：逐条读页面上的触发证据、处理建议和来源；没有命中就说「已检查全部规则，当前 0 条命中」，也可以展开「证据门控：全部 N 条规则检查结果」。
- 规则在 `rules/souleval-rules.json`：例如 `dsh-plugin-update` 弃用提醒、`dsh-safe-delete` 已归档、`dsh-bili-whale` 没配账本 / 预算插件、主记忆引擎互斥、语音链路重叠、多皮肤需要管理器。
- 说明清楚它的边界：只根据当前 profile 的**包名与启用状态**做证据门控的静态诊断，不读插件源码，不跑运行时测试；没命中不等于插件绝对安全，不在规则里的插件也不会被乱下结论。
- 如果有「未分类」的 bundle，把名字报给用户：它们只是没被六维提示表识别，不是错误。

### 6. 第一份基线快照

- 打开顶部「保险丝」→「创建新快照」，得到一份 5 文件基线快照（`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`cordis.yml`、`cordis.patch.yml`），方便以后换插件出问题时回滚。确认列表里出现这份快照。
- 如果你没有界面操作能力，就请用户在 SoulEval 页面点「保险丝 → 创建新快照」，等用户确认后再继续。
- 不要把快照目录或 profile 的绝对路径发到任何远程地方。

### 7. 结束报告（给用户看）

用简短清单告诉用户：

- 装到了哪个 profile、是否安装并验证成功；
- 六个维度各识别到多少，有没有「未分类」；
- 当前命中的诊断（或 0 条命中；说明一共检查了几条规则）；
- 第一份基线快照是否已创建；
- 入口和用法：左侧栏 **SoulEval** → 总览 / 大肥鱼市场 / 诊断与平替；市场里点「安装准备」后先按「创建安装前快照」，Desktop 用「插件 → 添加插件」粘贴仓库地址（Web / CLI 才用命令），装完记得重启 DSH；顶部「保险丝」能看快照、回滚；「导出灵魂名片」可导出 PNG / SVG，分享前可勾选隐藏插件名与 profile 名。
- 如果安装失败：说明失败在哪一步、有没有卸载或回滚，不要把失败说成成功。

只做这次安装、验证和首次开箱，不要做无关的全盘扫描或额外修改。

---

## 给普通用户的一句话

把整份文档交给你的 DSH，它会帮你装好 dsh-SoulEval 并告诉你结果；之后点左侧栏的 **SoulEval** 就能用。只在 GitHub 下载 ZIP 不算安装。
