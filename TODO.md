# TODO — desktop

待办按「最小下一步 + 验收标准」写，不写愿望。每条都注明**为什么还没做**，免得下次有人以为它已经验过。
已完成的不进这个文件（那些进 git 历史与 `docs/`）。

---

## 1. Windows 真机 GUI 验证（2.0 重写后全部界面与交互）

**现状（事实）**

- 本机是 Linux 服务器、2 核 1.9 GB：按要求未启动 Electron / 浏览器 / 常驻宿主。
- 已做本机验证：`pnpm typecheck`、`pnpm test`（main 16 + render 11）、`pnpm build`（render Vite + main rolldown，含复制 `dist/host.mjs`）全部通过。
- 单元测试只覆盖连接配置读写、连接状态机、会话镜像与状态计算，不覆盖真实宿主与界面。

**最小下一步**

在 Windows 机器上按 `AGENTS.md` 启动 `pnpm dev`，逐条走验收标准；重复验证前先确认没有残留 dev 实例。

**验收标准（逐条走一遍，错一条就是没做完）**

1. 全新 `AI_ZEN_DIR` 启动 → 出现首启引导屏（不是连接状态屏）；选「本机」保存后能拉起 2.0 宿主（`dist/host.mjs`，`ELECTRON_RUN_AS_NODE=1`），窗口进入主界面；`<AI_ZEN_DIR>/desktop/connection.json` 为 `0600` 且内容为 `{ "mode": "local" }`。
2. 引导屏选「远程」+ 连不上的地址（如 `127.0.0.1:1`）→ 状态屏给出原因，可重试 / 可去设置改地址；连不上时不应留下已写配置（除非配置保存后连接失败，此时状态机按 1s/2s/5s 重试后停在 error 并说明「已保存」）。
3. 设置页「连接」：测试连接（不落盘、不影响当前连接）、保存并重连（立即换连接，进行中的回答中断）；本地/远程切换后侧栏、会话、模型、设置全部来自新宿主。
4. 会话：工作空间创建（默认桌面目录）、重命名、重新加载、删除；新建对话选助手；会话列表 `session.watch` 实时更新（运行中圆点、排队数、交接中标记）。
5. 消息流：发送后在流式期间看到增量正文/思考与工具调用/工具结果；完成后转录完整；`hidden` 消息不显示；`omit` 消息有已作废样式；状态错误与通知条都可见。
6. 运行中发送进入排队区（显示 priority/source/预览），可清空队列；`收信闸` 关闭后禁止发送并可重新打开；`受理闸` 关闭后显示排队提示与「继续执行」；输入框内 `Ctrl+C` 停止（有选区时可复制）、`Ctrl+R` 继续执行、`Esc` 停止/取消交接/清空输入。
7. 停止（`session.cancel`）、撤回至某条用户消息（内容回到输入框且消息列表刷新）、关闭/唤醒会话、交接（self / summary / 取消）、自动交接 off/on/smart、交接阈值设置均生效。
8. 表单：阻塞/非阻塞表单的出现与作答（字符串/枚举/数字/整数/布尔/数组、必填与格式校验、拒绝/取消）；作答后表单消失且会话继续。
9. 状态条：模型切换与思考档切换（含跟随默认）、上下文用量、速率、阶段、异步任务数量行（`_async_tasks`）显示正确。
10. 配置中心：「通用」设置项读写与恢复默认；「模型」端点新增/修改 API Key/删除、文本与图片模型 JSON 编辑/重置/删除；「助手」JSON 编辑/新增/重置/删除；「MCP」按工作空间列出并增删改用户级/项目 `.ai-zen` 层；「插件」启停/重载；「凭据」创建（明文只显示一次）/撤销。
11. 断开宿主（结束宿主进程或换错地址）→ 状态屏出现并可重连；宿主重启后自动回到 `ready` 并重新加载数据。
12. `pnpm pack` / `pnpm dist` 产物能启动且宿主能拉起（打包后的 asar 内 `dist/host.mjs` 存在，Electron 内置 Node 支持宿主使用的 `node:sqlite`）；宿主日志写入 `<数据根>/v2/logs/app.log`。

---

## 2. API Key 首次引导仍是「提示一句 + 跳到设置页」

**现状（事实）**

- `App.vue` 的 `init()` 在连上后发现所有端点都没有 `api_key` → `ElMessage.warning` + 跳设置页「连接」tab，用户需要自己切到「模型」tab。
- CLI 有完整 `ConfigWizard`，桌面端没有独立凭据向导。
- 之所以没直接做：这一版需求聚焦 2.0 连接与业务语义重写；独立向导要抽 `ApiKeyForm` 组件并新增凭据屏。

**最小下一步**

把「模型」里的端点 API Key 表单抽成组件，设置页与凭据屏共用；`App.vue` 优先级链加一格（设置页 → setup(unset) → 状态屏 → 凭据屏 → guide/main），并保持「用户在设置页自救时不被弹走」的守卫。

---

## 3. 连接配置 helper 没有从 2.0 sdk 共享

**现状（事实）**

- 当前 2.0 `agents/packages/sdk` 没有 connection-settings helper；CLI 的规则分散在 `cli/src/server-address.ts`、`cli/src/connect-plan.ts`、`cli/src/local-memory.ts`。
- 桌面端在 `packages/shared/src/address.ts` 与 `packages/main/src/connection/settings.ts` 复刻了地址归一化与 `connection.json` 校验（形状与 CLI 一致：`mode` / `url` / `token`，本机令牌走 sdk 的 `localToken` / `localHostOf`）。这是跨仓的第二份实现，存在漂移风险。
- 之所以没改 sdk：本任务只允许改 `desktop/`。

**最小下一步**

在 `agents/packages/sdk` 抽出共享的连接设置 helper（路径可参数化、`0600` 原子写、地址归一化、读失败返回 `null`），CLI 与桌面端都改用它，然后删除桌面端这份。

---

## 4. 面板与文档还未同步

**现状（事实）**

- `desktop/docs/zh/*.md`（desktop-design / getting-started / electron-setup / cdp-debug）与 `docs/en/*` 仍是 1.x 架构描述；本次只更新了 `AGENTS.md`、`README.md`、`README.zh.md`、`TODO.md`。
- 仓库口径要求文档改动同步到 website 前另议，本次未动 website。

**最小下一步**

按 2.0 架构重写 `desktop/docs/zh|en`，再另行决定 website 同步。

---

## 5. 未做的可选能力

**现状（事实）**

- 没有做消息附件/图片粘贴上传（`asset.upload` 路由已存在但界面未接）；会话转录里服务端带 `asset` section 的消息目前渲染为 `[附件 #n]`。
- 没有做工作区 `workspace.files` 的 `@` 补全。
- 没有在界面暴露 `upgrades.upgrade`（宿主升级）与 `search.messages` / `search.sessions`。
- 这些不在本次重写验收清单里，因此未接界面；需要的路由在 2.0 sdk 中已存在。

**最小下一步**

按产品优先级逐项接入 `apis/index.ts` 与界面，先补消息附件与 `@` 补全，再考虑升级与检索入口。
