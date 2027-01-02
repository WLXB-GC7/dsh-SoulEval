# dsh-SoulEval 优化建议

> **历史快照**：这份清单写于 v1.5.0；v1.6 整改已处理其中 P0/P1 的主要项，完成情况见 [CHANGELOG.md](CHANGELOG.md)。

日期：2027-01-02。基于当前 `main`（v1.5.0）与真实用户反馈。这里只列**值得做、做得到、能验证**的事，按优先级排。

## 先说结论

v1.5 是一个能跑、有鲜明卖点的插件：只读扫描当前 profile、六维识别、证据门控诊断、110 款目录、5 文件快照保险丝都确实工作。下一阶段最该做的不是加功能，而是**把已经说出去的承诺补扎实**：

1. 六维识别的覆盖要够，并且「未分类」要显眼；
2. 数据只留一份真源，「同步」要么是真的，要么改叫法；
3. Desktop 上点完「保险丝安装」之后不能让用户走进死路；
4. 文档、issue 表单与产品定位保持一致；
5. 再考虑 UX、可访问性和 iframe → 原生 UI。

## P0：先修

### 1. Issue 表单和「零主观打分」互相打架

`.github/ISSUE_TEMPLATE/1-bug.yml` 和 `config.yml`（2027-01-01 加入）通篇写着 "Wrong score"「判分」「为什么这个插件是 2 分不是 5 分」「Score you got vs expected」；但 README 第一句与整个界面都是 **零主观打分**，没有任何分数机制。

- 影响：新用户和贡献者会被直接误导；也会招来「为什么和 README 不一样」的 issue。
- 做法：把表单改回「六维识别 / 未分类 / 证据门控诊断 / 保险丝 / 面板」的说法，删掉 score 字段；如果真的要加评分，先改产品定位与 README，再另提 proposal。
- 验收：全仓库（除说明 "不是打分" 的句子）搜不到 `score` / `判分` / `得分` / `评分`；issue 表单字段与 UI 上的概念对得上。

### 2. 未分类的可见性 + 覆盖（用户 issue #1）

现在用户装了 27 个 bundle，其中 21 个「未分类」；六维里 4 个显示 0。页面只在总览显示 `2 项 / 3 项` 这种计数，未分类列表藏在维度抽屉里，**很容易被读成「这些维度我没装东西」**。DSH 0.4.0-rc.1 的环境上已有人反馈（issue #1）。

- 总览顶部加一行：`已识别 X / 未分类 Y / 共 Z`；有未分类时给一个显眼的「未分类 N 个 · 可能是暂未收录，不代表维度为 0」入口（点开列名字）。
- 维度卡为 0 且全局有未分类时显示提示，不要显示成「空」。
- 补 `data/dimension-hints.json`：issue 里列出的 `dsh-fish-memory`、`dsh-memory-evolve`、`dsh-bili-fish`、`dsh-speak-up`、`dsh-video-skin`、`dsh-plugin-wallpaper-engine`、`dsh-mobile-plugin`、`@tencent-connect/dsh-qqbot` 等至少先覆盖常见项。归类是提示，不是质量判断。
- 允许配置/外部 JSON 追加 hints（可选，但很实用）；补测试：构造带这些 bundle 的临时 profile，断言归类和 `unclassified` 数量。
- 验收：该 issue 中的 27 个 bundle 样本在最新版下未分类数明显下降；没有未分类时 UI 不显示多余提示。

### 3. 「Host 实时同步」目前只拿到了条数

`/api/souleval/sync` 会去抓远端索引（约 9000+ 条），失败回退本地 110 条；但前端只把「上游索引 9256 条」显示在右上角，**列表始终是内嵌的 110 条**，并不会变。卖点写的是 "Real-Time Host Sync"。

- 方案 A（小）：诚实改文案为「目录健康检查 / 上游计数」，不提「实时同步」；点击只验证上游可达性。
- 方案 B（推荐，但工作量大）：把上游条目规范化成统一 schema，进「公开目录」并明确标「未人工核验」；本地 110 条精选保持独立分组，不混在一起。需要处理去重（按 URL/包名）、字段缺失、超时缓存、版本号变化。
- 无论哪种方案，「110 款已核验」与「9256 条公开目录」都应该是两个可区分的概念，不能静默混成一个列表。
- 验收：点同步后要么列表真的变，要么明确只汇报可达性；测试覆盖成功、超时、坏 JSON。

