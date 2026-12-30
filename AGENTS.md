# AGENTS.md — Desktop 开发注意事项

面向 AI Agent / 开发者的项目说明：**2.0 架构、启动与调试、验证命令与常见坑**。

## 协作原则（最高优先级）

- **任何事情无法确定，都直接询问用户，不要自己纠结或擅自假设。**
  - 需求语义不清 → 问
  - 设计取舍拿不准 → 问
  - 是否提交 / 是否改动某处 → 问
  - 宁可多问一句，也不要猜错方向白做。

## 执行纪律（防止自作主张）

你是执行者，不是决策者。**用户没有明确说的，一律不做。**

1. **告知 ≠ 指派**：用户报告问题、陈述事实、吐槽、表达不满——都只是告知，不是让我行动。
   只有出现明确的祈使指令（「去做 X」「修改 Y」「提交」）才动手。
2. **先确认再动手**：任何文件修改、命令执行、代码改动，都必须在用户明确指示之后发生。
   不确定时，正确动作是「停下等待」，不是「猜一个最像的去做」。
3. **被纠正立即停**：用户说「没让你做」「别动」「我让你改了吗」时——
   立刻停止一切操作，只撤销自己越权的改动（如 `git restore`），
   不道歉后趁机换种方式继续，不衍生任何新动作、新猜测。
4. **禁止推测性行动**：没有「顺手」「顺便」「自然延伸」。
   每件事都要有明确指令对应，否则就是越权。
5. **默认什么都不做**：拿不准时，默认状态是「静止」，直到收到明确指令。

## 2.0 架构

桌面端是 Electron 瘦客户端，业务全部走 2.0 宿主的 tRPC 路由与订阅，不维护本地业务库。

```
渲染进程 (Vue 3 + Pinia)                 主进程 (Electron shell)                 2.0 宿主
  ├─ window.electronAPI.host.invoke ───→ host:invoke ── tRPC client ──→ session.open / workspace.* / ...
  ├─ host.subscribe / host.unsubscribe → host:subscribe ── session.update / session.watch 订阅
  ├─ connection.* (五条通道) ──────────→ ConnectionController → @ai-zen/agents-sdk/server-client
  └─ host:event / connection:state ←──── 事件推送
```

- `packages/main/src/server/hostLayer.ts`：一层连接。本地 = `ensureHost` + 发现文件 `<数据根>/v2/run/host.json` + 本机令牌 `<数据根>/v2/run/token`；远程 = 地址 + 凭证（回环地址可回落本机令牌），远程**只连、不拉起**。所有路由调用 / 订阅经 tRPC 客户端；`host.initialize` 握手只取 `protocol` / `version`。连接断开超过 15 秒或本机发现文件失效会触发重连。
- `packages/main/src/connection/controller.ts`：连接状态机。`unset`（connection.json 不存在 / 不可解析）/ `connecting`（含首次与重试等待）/ `ready` / `error`。首次失败后最多重试 3 次，退避 1s / 2s / 5s；每次尝试整层重建。
- `packages/main/src/connection/settings.ts`：唯一一处本地持久化 `<数据根>/desktop/connection.json`（`0600` + 原子写），形状 `{ "mode": "local" }` 或 `{ "mode": "remote", "url": "…", "token"?: "…" }`。地址归一化规则在 `packages/shared/src/address.ts`（与 CLI 的 `server-address.ts` 一致）。读不出来一律 `null` = 没配过 → 首启引导屏。
- 业务路由与订阅在 `packages/render/src/apis/index.ts`；`src/lib/sessionMirror.ts` 是 2.0 会话事件镜（`session.open` + `session.update` 的 `user_message` / `agent_message` / `agent_message_chunk` / `state_update` / `_inbox` / `_paused` / `_form` / `_notice` / `_async_tasks` / `_session` / `_handoff` 等）；`src/lib/sessionClient.ts` 负责订阅、重连、唤醒（`session-missing` → `session.wake`）与在场（`session.attend`）。
- `src/stores/chat.ts` 仅保留当前激活会话（切换会话即重开订阅并更新在场状态）；`stores/sessions.ts` 用 `session.watch` 维护全部会话列表。
- 界面保留原有 GUI 形态：`views/setup`（首启）、`views/status`（连接状态）、`views/guide`（首个工作空间）、`views/main`（侧栏 + 对话）、`views/settings`（连接 + 通用 / 模型 / 助手 / MCP / 插件 / 凭据配置中心）。

### 本地数据边界

- 桌面端**只写** `<数据根>/desktop/connection.json`。
- 工作区、会话、消息、助手定义、模型目录、设置、MCP、插件与凭据全部在 2.0 宿主那边（`<数据根>/v2/`）。
- 不新增任何往本地写数据的入口（不写 localStorage、不写 sessions 存档）。

### 宿主进程

