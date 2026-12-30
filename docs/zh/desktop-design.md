---
title: 架构设计
description: AI-Zen Desktop 2.0 的分层、连接、协议面、状态归属与打包分发
outline: deep
---

# 架构设计

## 1. 定位：桌面壳 + 2.0 宿主

Desktop 是 AI-Zen 2.0 的**桌面壳**：窗口、原生目录选择、IPC 桥三项归桌面端；工作区、会话执行（Agent 循环、模型请求、工具、存档）、模型目录、设置、MCP、插件、凭据与素材全部归 **2.0 宿主**（`@ai-zen/agents-host`）。桌面端因此是瘦客户端 —— 它不跑 Agent、不落本地业务库，只持有一条到宿主的 tRPC 连接，把界面的动作翻译成 2.0 路由调用与订阅。

进程崩了不丢会话（宿主还在）；宿主重启后桌面端能自动重连并重新加载数据；「会话此刻是什么状态」永远只有宿主一个答案。

## 2. 三个包

```
packages/
├── main/     Electron 主进程（rolldown 打包，ESM）
├── render/   Vue 3 渲染进程（Vite；只调宿主路由 + 订阅）
└── shared/   IPC 契约类型 + 地址归一化（纯类型/纯函数，零运行时依赖）
```

依赖方向：`render → shared`、`main → shared + @ai-zen/agents-sdk/server-client`。render 不 import main 的任何东西；render 对 2.0 sdk/core 只有类型导入，运行时零引用。

## 3. main 的分层

```
packages/main/src/
├── main.ts                   入口：new DesktopApp().start()
├── app.ts                    DesktopApp：窗口 / 菜单 / IPC / 目录选择 / 事件推送
├── config.ts                 AI_ZEN_DIR（`resolveDataRoot()`：AI_ZEN_DIR 优先，否则 ~/.ai-zen）
├── preload.ts                contextBridge 暴露 window.electronAPI
├── connection/
│   ├── settings.ts           <数据根>/desktop/connection.json 的读写 / 校验 / 0600 原子写
│   └── controller.ts         ConnectionController：unset / connecting / ready / error + 有限重试
└── server/
    └── hostLayer.ts          基于 @ai-zen/agents-sdk/server-client 的一层连接：
                             connectHost / ensureHost / localHostOf / localToken，
                             通用过程调用与订阅、握手、断线检测
```

### 两条硬边界

- **`server/hostLayer.ts` 不碰 electron**：本地拉起宿主只临时设置 `ELECTRON_RUN_AS_NODE` 环境变量；窗口、菜单、`dialog`、`webContents.send` 只出现在 `app.ts`。
- **桌面端只写连接配置**：`<数据根>/desktop/connection.json` 是唯一一处本地持久化。工作区、会话、设置、模型、助手、MCP、插件、凭据与素材全部经宿主持久化在 `<数据根>/v2/`。

### 启动顺序：窗口先出来，连接在后面

```
await app.whenReady()
nativeTheme / Menu
registerIpc()                 ← 早于窗口：render 一挂载就会 invoke
createMainWindow()            ← 窗口先出来
void connection.start()       ← 后台连，不 await
```

- IPC 早于窗口：render 挂载时就会查询连接状态、拉数据。
- 窗口不依赖连接：宿主不可达时窗口照样出现，「连不上」是窗口里的状态屏。
- `connection.start()` 失败只记日志并交给状态机重试。

## 4. 连接

### 一层连接（`server/hostLayer.ts`）

由 `createHostLayer({ dataRoot, mode, url?, token? })` 构建，每次尝试整层重建：

- **本地模式**：`ensureHost(paths, { entry })` 先读发现文件 `<数据根>/v2/run/host.json`，没有活着的宿主就用随包分发的 `dist/host.mjs` 拉起（Electron 内以 `ELECTRON_RUN_AS_NODE=1` 启动）；随后从 `localHostOf(paths)` 取地址与本机令牌。
- **远程模式**：地址经 `normalizeServerAddress` 归一化（无协议默认 `ws://`，`http/https` 换成 `ws/wss`），显式凭证优先，留空仅回环地址回落本机 `<数据根>/v2/run/token`；远程**不拉起**本机宿主。
- **握手**：`host.initialize` 取 `protocolVersion` 与 `versions.host`，失败时记录日志并保留版本提示，不阻断连接。
- **调用与订阅**：`invoke(path, kind, input)` 按路径找 `client` 上的过程执行 query/mutate；`subscribe(id, path, input, sink)` 维护订阅表并以 `host:event` 形态推给 render。
- **断线检测**：WebSocket 连接状态离开 `pending` 超过 15 秒触发重连；本地模式每 2 秒检查发现文件与进程存活，发现宿主退出或换了地址也会触发重连。

