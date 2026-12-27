# dsh-SoulEval：让 DSH 自动安装的提示词

把本文件整份交给 DSH（或直接复制下面「提示词正文」）。DSH 会按提示检查 profile、下载仓库、安装并验证；不需要用户手动改 `package.json` 或 `cordis.patch.yml`。

适用版本：DSH 0.3.0-rc.5 已验证。桌面版是 desktop profile，Web 版是 web profile——只装到用户正在用的那一个，不要混装。

---

## 提示词正文

请帮我把 GitHub 仓库 `https://github.com/WLXB-GC7/dsh-SoulEval` 安装到你当前运行的 DeepSeek Harness 的**当前 profile**，并确认左侧栏的 **SoulEval** 面板可以使用。请按下面步骤做：

1. **确认现状**：先确认你所在的 DSH 版本与当前 profile（看 `DSH_PROFILE`，或从运行环境判断，不要猜）。只安装到当前这一个 profile；不要装到另一个 profile，也不要把 web 与 desktop 混装。读一下 DSH 的插件安装文档，确认 `plugin_manager` 工具的用法。
2. **下载仓库**：把 `https://github.com/WLXB-GC7/dsh-SoulEval` clone（或下载 zip 解压）到当前工作区下的 `dsh-SoulEval` 文件夹。不要改 profile 的 `package.json` 或 `cordis.patch.yml`。如果已经有同名目录，先看 `git remote -v` 与 `git status`，不要覆盖用户的改动。
3. **看包信息**：读仓库里的 `README.md` 与 `VERIFICATION.md`。这是纯 ESM 的 DSH bundle，没有 npm 依赖、没有构建脚本；`package.json` 的 `name` 是 `dsh-souleval`，侧栏显示名是 `SoulEval`。
4. **安装**：优先用 DSH 自带的 `plugin_manager` 工具，`action: install_bundle`，`target` 指向刚下载的本地目录（绝对路径）。看返回的 `application` 与 `warnings`：
   - `application: "applied"` 表示已热生效；
   - 其他状态按返回的 `nextStep` / `warnings` 处理；
   - 如果没有 `plugin_manager` 工具，不要假装安装成功：告诉用户打开 DSH 的 **插件 → 添加插件**，选择本地目录或填仓库地址，启用后刷新页面或重启 DSH。也可用 CLI `dsh plugin --profile <profile> add github:WLXB-GC7/dsh-SoulEval`（仅适合 CLI profile；desktop profile 由 Electron 管理，用插件页）。
5. **热重载（如需要）**：装完如果左侧栏还没有 SoulEval，用 `plugin_manager` 对 `include:souleval`（或插件列表里 `dsh-souleval` 对应的行）执行 `set_plugin`、`enabled: true` 触发重载；仍没有就请用户完全退出并重开 DSH。
6. **验证**：确认左侧栏出现 **SoulEval**；点击后右侧应显示 v1.5 页面，并自动出现「当前 profile：<profile>（只读）」的扫描结果、六个维度和「大肥鱼市场 110」。若页面空白或报错，先用 `cordis_inspect` 检查 `sidebar.panellist` 是否注册了 id `souleval`、`main` 是否有 key `souleval`；仍无法解决就请用户用插件管理器禁用或卸载 `dsh-souleval`，并如实报告卡在哪一步。
7. **边界**：只安装插件，不要上传或修改任何远程仓库，不要读取或上传 `.env`、凭证、Token、个人邮箱或对话日志。不要修改用户的全局 Git 配置。不要安装到多个 profile。
8. **收尾**：用简短的话告诉用户——装到了哪个 profile、是否验证通过、SoulEval 在哪里打开；再补一句：插件装好后可以导出脱敏灵魂名片，也可以在「保险丝」里查看或回滚 5 个核心配置文件的快照。

只做这次安装与验证，不要做额外的全盘扫描或无关修改。
