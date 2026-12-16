# 使用 Git 上传粤考 Studio 到 GitHub

项目仓库是 [EdithMay/yuekao-studio](https://github.com/EdithMay/yuekao-studio)，主分支为 `main`。本文后半部分的仓库创建与初始化步骤供首次发布到其他仓库时参考。

## 更新现有仓库

提交前用 `git status --short` 检查文件范围，再用 `git fetch origin` 核对远程分支是否有新改动。将远程改动合并到本地并解决冲突后，提交本次源码变更，运行 `git push origin main`。

发行 Windows 版本时，将标签指向对应源码提交，在 [Releases](https://github.com/EdithMay/yuekao-studio/releases) 附上生成的 `setup.exe`、便携 ZIP 和 `SHA256SUMS.txt`。构建方法见 [Windows 桌面版说明](Windows桌面版.md)。

公共仓库可读取不代表已取得你的仓库写入权限，首次推送仍需登录或使用已有凭据。

## 1. 创建一个空的 GitHub 仓库

打开 https://github.com/new ，Owner 选择 **EdithMay**。

- 仓库名可填写 `yuekao-studio`，也可自行修改。
- 描述可填写：`PDF 试卷导入、校对与本地机考模拟系统，支持行测、申论、重复练习与复盘。`
- Public / Private 按你的发布意图选择。
- **不要勾选创建 README、.gitignore 或添加其他 License**，这些文件本地已经有。

创建后复制仓库 HTTPS 地址。以下以本项目的 `https://github.com/EdithMay/yuekao-studio.git` 为例。

## 2. 初始化本地 Git

在 PowerShell 执行：

```powershell
Set-Location -LiteralPath 'A:\研究生材料\选调生\模拟机考'
git init -b main
```

本机已有提交身份。如希望本项目作者名称使用 GitHub 名称，可以仅在本仓库设置：

```powershell
git config user.name "EdithMay"
```

邮箱使用 GitHub 已验证邮箱，或 GitHub 设置中显示的准确 `noreply` 邮箱：

```powershell
git config user.email "你的 GitHub 提交邮箱"
```

不要原样执行邮箱占位内容；已有正确邮箱时无需修改。

## 3. 核对待上传清单

```powershell
git status --short
git add --dry-run .
```

当前 `.gitignore` 已默认排除：

| 文件 | 处理方式 |
| --- | --- |
| `.venv/`、`node_modules/` | 不上传；根据依赖清单重新安装 |
| `data/`、数据库、备份 ZIP | 不上传个人试卷、作答与运行数据 |
| `frontend/dist/` | 不上传；下载后构建 |
| `tmp/`、缓存、日志、`.env*` | 不上传临时文件、机器配置和密钥 |
| PDF、`答案/` | 不随代码默认分发原始试题与答案 |
| `机考系统截图/`、`项目页面展示说明/` | 不重复上传原始素材；展示图使用 `docs/images/` |

主要上传代码、脚本、依赖清单、测试、README、文档、版权文件和整理后的展示截图。

可查看实际匹配的忽略规则：

```powershell
git check-ignore -v .venv frontend/node_modules data frontend/dist tmp '答案' '项目页面展示说明'
```

`.gitignore` 不会删除电脑上的文件，也不会自动移除已有 Git 历史中的文件。此项目当前尚未有提交历史。

## 4. 创建第一次提交

```powershell
git add .
git diff --cached --stat
git diff --cached --name-only
git commit -m "Initial commit: Yuekao Studio"
```

提交前确认没有数据库、原始 PDF、`.env` 或个人备份。`docs/images/` 必须随 README 一起提交，否则仓库页面的截图无法显示。

## 5. 绑定远程并推送

如果仓库名采用 `yuekao-studio`：

```powershell
git remote add origin https://github.com/EdithMay/yuekao-studio.git
git remote -v
git push -u origin main
```

其他仓库名请替换 URL。首次推送可能打开浏览器登录 GitHub，由 Git Credential Manager 完成认证。若终端明确要求认证密码，应使用 GitHub 支持的令牌等方式，不能使用账号登录密码；不要把令牌放到仓库文件或远程 URL 中。

成功后访问仓库主页，即可查看 README、展示截图和源码。上传代码不会自动部署完整系统。

## 6. 后续更新

```powershell
git status --short
git add .
git diff --cached --stat
git commit -m "Update Yuekao Studio"
git push
```

## 常见问题

**remote origin already exists**：先看 `git remote -v`，确认需要换地址后使用：

```powershell
git remote set-url origin https://github.com/EdithMay/yuekao-studio.git
```

**Repository not found**：核对仓库是否创建、Owner、仓库名和当前登录账号权限。

**Authentication failed / 403**：检查 Git Credential Manager 登录账号；使用令牌时检查是否授予目标仓库代码写入权限。

**rejected / fetch first / non-fast-forward**：远程已有本地没有的提交。先 `git fetch origin` 查看差异后再合并，不要直接强制推送覆盖历史。首次创建空仓库可避免这个情况。

**网络超时**：用下面的只读命令检查 Git HTTPS 连通性，检查本机网络或已有代理后重试，不要关闭证书验证。

```powershell
git ls-remote https://github.com/git/git.git HEAD
```

## 仓库创建后补充链接

- `frontend/src/ownership.ts` → `repositoryUrl`。
- `backend/ownership.py` → `REPOSITORY_URL`。
- `COPYRIGHT.md` 和 `LICENSE` → 项目仓库地址占位。

保留 EdithMay 的署名及所有权声明。当前没有采用 MIT、Apache 等开源许可，不需要在 GitHub 创建仓库时替换许可证。

## 官方参考

- [添加本地代码到 GitHub](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)
- [Git Credential Manager](https://docs.github.com/en/get-started/git-basics/caching-your-github-credentials-in-git)
- [个人访问令牌](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