### 连接配置（`connection/settings.ts`）

唯一本地持久化文件 `<数据根>/desktop/connection.json`：

```json
{ "mode": "local" }
```

```json
{ "mode": "remote", "url": "wss://example.com/ai-zen", "token": "…" }
```

- `0600` 权限、临时文件 + rename 原子写。
- 读取兼容旧字段 `serverUrl` / `serverToken`；写回统一为 `url` / `token`。
- 读不出来（不存在 / 坏 JSON / 字段不合法）一律返回 `null` = **没配过**，驱动首启引导屏；不会静默回落到本地。

### 连接状态机（`connection/controller.ts`）

- `unset`：`connection.json` 不存在或不可解析。不建连接层，界面摆出首启引导屏。
- `connecting`：首次尝试与重试等待中；`attempt`（0 = 首次）与 `nextRetryInMs` 区分当前阶段。
- `ready`：连上了，带宿主自报的 `protocol` / `version` 与连接标签（本地「本机服务端」或远程地址，不含凭证）。
- `error`：重试也失败后的终态，带人话错误；此后只剩手动「重试」或「保存并重连」。

**有限重试**：首次失败后最多重试 3 次，退避 1s / 2s / 5s。每次尝试 `swap()` 丢弃旧层并建新层，保证订阅与事件监听不残留。`save()` 顺序是「校验 → 落盘 → 换新一代 → 连新层」，落盘失败不碰当前连接。

### 切换连接

设置页「连接」一节与首启引导屏共用同一套动作：

- **测试连接**：只探测候选地址与凭证，不落盘，不影响当前连接。
- **保存并重连**：立即换连接，进行中的回答会中断；成功后重拉全部宿主数据（端点、模型、助手、设置、工作区、会话列表）。

## 5. 协议面

业务只经通用宿主桥，没有旧式 service 分发：

| 通道 | 方向 | 用途 |
|------|------|------|
| `host:invoke` | render → main | `(path, kind, input)` 调用 2.0 query/mutate 路由 |
| `host:subscribe` / `host:unsubscribe` | render → main | 按客户端生成的订阅 id 订阅 / 退订宿主过程 |
| `host:event` | main → render | 订阅事件 `{ id, kind: "data" \| "error" \| "complete", ... }` |
| `connection:get` / `save` / `test` / `state` / `reconnect` | render → main | 连接配置、测试、查询、手动重连 |
| `connection:state` | main → render | 连接状态推送 |
| `dialog:selectDirectory` / `dialog:defaultDirectory` | render → main | 原生目录选择与默认桌面目录 |
| `window:*` | render → main | 无边框窗口最小化 / 最大化 / 关闭 / 最大化状态 |

宿主路由封装在 `packages/render/src/apis/index.ts`：

| 前缀 | 用途 |
|------|------|
| `workspace.*` | 列表、创建、重命名、删除、重新加载、`workspace.files`（`@` 补全文件清单） |
| `session.*` | 列表、创建、`open`、`update` 订阅、`watch` 订阅、`push`、队列、取消/继续、闸、关闭/唤醒、重命名、置顶、重新起名、切换模型/思考档、撤回、删除、在场、自动交接、阈值、GC |
| `handoff.*` / `form.*` / `notice.*` | 交接开始/取消、表单列表/作答、通知列表/清空/删除 |
| `agents.*` / `settings.*` / `models.*` | 助手定义读写重置、设置项读写、端点/文本模型/图片模型管理 |
| `mcp.*` / `userPlugins.*` / `credentials.*` | MCP 配置、用户插件启停/重载、宿主令牌创建/撤销 |
| `asset.*` | 素材上传（`asset.upload`）、读取字节（`asset.get`）、会话素材列表（`asset.list`） |
| `search.*` | `search.messages` / `search.sessions` |
| `upgrades.upgrade` | 宿主升级到指定版本 |

`host:invoke` 的返回是 `{ ok: true, value }` 或 `{ ok: false, error: { message, hostCode? } }`；render 侧 `HostRpcError` 保留 `hostCode`（例如 `session-missing` 用于唤醒/重连判断）。

## 6. render 的分层

