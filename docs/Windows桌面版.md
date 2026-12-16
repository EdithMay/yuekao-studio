# Windows 桌面版与安装包

Copyright © 2026 EdithMay. All rights reserved.

## 给使用者

获取 `YuekaoStudio-0.1.2-windows-x64-setup.exe`，双击并按向导安装，然后从桌面或开始菜单打开 **粤考 Studio**。支持 Windows 10（1809 及以上）与 Windows 11 的 x64 电脑。

安装包内含前端、Python 运行时和后端依赖，使用者不需要安装 Python、Node.js 或 Git。安装到当前用户目录，无需管理员权限。缺少 Microsoft Edge WebView2 Runtime 时，向导会调用包内的 Microsoft 官方引导程序联网安装；已有该运行时的电脑不需要这一步。

安装后是独立窗口。窗口顶部的 **应用** 菜单可以打开数据目录、日志目录和使用说明，关闭窗口会同时停止本次桌面版的本地服务。服务只监听 `127.0.0.1`，不对局域网开放。

发行包是空白题库，使用者自行导入 PDF 和答案。扫描件的自动识别依赖本机 Windows 简体中文 OCR 能力；未安装该语言能力时仍可查看原文、框选裁剪和人工补录。

### 数据、升级与恢复

| 内容 | 位置 |
| --- | --- |
| 已导入的 PDF、题库、裁剪、作答记录 | `%LOCALAPPDATA%\EdithMay\YuekaoStudio\data` |
| 窗口内保存的字号等偏好 | `%LOCALAPPDATA%\EdithMay\YuekaoStudio\webview-profile` |
| 启动与运行日志 | `%LOCALAPPDATA%\EdithMay\YuekaoStudio\logs` |
| 默认安装位置 | `%LOCALAPPDATA%\Programs\YuekaoStudio` |

新版本安装到相同位置即可更新。安装程序和卸载程序都不删除上述个人数据目录。建议升级前从 **数据与设置** 导出备份。

从源码版迁移时，先关闭源码版服务和桌面版并备份两处数据，再把项目 `data/` 的全部内容复制到桌面版的 `data/`，保留内部目录结构。恢复导出的 ZIP 时也按此方法复制 ZIP 内 `data/` 的内容。

全真考试的截止时间不会因为关闭窗口而暂停，重新打开后仍按原规则恢复和处理超时。

### 便携包

也可使用 `YuekaoStudio-0.1.2-windows-x64-portable.zip`，完整解压后启动 `YuekaoStudio/YuekaoStudio.exe`。同目录的 `_internal/` 必须保留，不能只复制其中一个 exe。便携包使用相同的用户数据目录，电脑须已有 WebView2 Runtime。

当前构建未使用代码签名证书；Windows 可能显示未知发布者。文件属性中的产品名、公司名和版权均为粤考 Studio / EdithMay；这与操作系统验证发布者使用的数字签名属于不同信息。

## 给项目维护者

### 生成发行文件

打包使用 Windows x64、Python 3.12、Node.js 18 或以上。建议使用官方 CPython 的干净环境；构建脚本会创建独立的 `.venv-build/`，首次构建需要网络。根目录的 **打包Windows.cmd** 可以直接启动完整流程，也可在 PowerShell 执行：

```powershell
.\scripts\build_windows.ps1
```

流程为：安装锁定依赖 → 构建前端 → 生成图标、版本资源及第三方声明 → PyInstaller 目录包 → ZIP 便携包 → Inno Setup 安装包 → SHA256 清单。Inno Setup 6.7.4 来自其官方 GitHub Release，使用前核验 SHA256 和数字签名；WebView2 引导程序来自 Microsoft，使用前核验 Microsoft 数字签名。构建工具缓存于忽略提交的 `.build-tools/`。简体中文安装文案来自 Inno Setup 同版本源码中的社区翻译，保留原译者声明于 `desktop/locale/ChineseSimplified.isl`。

重复构建可复用已经安装的依赖；只有确定前端无需更新时才跳过前端构建：

```powershell
.\scripts\build_windows.ps1 -SkipDependencies
.\scripts\build_windows.ps1 -SkipDependencies -SkipFrontend
```

如仅需 ZIP 和目录包，可添加 `-PortableOnly`。首次构建不要跳过依赖或前端。

