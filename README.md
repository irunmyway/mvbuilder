# 帧律 FrameFlow

帧律是一款本地 MV 编辑器，支持音乐分析、素材编排、手工打点、时间线编辑、实时预览和视频导出。桌面应用由 Tauri、React、TypeScript 与 Python 引擎组成，媒体任务在本机处理。

## 功能

- 导入图片、GIF、视频和音乐，查看素材缩略图与音频波形。
- 分析音乐节拍并生成画面编排，可手工调整片段、打点和转场。
- 在时间线上拖动、分割、复制、删除片段，支持多选、撤销和重做。
- 预览时间线并导出视频，可设置画幅、分辨率、帧率、码率和编码。
- 将工程保存为 `.frameflow.json`，继续编辑已有项目。
- 可选连接本机 Ollama 视觉模型，为素材编排提供建议。模型需另行安装。

## 开发环境

需要 Node.js 22、Python 3.12、Rust，以及 Tauri 所需的系统依赖。Windows 还需要 Visual Studio C++ Build Tools 和 WebView2。

在仓库根目录安装并启动桌面应用：

```powershell
py -3.12 -m venv .dev/python
.\.dev\python\Scripts\python.exe -m pip install -e "./engine[test]"
npm ci
npm run desktop
```

开发环境位于 `.dev/`。运行脚本会自动使用此环境，也可设置 `MVBUILD_PYTHON` 指向其他已安装项目依赖的 Python。

## 测试与构建

```powershell
npm test
npm run test:python
npm run build
npm run check:rust
npm run release
```

`npm run dev` 启动浏览器演示。真实媒体导入、分析与导出需要桌面应用及本地引擎。`npm run release` 构建桌面程序与引擎，并将可运行文件暂存到 `releases/`。安装包可用 `npm run desktop:bundle` 构建。

## 项目结构

- `app/`：React 前端与 Tauri 桌面应用。
- `engine/`：Python 媒体分析、编排和渲染引擎及测试。
- `scripts/`：开发、引擎和桌面构建脚本。
- `docs/`：桌面版、AI 能力、技术方案和版本修复说明。

命令行引擎使用方法见 [引擎说明](engine/README.md)。桌面版功能和平台构建细节见 [桌面版说明](docs/桌面版.md)。本地 AI 接口与数据范围见 [AI 能力说明](docs/AI能力.md)。
