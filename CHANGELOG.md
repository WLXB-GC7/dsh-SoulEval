# 更新日志

## 1.6.0 — 2027-01-02（整改进度，尚未创建 GitHub Release）

按外部评审交接单（v1.5.0）完成的整改。**零主观打分**与只读扫描的边界不变。

### 修复

- Issue 表单不再出现「判分 / score / 得分」等与产品定位冲突的措辞。
- `warnIfMissingAny` 改为「任一搭配存在即满足」，修复此前实际按「全部缺失」判定的反转；规则匹配统一大小写不敏感。
- `parsePatchEntries` 不再把任意缩进的列表项当作 patch 行，`config:` 下的嵌套列表不会干扰 `disabled`；覆盖 `- insert:` 包装与 flow 列表边界。
- 新增 `dsh-safe-delete`（仓库已归档）规则；`dsh-plugin-update` 等弃用状态不再只靠一处硬编码。
- 快照回滚不再吞错：返回失败文件与错误码，部分失败时 HTTP 500；快照 manifest（schema 2）带每个文件的 `sha256` 与 bytes，回滚前先校验，损坏的快照不会触发新的安全快照。
- 快照写入改为临时文件 + rename；自动保留最近 20 份（API 调用时清理，保留正在回滚的目标与安全快照）；打开安装准备抽屉不再自动创建快照。
- 同步响应加 16 MB 流式上限；默认超时统一为 12 秒。
- 对 `Sec-Fetch-Site` 做同源约束；错误日志只打印错误码不打印 stack；HTML 中来自目录/规则的动态字段统一转义；外链只接受 https。
- `openDimDrawer` 用精确 id / name 匹配；未知 profile 不再被当作 desktop；首屏计数不再硬编码；初始 profile 来源有提示。

### 体验

- Issue #1：总览新增 `分类覆盖` 条（已归类 / 未分类 / 已忽略 / 总数）与「查看 N 个未分类」抽屉；维度为 0 且存在未分类时显示「暂未匹配」，不是「空」。
- 维度抽屉显示来源徽章（目录命中 / 名称提示）；未分类抽屉支持复制包名；补了经上游描述核实过的常用 fish 插件提示（并保留未命名的为未分类）。
- 插件目录改为 Host 单真源：新增 `GET /api/souleval/catalog`，删除 HTML 内嵌的 46 KB `PLUGINS` 字面量；页面启动时异步加载目录。
- 「立即同步」改为诚实的「检查上游目录状态」：只显示上游可达性与计数，明确说明不会改变本地 110 款人工精选目录。
- 「保险丝安装」→「安装准备」：Desktop 默认引导「插件 → 添加插件」并复制仓库地址，CLI 命令折叠并注明只适用于 Web / CLI；不再一打开就自动写快照，改为按需点击。
- 导入配方走 `POST /api/souleval/rules/evaluate`，真的按规则库校验冲突；桌面端也提示不要用 CLI 命令安装。
- 灵魂名片可勾选「隐藏插件名与 profile 名」；「保险丝已就绪」只在确实有快照时显示；README 徽章去掉写死的 `6/6 Layers Checked`。
- 可访问性：关闭按钮有 `aria-label`；弹层有 `dialog` 语义、焦点圈定、ESC 关闭与焦点回归；维度卡片可键盘打开；toast 为 live region；补 `:focus-visible` 与 `prefers-reduced-motion`；ObjectURL 用后释放。
- 「3 级透明」等未落地的卖点文案删掉，改为「非安全审计」的覆盖边界说明；目录描述改为「人工精选（收录截至 2027-01-02）」。

### 工程

- `rules/souleval-rules.schema.json`；`validateRulesDocument()` 把坏规则/重复 id 显式报在 `ruleProblems` 并在诊断页提示。
- 新增 GitHub Actions：`npm test` + `npm pack --dry-run`。
- 测试从 7 条扩到 15 条，覆盖规则语义、大小写、YAML 嵌套、issue #1 fixture、目录 API、规则评估路由、响应超限/坏 JSON、快照哈希/校验/失败/保留、同源检查与页面无内嵌目录。
- `engines.dsh: >=0.3.0-rc.5`；包版本升到 1.6.0。npm 包不再包含历史评审文档、过时的补充目录与旧交接。
- 更新 README / SECURITY / VERIFICATION / locale / 历史文档标注。

### 已知未完成 / 边界

- 本机运行环境仍是 DSH 0.3.0-rc.5；0.4.0-rc.1 的 issue #1 用 issue 提供的 bundle 名称做了离线 fixture 回归，**尚未**在 0.4.0-rc.1 宿主里做端到端冷启动验证。
- 没有把 iframe 全量重写成 React slot（按评审建议 v1.6 不做）。
- 没有把上游 9000+ 条未人工核验目录混入精选目录；仅检查上游可达性。