产物位于 `release/`：

```text
release/
├── YuekaoStudio-0.1.2-windows-x64-setup.exe
├── YuekaoStudio-0.1.2-windows-x64-portable.zip
├── SHA256SUMS.txt
└── YuekaoStudio/
    ├── YuekaoStudio.exe
    ├── _internal/
    ├── LICENSE
    ├── COPYRIGHT.md
    ├── THIRD_PARTY_NOTICES.md
    └── 使用说明.txt
```

版本号统一读取 `frontend/package.json`，影响 exe 文件属性和发行文件名。后端及界面版本字段如需升级也应同步维护。

### 打包涉及的代码

| 文件 | 用途 |
| --- | --- |
| `desktop/launcher.py` | 单实例、固定本机端口、启动 FastAPI、桌面窗口及服务退出 |
| `backend/runtime.py` | 区分打包资源目录、源码数据目录与桌面版用户数据目录 |
| `desktop/YuekaoStudio.spec` | 明确收集前端、OCR 脚本、运行依赖；不收集本地试卷及数据库 |
| `desktop/installer.iss` | 安装、快捷方式、运行时检查和卸载 |
| `scripts/prepare_desktop.py` | 原创图标、EdithMay 版权资源、第三方组件许可证 |
| `scripts/build_windows.ps1` | 构建、压缩、安装器编译和哈希清单 |
| `requirements-build-lock.txt` | 本次构建使用的完整 Python 依赖版本 |

桌面版直接启动 API，不调用源码启动脚本中的 `backend.seed`，因此不会自动读取项目中的真题与答案。源码版原有的数据目录和启动方式保留。

### 必要的发布检查

用隔离目录检查打包后的后端资源和原生依赖：

```powershell
$app = Start-Process .\release\YuekaoStudio\YuekaoStudio.exe -ArgumentList '--smoke-test --data-dir .build\release-check\data' -Wait -PassThru
$app.ExitCode
Get-Content .build\release-check\smoke-result.json
```

需要检查实际桌面窗口时，使用独立的空白目录运行 `--smoke-ui --data-dir .build\release-ui-check\data`。窗口加载后记录页面标题和内容，再自动退出。这两个检查不会访问默认用户数据。它们用于打包验证，并不代替在其他 Windows 电脑上的兼容性检查。

### 发布到 GitHub

源码按正常 Git 流程提交；`.gitignore` 已忽略虚拟环境、构建缓存、发行产物及个人数据。exe / ZIP 建议作为 GitHub **Releases** 的附件上传，不放进 Git 历史。发布时同时上传 `SHA256SUMS.txt`，将安装包设为普通使用者的推荐下载项。项目仓库地址仍由权利人填写。

发行包保留 EdithMay 的原创版权及产品所有权信息，并带有第三方组件许可证。PyMuPDF / MuPDF 采用 GNU AGPL v3 或 Artifex 商业许可，原创版权声明不替代其许可条件。原始试卷、参考答案及作答数据不在发行包内。

公开分发前应确认 PyMuPDF 的许可安排与项目当前“保留所有权利”的授权方式如何配合。本次打包保留原有项目声明，不替权利人变更项目许可证或购买商业许可。

## 本次构建记录（2026-12-11）

- 版本：0.1.0，Windows x64。安装包 36,219,477 字节（约 34.5 MiB），便携包 45,037,640 字节（约 43.0 MiB）。
- 在本机 Windows 11 完成实际安装、桌面窗口加载及卸载，三个过程均返回成功。使用隔离目录，并从子进程 PATH 中移除开发工具路径；窗口成功显示“备考工作台 · 粤考 Studio”。
- 打包后的前端、API、空白数据库、PDF 原生渲染、图像处理、WebView2 加载与 OCR 脚本资源检查通过。未做其他 Windows 机器或缺少 WebView2 时的现场安装检查。
- 卸载检查保留了应用目录之外的隔离用户数据；exe 文件属性中的公司名为 EdithMay，版权声明完整。
- ZIP 中未发现试卷 PDF、SQLite 数据库或个人原文、页面与裁剪目录；两份发行文件的 SHA256 与清单一致。
- 未执行全套业务回归测试。当前发行文件未作数字签名。
