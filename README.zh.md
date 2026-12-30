# @ai-zen/desktop

AI-Zen 桌面端 —— 多工作空间、多会话并存的 AI 工作台（Electron + Vue 3 + Element Plus），按 AI-Zen 2.0 的宿主标准（`@ai-zen/agents-sdk` / `@ai-zen/agents-host`）重写。

> AI Agent / 开发者接手前请先读 [AGENTS.md](./AGENTS.md)（协作原则、2.0 架构、启动调试与常见坑）。英文文档：[README.md](./README.md)。

## 架构

| 层 | 技术 |
|----|------|
| 主进程 | Electron 43（Node 24）+ TypeScript + rolldown 打包（ESM） |
| 渲染进程 | Vue 3 + Vite + Pinia + Element Plus |
| 流式 Markdown | markdown-it + highlight.js（按需注册语言，同步渲染） |
| 宿主 | `@ai-zen/agents-host` 2.0（构建时打包为 `dist/host.mjs`，主进程按需拉起） |
| 客户端连接 | `@ai-zen/agents-sdk/server-client`（`connectHost`、`ensureHost`、`localHostOf`、`localToken`）+ tRPC 路由与订阅 |

桌面端不再保存业务数据：工作区、会话、消息、助手定义、模型目录、设置、MCP、插件与凭据全部在 2.0 宿主的 `<数据根>/v2/` 下。桌面端唯一写入本地的文件是 `<数据根>/desktop/connection.json`（权限 `0600`、原子写）。

```
desktop/
├── packages/
│   ├── main/     Electron 壳、连接状态机、tRPC 桥
│   ├── render/   Vue 3 界面（连接、对话、配置中心）
│   └── shared/   IPC 契约类型与地址归一化（纯类型/纯函数，零运行时依赖）
├── scripts/dev.mjs
└── AGENTS.md
```

### 主进程

- `src/server/hostLayer.ts`：基于 `@ai-zen/agents-sdk/server-client` 的一层连接。
  - 本地：`ensureHost` + 发现文件 `<数据根>/v2/run/host.json` + 本机令牌 `<数据根>/v2/run/token`。
  - 远程：显式地址 + 凭证（回环地址可回落本机令牌）；只连、不拉起本机宿主。
  - 通过 tRPC 客户端做通用过程调用与订阅；检测断线后重连。
- `src/connection/settings.ts`：读写与校验 `<数据根>/desktop/connection.json`
  （`{ "mode": "local" }` 或 `{ "mode": "remote", "url": "...", "token"?: "..." }`）；读不出来 = 没配过。
- `src/connection/controller.ts`：`unset` / `connecting` / `ready` / `error` 状态机，有限重试（1s / 2s / 5s，最多 3 次），每次尝试整层重建。
- `src/app.ts` / `src/preload.ts`：窗口/菜单、五条连接通道（`connection:get/save/test/state/reconnect`）、通用宿主桥（`host:invoke`、`host:subscribe`、`host:unsubscribe`，推送通道 `host:event`）、目录选择与窗口控制。

### 渲染进程

- `src/apis/host.ts` + `src/apis/index.ts`：宿主桥的类型化封装；每个业务调用都是 2.0 的 tRPC 路由或订阅（`session.*`、`workspace.*`、`agents.*`、`settings.*`、`models.*`、`mcp.*`、`userPlugins.*`、`credentials.*`、`handoff.*`、`form.*`、`notice.*`）。
- `src/lib/sessionMirror.ts`：`session.open` 与 `session.update` 帧的投影（消息、流式、队列、表单、通知、异步任务、闸、交接、会话行）。
- `src/lib/sessionClient.ts`：会话生命周期（打开、订阅、`session-missing` 时唤醒、在场、重连、变更调用）。
- `src/lib/status.ts`：消息正文合并、阶段行、模型/思考档/用量/速率状态、速率计量、会话名称。
- `src/stores/`：连接、界面选项与配置、工作区、会话列表（`session.watch`）、当前对话。
- `src/views/`：setup（首启）、status（连接状态）、guide（首个工作空间）、main（侧栏 + 对话面板：表单/排队区/闸/通知/状态条/异步任务行）、settings（连接 + 通用/模型/助手/MCP/插件/凭据配置中心）。

## 开发（Windows 真机）

```bash
pnpm dev
```

组合 `vite`（渲染热更新）、`rolldown --watch`（主进程编译）、`nodemon`（重启 Electron）与带 `--remote-debugging-port=9222` 的 Electron；渲染页面加载 `http://localhost:5173`。

数据根：优先 `AI_ZEN_DIR`，否则 `~/.ai-zen`。

## 验证

```bash
pnpm typecheck   # shared/main tsc + render vue-tsc
pnpm test        # main + render vitest
pnpm build       # render Vite 构建 + main rolldown 构建（含复制 host.mjs）
```

包内依赖指向同级仓库：`link:../../../agents/packages/{core,sdk,host}`；若其 `dist/` 不存在需先构建 agents 侧包。

真机 GUI 验证项见 [TODO.md](./TODO.md)，由仓主在 Windows 上执行。
