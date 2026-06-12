<p align="center"><img src="build/icon.png" width="112" alt="Codelx" /></p>

# Codelx

专注**前端开发**的桌面 IDE Agent —— 开发需求 · 修复 Bug · UI 样式 · 性能优化。

灵感来源：Codex / Claude Code 的 Agent 循环、[everything-claude-code（ECC，Anthropic 黑客松冠军配置）](https://github.com/affaan-m/everything-claude-code) 的工程纪律、[DeepSeek-GUI](https://github.com/XingYu-Zhong/DeepSeek-GUI) 的桌面工作台形态。

## 功能

- **前端专属内置配置（ECC 蒸馏版）**：研究先行、最小化修改、禁止过度设计、改完必须验证。按任务类型加载不同剧本：
  - 开发需求：先摸清路由/状态/样式体系，复用现有约定，按增量实现
  - 修复 Bug：复现 → 定位根因（必须一句话说清）→ 最小修复 → 回归验证
  - UI 样式：先识别样式体系（Tailwind/CSS Modules/styled-components…），截图前后对比，兼顾响应式与可访问性
  - 性能优化：先录 trace 测量（LCP/CLS/INP/长任务），按测量数据排序优化，再测量证明收益
- **内置 Chrome DevTools**：通过官方 `chrome-devtools-mcp` 给模型真实浏览器控制权——导航、点击、截图、读控制台报错、录性能 trace，形成「改代码 → 浏览器验证」闭环（设置中开启，需要本机 Chrome + Node.js）
- **多协议模型接入**：Anthropic 协议 + OpenAI 兼容协议（OpenAI / DeepSeek / Kimi / Ollama / LM Studio / vLLM…）。填 Base URL + API Key，点「检测」自动识别协议并拉取模型列表
- **Token 优化**：
  - Anthropic：`cache_control` 三级缓存断点（工具表 / 系统提示词 / 对话末尾滚动断点），多轮循环前缀全部命中缓存（输入成本 -90%）
  - OpenAI 系：保持字节级稳定前缀，吃满自动前缀缓存（OpenAI / DeepSeek / vLLM APC），上报 `cached_tokens`
  - 系统提示词会话内字节稳定（任何易变信息只进 user 消息）；上下文超 70% 预算自动压缩为摘要；工具输出统一截断
  - UI 实时显示 token 用量与缓存命中率
- **自定义 MCP 服务器**：设置中添加任意 stdio MCP 服务器（一行启动命令），工具自动并入 Agent 工具集；内置 Playwright / Context7 / Fetch / Figma 一键预设，并直达 mcp.so、Smithery、MCP Market 等工具市场
- **自定义技能（Skill）**：用 Markdown 编写团队专属工作流剧本（如「写单测」「Vue2→Vue3 迁移」），保存后作为新任务卡片出现在首页，注入系统提示词驱动 Agent
- **数据隐私**：配置、会话记录、运行日志全部只存本机数据目录（设置内一键打开），唯一对外流量是发往你自己配置的模型 API；API Key 用 Electron safeStorage 加密落盘（Windows DPAPI / macOS Keychain），旧明文配置自动迁移；日志只记事件元数据（工具名/状态/token 数），不记代码与对话正文
- **安全**：工作区沙箱（拒绝越界路径）、三档权限（只读 / 写入需确认 / 全自动）
- **会话内 Diff 视图**：edit_file / write_file 的审批弹层和工具卡片都渲染 git 风格行级 diff（+/− 着色、未变更长段折叠、增删行统计）

## 使用

```bash
npm install
npm run dev        # 开发模式
npm run build      # 构建
npm run preview    # 运行构建产物
npm run dist       # 打包 Windows 安装程序（NSIS，输出到 release/）
```

首次使用：设置 → 添加模型提供商（Base URL + API Key → 检测 → 选模型）→ 首页选择项目目录与任务类型 → 开始会话。

国内网络已在 `.npmrc` 配置 Electron 镜像；若二进制下载失败，手动执行：

```powershell
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
node node_modules\electron\install.js
```

应用图标由 `scripts/gen-icon.mjs` 程序化生成（零依赖 SDF 渲染 + 手写 PNG/ICO 编码），修改后执行 `node scripts/gen-icon.mjs` 重新生成。

## 架构

```
src/
  shared/            # 跨进程共享类型 / 事件 reducer / API 契约
  main/              # Electron 主进程
    agent/
      loop.ts        # Agent 循环（缓存纪律、审批门控、轮次控制）
      compaction.ts  # 上下文压缩
      providers/     # anthropic.ts / openai.ts / detect.ts（协议探测）
      tools/         # fs / search / shell + 注册表
      mcp/chrome.ts  # chrome-devtools-mcp 桥接
      prompts/       # 系统提示词 + 任务类型剧本（ECC 蒸馏）
    ipc.ts store.ts  # IPC 与持久化（设置 / 会话）
  preload/           # contextBridge 类型安全桥
  renderer/          # React 工作台 UI（DeepSeek-GUI 风格）
```

## 注意

- API Key 加密存储在 `%APPDATA%/codelx/settings.json`（safeStorage 不可用的系统回退为明文）
- 浏览器工具首次启动会通过 `npx` 下载 `chrome-devtools-mcp`，需要网络
- 打包时 electron-builder 的辅助二进制（NSIS 等）若下载缓慢，设置环境变量
  `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`