```
packages/render/src/
├── main.ts             Vue 入口（Pinia / ElementPlus / 图标）
├── App.vue             根：TitleBar + 按连接/首启状态放行视图；监听连接状态并在 ready 时初始化
├── apis/
│   ├── host.ts         HostRpcError、hostQuery / hostMutate / hostSubscribe
│   └── index.ts        全部已用 2.0 路由与订阅的类型化封装
├── lib/
│   ├── sessionMirror.ts  session.open + session.update 的投影（纯状态机，可测）
│   ├── sessionClient.ts  会话生命周期（打开、订阅、session-missing 唤醒、在场、重连、变更调用）
│   ├── status.ts         消息正文合并、阶段行、模型/思考档/用量/速率、会话名称、速率计量（可测）
│   ├── mention.ts        `@` 提及解析、路径评分与候选排序（可测）
│   ├── version.ts        版本号解析、比较与最新版本挑选（可测）
│   └── formatting.ts     文本/素材内容段辅助（可测）
├── components/         TitleBar、MarkdownContent、EndpointFields（端点表单共用）
├── composables/        useMessageWindow、useAutoScroll
├── stores/             connection / ui / workspace / sessions / chat
└── views/              setup、status、onboarding、guide、main、settings
```

### 视图放行（`App.vue`）

优先级链：

```
设置页 → 首启引导屏（unset）→ 连接状态屏（未 ready）→ API Key 凭据屏（无密钥）→ guide / main
```

- **设置页永远可达**：它是用户离线和自救的路径，在设置页里不会被任何后续状态变化弹走。
- **首启引导屏**：`connection.json` 读不出来时出现，选择本机或远程并连接。
- **连接状态屏**：`connecting` 显示重试进度，`error` 给原因与「重试 / 去设置」。
- **API Key 凭据屏**：连上后若所有端点都没有 `api_key`，出现凭据屏填写任意端点的 API Key；表单组件与设置页「模型」共用。
- **guide / main**：没有工作空间进引导页，否则进主界面。

### 数据加载

`connectionStore.isReady` 由 `false → true` 时执行一次初始化：加载端点、文本/图片模型、助手、设置、工作区，并启动 `session.watch`。连接断开时停止订阅、关闭当前会话并重置初始化标记；重连成功后重新执行。

`connectionStore.save()` / `refreshServerData()` 在切换连接成功后重拉同一套数据。

### 会话镜像与连接（`sessionMirror.ts` / `sessionClient.ts`）

- `SessionMirror` 是纯状态机：应用 `session.open` 的初始视图，再把 `session.update` 的各类更新折叠为快照（消息、流式增量、状态、闸、队列、表单、通知、异步任务、交接、会话行）。打开前到达的帧先缓冲。
- `SessionConnection` 负责订阅 `session.update`：`session-missing` 时自动 `session.wake` 再打开重订；流异常按 250ms / 500ms / 1s / 2s / 4s / 5s 退避重连；切换会话或销毁时上报 `session.attend(false)`。
- 渲染只订阅当前激活会话；`stores/sessions.ts` 用 `session.watch` 维护全部会话列表（快照 / 变更 / 移除）。
- 发送经 `session.push`；带附件时内容组装为 `[{ type: "text", text }, { type: "asset", asset_id }, ...]`。

### 状态与交互

- `lib/status.ts`：合并整条消息与流式增量、计算阶段行（思考/输出/调用工具/等待工具结果/交接）、模型与思考档来源、上下文与累计用量、速率计量、会话名称。
- 状态条展示模型、思考档、上下文、速率、闸与排队提示；异步任务行来自 `_async_tasks`。
- 表单由 `FormPrompt` 渲染（阻塞/非阻塞、字符串/枚举/数字/整数/布尔/数组、必填校验、接受/拒绝/取消）。
- 输入区：Enter 发送、Shift+Enter 换行；运行中发送进入排队区；`Ctrl+C` 停止（有选区时不拦截）、`Ctrl+R` 继续执行、`Esc` 停止或取消交接或清空输入。
- 图片：选择或粘贴图片后先显示待发送缩略图，发送时逐张 `asset.upload`（带 `session_id`），成功后把 `asset_id` 随正文发送；消息气泡里通过 `asset.get` 读取并渲染图片。
- `@` 文件补全：输入 `@` 时调用 `workspace.files`（宿主扫描期间轮询），本地按路径评分排序，回车/Tab/点击插入 `@路径`。
- 搜索：侧栏搜索框同时调用 `search.sessions` 与 `search.messages`，结果可点击打开对应会话。
- 配置中心：连接、宿主升级、通用、模型、助手、MCP、插件、凭据与定时任务；MCP 显示连接状态与测试连接，端点显示 API Key 状态。
- 扩展面板与全局入口：侧栏「需要你」收件箱（表单 / 交接确认 / 通知失败 / 异步任务结束，当前会话静默）与搜索框；对话右侧「血缘 / 用量 / 上下文」面板；`Cmd/Ctrl+K` 命令面板；`Ctrl/Cmd+Shift+Space` 迷你提问窗（main 创建无边框小窗，经同一宿主桥向当前会话 `session.push`）。
- 主进程额外 IPC：`app:info`（数据根 / 记忆文件 / 日志 / 数据库 / 发现文件路径）、`attention:update`（render 推送聚合事项，main 更新托盘与系统通知并通过 `attention:open` 通知 render 打开会话）、`mini:context` / `mini:setActive` / `mini:hide`（迷你窗上下文与隐藏）。

