---
title: 快速开始
description: AI-Zen Desktop 2.0 的环境要求、安装、启动、首启流程与核心概念速览
outline: deep
---

# 快速开始

## 环境要求

| 项 | 要求 |
|----|------|
| 包管理 | pnpm（仓库使用 pnpm workspace，见 `pnpm-workspace.yaml`） |
| Node.js | 开发需具备 Node 工具链；Electron 43 内置 Node 24.x（打包后的宿主靠它运行） |
| 平台 | Electron 跨平台；真机调试示例以 Windows 为主 |
| 同级仓库 | `../agents`（`@ai-zen/agents-core` / `@ai-zen/agents-sdk` / `@ai-zen/agents-host`），桌面端通过 `link:../../../agents/packages/...` 引用 |

## 安装

```bash
# 在 desktop/ 根目录安装依赖
pnpm install
```

> 若 Electron 二进制下载失败，见 [环境搭建](./electron-setup.md)。

## 启动开发环境

```bash
pnpm dev
```

- 组合：`vite`（render 热更新）+ `rolldown --watch`（main 编译）+ `nodemon`（main 变更重启 Electron）+ `electron`（带 `--remote-debugging-port=9222`）
- 开发模式 Electron 加载 `http://localhost:5173`
- 数据根：`AI_ZEN_DIR` 优先，否则 `~/.ai-zen`

> ⚠️ **启动前确认没有已运行的 dev 实例**：两个 vite 抢 5173、两个 Electron 抢 9222，会导致行为不可控。若已有实例，直接用 [CDP 调试](./cdp-debug.md) 或先结束整棵 dev 进程树。

## 构建、类型检查与单测

```bash
pnpm typecheck   # shared / main tsc + render vue-tsc
pnpm test        # main + render vitest
pnpm build       # render Vite 构建 + main rolldown 构建（复制 host.mjs）
```

- 改 `packages/main/src/**` 或 `packages/render/src/**` 后三项都跑一遍。
- 本机（Linux 服务器）不跑 Electron / 浏览器 / 常驻宿主；真机 GUI 验证项写在 `TODO.md`。
- 构建需要 `agents` 侧的 `@ai-zen/agents-sdk` / `@ai-zen/agents-host` / `@ai-zen/agents-core` 已有 `dist`。

## 使用流程（用户视角）

1. **首启引导**：第一次启动没有 `connection.json`，窗口里是首启引导屏。选择「本机」或「远程」：本机读取/拉起 2.0 宿主；远程填写地址与凭证，可先「测试连接」。
2. **连接状态**：后台连接不阻塞窗口。连不上时状态屏给出原因与重试进度（1s / 2s / 5s 最多重试 3 次），可重试或去设置改连接。
3. **API Key 凭据屏**：连上后若所有端点都没有 API Key，出现凭据屏，填写任意端点的 API Key 后保存即可进入；也可先去设置页处理。
4. **工作空间**：首个工作空间由引导页创建（名称与目录选填，目录默认桌面）；之后在侧栏随时新增、重命名、重新加载或删除。
5. **对话**：新建对话选择助手；发送消息后 AI 流式回复（思考、工具调用、工具结果可折叠）；运行中可继续发送进入排队区；状态条显示模型、思考档、上下文用量、速率、闸与异步任务。
6. **控制**：`Ctrl+C` 停止（有选区时保留复制）、`Ctrl+R` 在受理闸关闭时继续执行、`Esc` 停止或取消交接或清空输入；输入框上方可切换模型与思考档、开合收信闸 / 受理闸、添加图片。
7. **`@` 提及**：输入 `@` 会列出工作空间文件（`workspace.files`），回车 / Tab / 点击插入 `@路径`。
8. **搜索**：侧栏搜索框同时检索会话与消息（`search.sessions` / `search.messages`），点击结果打开对应会话。
9. **设置中心**：连接、宿主升级、通用、模型、助手、MCP、插件、凭据与定时任务。

## 核心概念

- **Host**：AI-Zen 2.0 宿主进程；桌面端只持有到它的连接。停止宿主后桌面端进入状态屏，宿主重新出现后自动回到 `ready` 并重拉数据。
- **Workspace**：`{ id, name, cwd, created_at }`；`cwd` 是会话运行目录，删除工作空间会级联删除会话。
- **Session**：持久化行（`name`、`agent_id`、`model_id`、`lineage`、`handoff_from`、`pinned`…）+ 运行态（`alive`、`state`、`queued`、`input_paused`、`output_paused`、`handing_off`、`attended`）。
- **Session 实时事件**：`session.open` 给出初始快照，`session.update` 推送消息、流式增量、状态、队列、闸、表单、通知、异步任务与交接；`session.watch` 推送全部会话列表变化。
- **模型优先级**：会话 `model_id` > 助手定义 `model_id` > 设置 `default_model`。
- **素材**：图片上传得到 `asset_id`，消息内容段以 `{ type: "asset", asset_id }` 发送并渲染。
- **定时任务**：`schedule.*` 在宿主侧按 at / every / cron 调度，向指定会话或新会话投递消息。

## 参考

- [架构设计](./desktop-design.md) —— 分层、连接、协议面、状态归属、打包分发
- [环境搭建](./electron-setup.md) —— Electron 二进制、`path.txt`
- [CDP 调试](./cdp-debug.md) —— DevTools Protocol 调试方法
