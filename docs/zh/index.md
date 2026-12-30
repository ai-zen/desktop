---
title: AI-Zen Desktop
description: AI-Zen Desktop — 基于 AI-Zen 2.0 宿主的多工作空间、多会话桌面工作台（Electron + Vue 3）项目概览与文档导览
outline: deep
---

# AI-Zen Desktop

> **npm 包名** `@ai-zen/desktop-workspace` · **License** ISC

AI-Zen Desktop 是 AI-Zen 2.0 的**桌面工作台**：以 Electron + Vue 3 构建，连接 AI-Zen 2.0 宿主，支持**多 Workspace、多会话并存**。每个 Workspace 指向本地目录，在该目录下与 AI 进行流式对话。

桌面端不保存业务数据：工作区、会话、消息、助手定义、模型目录、设置、MCP、插件与凭据全部归 2.0 宿主所有（`<数据根>/v2/`）。桌面端唯一写入本地的文件是连接配置 `<数据根>/desktop/connection.json`。

## 技术栈

| 层 | 技术 |
|----|------|
| 主进程 | Electron 43（Node 24）+ TypeScript + rolldown 打包（ESM） |
| 渲染进程 | Vue 3 + Vite + Pinia + Element Plus |
| 流式 Markdown | markdown-it + highlight.js（按需注册语言，同步渲染） |
| 宿主 | `@ai-zen/agents-host` 2.0（构建时复制为 `packages/main/dist/host.mjs`，本机模式按需拉起） |
| 客户端连接 | `@ai-zen/agents-sdk/server-client`（`connectHost`、`ensureHost`、`localHostOf`、`localToken`）+ tRPC 路由与订阅 |
| 数据存储 | 2.0 宿主（`<数据根>/v2/`：SQLite、素材、设置、模型、助手、插件、日志与运行文件） |

## 项目结构

```
desktop/
├── packages/
│   ├── main/       ← Electron 主进程（Electron 壳、连接状态机、tRPC 桥）
│   ├── render/     ← Vue 3 渲染进程（Vite；只通过宿主桥调用路由与订阅）
│   └── shared/     ← 共享 IPC 契约类型与地址归一化（纯类型/纯函数）
├── scripts/dev.mjs ← 根目录 `pnpm dev` 一键开发
├── docs/           ← 本文档（zh / en）
└── AGENTS.md       ← 接手指南（协作原则 / 启动 / 调试 / 常见坑）
```

## 通信架构

**桌面壳 + 2.0 宿主**：main 进程持有唯一一条到宿主的 tRPC 连接与凭证；render 进程是瘦客户端，一切业务经通用宿主桥走 2.0 路由与订阅。

- **调用**：`electronAPI.host.invoke(path, kind, input)` 经 main 的 tRPC 客户端调用 `session.*`、`workspace.*`、`models.*`、`settings.*`、`assets.*`、`search.*`、`upgrades.*` 等路由，结果以 `{ ok, value }` / `{ ok: false, error: { message, hostCode } }` 返回。
- **订阅**：`host.subscribe(id, path, input)` / `host.unsubscribe(id)` 订阅 `session.update`（当前会话）与 `session.watch`（会话列表），事件经 `host:event` 推回 render。
- **连接**：`connection:get` / `save` / `test` / `state` / `reconnect` 五条专用通道（`state` 同时是推送通道）。连接状态为 `unset` / `connecting` / `ready` / `error`；首次失败后按 1s / 2s / 5s 最多重试 3 次。
- **本地连接**：`ensureHost` + 发现文件 `<数据根>/v2/run/host.json` + 本机令牌 `<数据根>/v2/run/token`，必要时用 `ELECTRON_RUN_AS_NODE=1` 拉起随包分发的 `dist/host.mjs`。
- **远程连接**：显式地址 + 凭证（回环地址可回落本机令牌），只连不拉起本机宿主。

详细架构见 [架构设计](./desktop-design.md)。

## 核心概念

- **Host（宿主）**：AI-Zen 2.0 宿主进程，持有工作区、会话、模型、设置、素材与凭据。桌面端只持有到宿主的连接。
- **Workspace**：`{ id, name, cwd, created_at }`；`cwd` 是会话运行目录，删除工作空间会级联删除其会话。
- **Session**：`{ id, workspace_id, name, agent_id, model_id, reasoning_level, pinned, ext, ... }` 加上运行态（`alive`、`state`、`queued`、`input_paused`、`output_paused`、`handing_off`、`attended`）。
- **Session 实时视图**：`session.open` + `session.update` 推送消息、流式增量、队列（`_inbox`）、闸（`_paused`）、表单（`_form`）、通知（`_notice`）、异步任务（`_async_tasks`）、交接（`_handoff`）与状态（`state_update`）。
- **模型优先级**：会话级 `model_id` > 助手定义 `model_id` > 设置项 `default_model`（实际解析在宿主，客户端只做显示）。
- **素材（Asset）**：图片经 `asset.upload` 落地（单张最大 4MB），消息内容中作为 `{ type: "asset", asset_id }` 内容段发送；`asset.get` 读取字节。
- **搜索**：`search.sessions` / `search.messages` 在宿主侧检索会话与消息片段。
- **宿主升级**：`upgrades.upgrade` 只接受具体版本号，写入版本 pin 后宿主退出，由再拉起的一方换成目标版本。
- **「需要你」与托盘/系统通知**：聚合待作答表单、交接等待确认、通知/失败与异步任务结束；侧栏入口查看，main 进程托盘角标/菜单与系统通知提醒，点击直达对应会话（当前激活会话不重复通知）。
- **定时任务**：`schedule.*` 支持 at / every / cron 规则，界面提供创建、编辑、启停、删除与下次运行预览。
- **命令面板与迷你提问窗**：`Cmd/Ctrl+K` 打开命令面板；全局快捷键 `CommandOrControl+Shift+Space` 呼出迷你窗，向当前激活会话直接发消息。
- **上下文 / 血缘 / 用量面板**：对话右侧面板展示当前会话上下文与可见能力、会话血缘树与子会话实时摘要、token/速率/最近调用用量。

## 文档导航

- [快速开始](./getting-started.md) —— 环境要求、安装、启动、首启流程与使用流程
- [架构设计](./desktop-design.md) —— 分层、连接、协议面、状态归属、打包分发
- [环境搭建](./electron-setup.md) —— Electron 二进制下载失败处理、`path.txt`
- [CDP 调试](./cdp-debug.md) —— 通过 Chrome DevTools Protocol 调试渲染进程

有关协作原则 / 启动 / 调试 / 踩坑记录，请阅读仓库根目录的 `AGENTS.md`。