## 7. 数据归属

```
<数据根>/
├── desktop/                     桌面端唯一写入
│   └── connection.json          连接设置（local / remote + 地址 + 凭证，0600；删掉即回到首启引导屏）
└── v2/                          2.0 宿主的数据代
    ├── ai-zen.db                SQLite（工作区、会话、消息、素材索引、搜索…）
    ├── assets/                  素材字节
    ├── settings.json            设置
    ├── models.json              模型目录覆盖
    ├── agents/                  助手定义
    ├── plugins/ + plugins.json  用户插件
    ├── memory/                  记忆
    ├── logs/app.log             宿主日志（含拉起后的输出）
    └── run/                     怎么找到宿主
        ├── host.json            发现文件（url / pid / version）
        ├── app.lock             单实例锁
        ├── token                本机令牌（0600）
        └── next-version.json    升级版本 pin
```

桌面端只读取 `<数据根>/v2/run/` 下的 `host.json` 与 `token`（经 sdk）；只写 `desktop/connection.json`。会话回收、空闲宽限期与 `session.close` 由宿主负责。

## 8. 打包与分发

**工具**：electron-builder 26.18.0，项目目录 `packages/main`。

**命令**（在 `desktop/` 根目录执行）：

```bash
pnpm run pack   # 只出 unpacked 目录：release/linux-unpacked/
pnpm dist       # 出可分发安装包
```

`pack` 与 pnpm 自带的 `pnpm pack` 撞名，必须写成 `pnpm run pack`。

**元数据**：

- `packages/main/package.json`：`version`、`description`、`type: module`、`main: dist/main.mjs`；
- `packages/main/electron-builder.yml`：`appId` / `productName` / `executableName`、`files: dist/**`、输出目录 `../../release`、复用本机 Electron 二进制。

**产物**：

```
release/
└── linux-unpacked/
    ├── ai-zen-desktop             Electron 可执行（同时也是宿主的 Node 解释器）
    └── resources/app.asar         dist/ + package.json
```

asar 里的关键文件：

```
/dist/main.mjs      主进程入口（ESM，除 electron 外全内联）
/dist/host.mjs      随包分发的 2.0 宿主（自包含 ESM，复制自 @ai-zen/agents-host/dist/cli.js）
/dist/preload.js    contextBridge
/dist/static/…      render 产物（Vite base: "./"）
/package.json       type: module + main: dist/main.mjs
```

- `host.mjs` 必须与 `main.mjs` 同目录：`hostLayer.ts` 从 `import.meta.url` 推同级路径；Electron 内以 `ELECTRON_RUN_AS_NODE=1` 拉起宿主，asar 内路径同样可执行，不需要 `asarUnpack`。
- 打包后的宿主依赖 Electron 内置 Node 的 `node:sqlite` 等能力；client 机器无需安装 Node.js / npm。
- render 加载：开发期 `NODE_ENV === "development"` 走 `http://localhost:5173`，否则 `loadFile(dist/static/index.html)`。

**目前没有做的**：应用图标、`author` / `desktopName`、macOS 与 Windows 目标。

## 9. 测试形态

- `packages/main`：`connection/settings.test.ts`（读写、0600、坏文件返回 null、字段兼容）与 `connection/controller.test.ts`（状态机、退避重试、保存/重连/断开、整层重建）；依赖全注入，使用假层与假调度器，不碰网络。
- `packages/render`：`lib/sessionMirror.test.ts`（打开、缓冲、各类更新、撤回移除）、`lib/status.test.ts`（文本合并、阶段、模型/思考/用量/速率、标签）、`lib/mention.test.ts`（提及解析与排序）、`lib/version.test.ts`（版本比较与挑选）、`lib/formatting.test.ts`（素材内容段组装与提取）。
- 本机（Linux 服务器）只跑 `pnpm typecheck`、`pnpm test`、`pnpm build`；Electron 界面与真宿主的端到端验收在 Windows 真机进行，清单见 `TODO.md`。