### 4. 数据有重复真源，容易漂

`src/client/index.html` 里内嵌了 `const PLUGINS = [...]`（约 46 KB，110 条）与整套 `DIMS` 常量，同时仓库里也有 `data/plugins.json`、`data/dimension-hints.json`。目前 110 条是一致的，但改一处忘另一处就会漂。

- 加 `GET /api/souleval/catalog`（或把它放进 `scan` 响应）从 `data/plugins.json` 提供列表；前端只用接口数据，删除内嵌的 PLUGINS 字面量。
- 规则库已经在 `scan.ruleLibrary` 里下发了，做法是对的；把同一方式用到目录上。
- 验收：改 `data/plugins.json` 后刷新页面立即生效；HTML 体积下降约 46 KB；加一个「内嵌数据 == 文件数据」的测试（如果暂时不删内嵌）。

## P1：体验与可信度

### 5. Desktop 上「保险丝安装」之后是死路

「保险丝安装」按钮实际做的是：自动快照 → 显示一条 `dsh plugin --profile desktop add ...` 命令 → 复制。但在 DSH Desktop 里 profile 由 Electron 管理，CLI 管不了（此前实测 `dsh --profile desktop --dump-config` 直接被拒），README 自己也写了 desktop 要用「插件 → 添加插件」。

- 至少把桌面端的按钮文案改成「保险丝安装准备」并给出正确路径：插件 → 添加插件 → 填仓库地址；CLI 命令只在 web/CLI profile 显示。
- 或者直接调用 DSH 的插件管理能力做真·一键安装 + 重启提示（需要官方接口支持，且要带确认与自动回滚）。
- 验收：在 desktop 上从卡片到安装完成不需要用户自己猜「这个命令为什么不行」。

### 6. 快照保险丝还差一层「真的敢回滚」

目前已经实测可用：5 个文件都能快照、回滚能还原、回滚前会存 `pre-rollback`。还可以补：

- **保留策略**：`backup-souleval-*` 目录会无限增长；每次打开安装抽屉都会自动生成一个快照。加「保留最近 N 份 / 删除旧快照」或清理按钮。
- **完整性**：manifest 里加每个文件的 sha256；回滚前校验快照目录，回滚后校验写入结果。
- **部分失败**：`rollbackBackupFuse` 现在复制失败会静默跳过（`restored` 少文件），但 toast 只说「已回滚 N 个文件」；应该在少于 5 个文件时明确报错。
- **原子性**：先写临时文件再 rename；避免写到一半断电/文件锁。
- 验收：模拟文件锁 → UI 明确报失败；快照超过阈值会清理。

### 7. 规则的覆盖与「0 条命中」的语义

现在只有 5 条基于包名的规则。用户看到「命中 0 条」很容易理解成「我很安全」。

- 在诊断页写清楚：检查了 N 条规则、仅覆盖包名与启用状态、未覆盖的已启用插件有 M 个、**不是安全审计**。
- 规则文件补 JSON Schema / 字段说明（`requireAll`、`warnIfMissingAny`、`candidates`、`minMatchCount`、`unlessAny`、`confidence`、`source`），并在 README 里写怎么提规则 PR。
- 规则可以从 `data/plugins.json` 的 tags / priority 里借事实，但每条要能说出证据。
- 验收：schema 测试、坏规则会报错而不是静默忽略；「0 条命中」旁边能看到覆盖范围。

### 8. 可访问性 / 弹层语义

- `.dim-card` 是 `article` + click 委托，键盘 Tab 不到；加 `role="button"` 或换成按钮，并支持 Enter/Space。
- 抽屉没有 `role="dialog"` / `aria-modal` / focus trap；Esc 不能关（现在只有点 × 或遮罩）。
- 关闭按钮只有 `×` 字符，没有 `aria-label`；toast 没有 `role="status"` / `aria-live`。
- 补齐 focus-visible 样式、`prefers-reduced-motion`、图片 alt（立绘是装饰时 `alt=""`）。
- 验收：只用键盘能完成「打开 SoulEval → 看维度 → 打开抽屉 → 关闭」；用屏幕阅读器读得到动态结果。

