# 安全与开源前排查

排查日期：2026-12-27。范围：本仓库工作树（`git init` 前）；验证环境为 DSH 0.3.0-rc.5 的 desktop profile。

仓库已推送并公开：`https://github.com/WLXB-GC7/dsh-SoulEval`（GitHub API 返回 `private: false`、`license.spdx_id: MIT`，默认分支 `main`）。

## 结论

| 检查项 | 结果 |
|---|---|
| `.env` / `.env.*` / `*.pem` / `*.key` / 凭证文件 | 未发现；`.gitignore` 已排除 `.env*`、`*.pem`、`*.key`、`.dsh/credentials*`、`*.local.json` |
| API Key / Token / 私钥 | 正则扫描 0 命中（`ghp_`、`github_pat_`、`sk-…`、`Bearer …`、`PRIVATE KEY`、`api_key=` 等） |
| 本地绝对路径 | 仓库文本中 0 命中（没有盘符路径，也没有 `/Users/…`、`/home/…`） |
| 个人邮箱 | 仓库文本中 0 命中 |
| 聊天 / 会话日志 | 未包含 |
| 图片 EXIF 元数据 | 7 张内嵌 JPEG 的 EXIF 均为 0；只有 JFIF 信息，无作者、坐标、路径 |
| 依赖 / 构建脚本 | 无 npm 依赖、无 `postinstall` / `prepare`，不需要构建授权 |

经正则检查，仓库中出现的 `https://…` 只有公共上游目录源、`data/plugins.json` 的公开仓库链接，以及本仓库地址 `https://github.com/WLXB-GC7/dsh-SoulEval`。

## 提交身份

这台机器上的全局 Git 身份包含个人邮箱，**不要用它提交本仓库**。初始化时请给本仓库单独设置 GitHub noreply 身份（只写入 `.git/config`，不会进入工作树），例如：

```sh
git config user.name "<your-github-name>"
git config user.email "<your-github-name>@users.noreply.github.com"
```

排查时已用本地 noreply 身份完成首次提交。`.git/config` 不会进入版本历史；`git log` 的提交者信息不会暴露个人邮箱。

## 发布检查项

- [x] **立绘与角色署名**（2026-12-27 作者确认）：7 张立绘与「大肥鱼 / DeepSeek娘」角色形象由项目作者 WLXB-GC7 使用 AI 生成，可上传并随项目以 MIT 协议发布。README 的「立绘、角色与署名」已写明。
- [x] 界面徽章、灵魂名片默认 Markdown 与 README 模板已指向真实仓库 `https://github.com/WLXB-GC7/dsh-SoulEval`。
- [x] 本地 Git 提交身份为 `WLXB-GC7 <WLXB-GC7@users.noreply.github.com>`，与提供的 GitHub 用户名一致。
- [x] 推送后已核对 GitHub 仓库根目录：只有源码、规则、数据、测试与文档，没有 profile 备份、`.env` 或 `.credentials.yaml`。`license` 被 GitHub 识别为 MIT，提交作者显示为 WLXB-GC7。
- [ ] 完全退出并重开 DSH 的冷启动确认（本轮未执行，见 VERIFICATION.md）。

## 可复用的检查命令

在仓库根目录执行：

```sh
# 凭证 / 私钥 / Token 形状
git grep -nIE "(ghp_|github_pat_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9._-]{20,})"

# 盘符路径与用户目录（会有通用示例如 ~/.dsh，请人工看命中）
git grep -nIE "([A-Za-z]:\\\\|/Users/|/home/|\\\\\\\\[A-Za-z0-9._-]+\\\\share)"

# 邮箱
git grep -nIE "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"

# 不该进入版本库的文件
git ls-files | grep -Ei "(^|/)(\\.env|\\.npmrc|\\.credentials.*|.*\\.pem$|.*\\.key$|.*\\.log$|\\.DS_Store$)"
```

注意：正则只是第一道关。`data/plugins.json` 里有大量第三方仓库链接和作者名（公共信息），发布前请确认这些上游项目的许可与收录方式可以接受。

## 数据边界

- `/api/souleval/scan` 只读 `package.json` 与 `cordis.patch.yml`，返回名称、bundle 列表、disabled 覆盖与规则证据；**不返回** config 值、profile 绝对路径或依赖路径。
- `/api/souleval/fuse/backup` 只复制 5 个固定文件名到 profile 内的 `backup-souleval-*` 目录。快照留在本机 profile 内，不发送到网络。
- `/api/souleval/fuse/rollback` 只接受 profile 内的 `backup-souleval-*` 目录 id，拒绝 `../`；先校验 manifest 里的 `sha256`，再生成 `pre-rollback` 安全快照。
- 修改状态与规则评估的 POST 路由要求同源 `Origin`（没有 Origin 的非浏览器调用，例如本机测试，放行）；若带 `Sec-Fetch-Site`，只接受 `same-origin` / `none`。
- **信任边界**：本插件的路由本身不做账号登录鉴权，安全性依赖 DSH `webServer` 的鉴权与 loopback 绑定；请勿在没有外层保护的情况下把 DSH 服务暴露到公网。
- `/souleval/` 带 CSP：`default-src 'none'`，只允许内联脚本 / 样式与 `data:` / `blob:` 图片；`connect-src 'self'`；`frame-ancestors 'self'`。
- 同步只向配置里的公共目录 URL 发起请求，不携带 Cookie 或凭证；响应体有 16 MB 上限。