- 主进程通过 `ensureHost(paths, { entry })` 拉起宿主；入口是构建时复制到 `packages/main/dist/host.mjs` 的 `@ai-zen/agents-host` 自包含 bundle（`rolldown.config.mjs` 复制 `agents/packages/host/dist/cli.js`）。
- Electron 主进程拉起时临时设置 `ELECTRON_RUN_AS_NODE=1`（`process.versions.electron` 存在时），确保 `process.execPath` 以 Node 身份执行 `host.mjs`。
- `/home/ubuntu/projects/ai-zen/desktop` 与 `/home/ubuntu/projects/ai-zen/agents` 同级；包依赖是 `link:../../../agents/packages/...`（构建前 agents 侧 `sdk` / `host` / `core` 的 `dist` 必须已构建）。

## 启动（Windows 真机）

```bash
pnpm dev
```

- 组合：`vite`（render 热更新）+ `rolldown --watch`（main 编译）+ `nodemon`（main 变更重启 electron）+ `electron`（带 `--remote-debugging-port=9222`）
- render 页面加载地址：`http://localhost:5173`（`packages/main/src/app.ts` 的 `createMainWindow`）
- 数据根：`AI_ZEN_DIR` 优先，否则 `~/.ai-zen`。

## ⚠️ 重复启动警告（重要）

**启动前必须先确认没有已存在的 dev 实例在跑**，否则会出严重冲突：

| 冲突项 | 现象 |
|--------|------|
| 两个 vite | 抢 5173 端口，后启动的自动退让到 5174，但 Electron 写死加载 5173 → 页面可能加载到错误的 vite |
| 两个 Electron | 抢 CDP 9222 端口，只有一个能绑定成功，调试行为不可控 |
| 整体 | 多套进程树互相干扰，行为无法预测 |

### 检查是否已有实例在跑

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='electron.exe'" |
  Where-Object { $_.CommandLine -match 'ai-zen|vite|nodemon|rolldown|electron|concurrently|dev.mjs' }
```

- 若已有实例 → **直接用 CDP 调试，不要再 `pnpm dev`**
- 注意区分：`@ai-zen/cli`（CLI 进程）与 `agents-host`（宿主后台进程）不是 desktop dev，勿误杀

### 杀掉残留实例

```bash
taskkill /PID <根进程PID> /T /F
```

- 根进程 = `pnpm dev` 对应的 node 进程（父进程链最顶端）
- `/T` 会连同整棵子进程树（vite/nodemon/rolldown/electron 全部）一起杀

### 推荐启动方式

通过工具（如 exec_async）启动时，使用 **detached（脱离进程组）** 方式：
即使 Agent 会话退出，dev 仍独立运行，不随之死亡。

```ts
exec_async({ command: "cd <项目根目录> && pnpm dev", detached: true });
```

## 调试（CDP，仅 Windows 真机）

- 端口固定 `9222`，只有唯一实例能绑定
- 页面标题 `AI-Zen Desktop`，URL `http://localhost:5173/`
- 工具统一用 `electron-devtools`（chrome-devtools MCP，`.mcp.json` 已配 `--browserUrl http://127.0.0.1:9222`）
- 非视觉模型不要截图；确需截图用完即删（`preview-*.png` 属临时产物），留档放到项目外
- **顺序**：`list_pages` 拿 pageId → `take_snapshot` 拿 uid → `click` / `fill` / `press_key`；pageId 在 electron 重启后全变
- 控制台/网络先做动作再 `list_console_messages` / `list_network_requests`
- 只覆盖渲染进程；main 进程日志在 Electron stdout / 宿主 `<数据根>/v2/logs/app.log`
- `ECONNREFUSED 127.0.0.1:9222` = 应用没带 `--remote-debugging-port=9222` 起或没起

## 构建、类型检查与单测

```bash
cd desktop
pnpm typecheck            # shared / main tsc + render vue-tsc
pnpm test                 # main + render vitest
pnpm build                # render vite 构建 + main rolldown 构建（含复制 host.mjs）
```

- 改 `packages/main/src/**` 或 `packages/render/src/**` 后上述三项都跑一遍。
- 本机（Linux 服务器）不跑 Electron / 浏览器 / 常驻宿主；真机 GUI 验证项写在 `TODO.md`。
- 构建需要 `agents` 侧 `@ai-zen/agents-sdk` / `@ai-zen/agents-host` / `@ai-zen/agents-core` 已构建出 `dist`。

## Markdown 渲染

消息正文由 `packages/render/src/components/MarkdownContent.vue` 用 `markdown-it` + `highlight.js`（`lib/core` + 按需注册语言）同步渲染成 HTML，一次成型。新增语言时在该文件里 import 并注册，避免全量引入。

## main 端调试经验（仍然适用）

- `rolldown` 可能改写正则字面量里的转义，排查时用 `node -e` 看构建产物；避免依赖 `\d` 这类转义。
- 主进程是 ESM（`package.json` `type: module`），日志用 `import` 语法。
- `void promise` 的 rejection 会被吞；关键异步链路失败要有日志或人话报错。
- Electron 由 `pnpm dev` 的 nodemon 管理；不要手动 `pnpm start` 抢 9222。
- `electron-builder` 的 `files: dist/**` 会带上 `dist/host.mjs`；真机打包要验证宿主能拉起（见 `TODO.md`）。