### 9. iframe、主题与多语言

当前 host 注册 sidebar 入口后，主面板里是一个 iframe，里面是自带样式与明暗切换的单文件页面；它不继承 DSH 的主题 token / locale / 移动端适配。DSH 的插件 UI 指引也建议用原生 React slot。

- 长期：拆成 React 组件用 DSH 的 slot 与 `--dsw-alias-*` token；或至少通过 `postMessage` 同步 host 主题与语言。
- 当前在深色 DSH 中默认是亮色页面，会有明显割裂。
- 界面只有中文，但 `locale/en.json` 有英文元数据；英文用户看到入口后仍只有中文。
- 验收：切换 host 明暗时面板跟随；`document.documentElement.lang` 与 `ctx.locale` 一致。

### 10. 文案与隐私的边界

- 「脱敏灵魂名片」只去掉路径/Key，仍然会显示你装了哪些插件和 profile 名；对隐私敏感的人可能不想公开。考虑「隐藏插件明细 / 仅显示计数」的开关，分享前给一句提示。
- 「110 款已核验」的「核验」有时间戳吗？目录应该有 `verifiedAt` / `updatedAt`，README 说明核验标准，避免被理解为永久有效。
- `install` 文案里 `--profile web` 在 desktop 上不适用（同上）。

## P2：工程与分发

- **CI**：目前没有 GitHub Actions。加一个跑 `node --test` 的 workflow；再补 `npm pack --dry-run` / `npm pack` 的 file list 校验。
- **兼容矩阵**：README 只写验证了 DSH 0.3.0-rc.5；issue #1 来自 0.4.0-rc.1。补 `engines.dsh` 声明前先读官方文档，并在 CI/Release 清单里记录回归的 DSH 版本。
- **测试**：7 个 `node:test` 覆盖了扫描/规则/目录/同步/备份回滚/HTTP 路由。还可加：真实 HTTP + 认证下的端到端（如可隔离）、规则 schema、YAML 边界、快照失败路径、并发点击、目录数据一致性。
- **发 npm**：现在安装靠 GitHub 链接；`npm publish` 后 `dsh plugin add dsh-souleval` 更短、更稳定，也便于 dsh-market 显示 npm 版本。发之前检查 `package.json` 的 `files` 清单（`docs` 还没进去）。
- **打包/发布**：已有 v1.5.0 tag 与 Release，但没有附件；可补 `CHANGELOG.md`、release 说明、`npm pack` tarball 作为 release asset。
- **`src/client/index.html` 433 KB**：把 `<style>`、`<script>`、7 张 base64 立绘拆出来或走构建；保留「一个可离线运行的单文件产品」作为构建产物。
- **`src/host/index.js` 的 YAML 解析**：当前是手写的轻量解析，足够读 `cordis.patch.yml` 的 `id/name/disabled`，但遇到 block scalar、flow 风格、锚点等复杂 YAML 会漏字段。要么写清只支持这些字段、补边界测试；要么在 Host 侧用 DSH 自带的解析器（不引入新依赖）。
- **日志/可观测**：给 snapshots/scan/sync 加结构化日志（脱敏，不写路径）；出错时把原因告诉用户而不是只有 toast。
- ……
- **许可与数据**：立绘是作者用 AI 生成并确认可随 MIT 发布；`data/plugins.json` 含第三方仓库链接和作者名（公共信息）；README 已写明。可再补一份 sources 说明（收录时间、来源站点）。

## 如果只做三件事

1. 修 issue 表单的「打分」措辞 + 把「未分类」提到总览显眼位置（对应 issue #1）。
2. 让目录数据只有一个来源；「同步」要么真的更新列表，要么改文案。
3. 把这台 desktop 上的「保险丝安装」改成用户真的能走通的路径。

## 明确不建议做

- 不要为了「好玩」加主观评分、rank 或"人格分"——和当前定位冲突，也会稀释「证据门控」的信任。
- 不要在没做 schema/校验前把 9000+ 条未核验条目混进「已核验」目录。
- 不要在没有 UI 错误反馈和确认前做自动安装。
