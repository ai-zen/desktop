---
title: AI-Zen Desktop
description: AI-Zen Desktop — a multi-workspace, multi-session desktop workbench on top of the AI-Zen 2.0 host (Electron + Vue 3) — project overview and documentation guide
outline: deep
---

# AI-Zen Desktop

> **npm package** `@ai-zen/desktop-workspace` · **License** ISC

AI-Zen Desktop is the **desktop workbench** of AI-Zen 2.0: built with Electron + Vue 3, it connects to an AI-Zen 2.0 host and supports **multiple workspaces and multiple concurrent sessions**. Each workspace points to a local directory, where you have streaming conversations with the AI.

The desktop keeps no business data of its own: workspaces, sessions, messages, assistant definitions, the model catalog, settings, MCP configuration, plugins and credentials all belong to the 2.0 host (`<data root>/v2/`). The only local file the desktop writes is `<data root>/desktop/connection.json`.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Main process | Electron 43 (Node 24) + TypeScript + rolldown bundle (ESM) |
| Renderer | Vue 3 + Vite + Pinia + Element Plus |
| Streaming Markdown | markdown-it + highlight.js (languages registered on demand, synchronous) |
| Host | `@ai-zen/agents-host` 2.0 (copied to `packages/main/dist/host.mjs` at build time, launched on demand in local mode) |
| Client connection | `@ai-zen/agents-sdk/server-client` (`connectHost`, `ensureHost`, `localHostOf`, `localToken`) + tRPC routes and subscriptions |
| Data storage | 2.0 host (`<data root>/v2/`: SQLite, assets, settings, models, agents, plugins, logs and runtime files) |

## Project Structure

```
desktop/
├── packages/
│   ├── main/     Electron main process (shell, connection state machine, tRPC bridge)
│   ├── render/   Vue 3 renderer (Vite; talks only through the host bridge)
│   └── shared/   IPC contract types and address normalization (pure types/functions)
├── scripts/dev.mjs
├── docs/         this documentation (zh / en)
└── AGENTS.md     contributor guide (rules, startup, debugging, pitfalls)
```

## Communication Architecture

**Desktop shell + 2.0 host**: the main process owns the single tRPC connection and the credentials; the renderer is a thin client and invokes every business capability through the generic host bridge.

- **Calls**: `electronAPI.host.invoke(path, kind, input)` calls 2.0 routes (`session.*`, `workspace.*`, `models.*`, `settings.*`, `asset.*`, `search.*`, `upgrades.*`, …) through the main process tRPC client and returns `{ ok, value }` or `{ ok: false, error: { message, hostCode } }`.
- **Subscriptions**: `host.subscribe(id, path, input)` / `host.unsubscribe(id)` subscribe to `session.update` (active session) and `session.watch` (session list); events are pushed back over `host:event`.
- **Connection**: five dedicated channels `connection:get` / `save` / `test` / `state` / `reconnect` (`state` is also the push channel). States: `unset` / `connecting` / `ready` / `error`; after the first failure it retries 3 times with 1s / 2s / 5s backoff.
- **Local connection**: `ensureHost` + discovery file `<data root>/v2/run/host.json` + local token `<data root>/v2/run/token`; launches the bundled `dist/host.mjs` with `ELECTRON_RUN_AS_NODE=1` when needed.
- **Remote connection**: explicit address + credential (loopback may fall back to the local token); never launches a local host.

See [Architecture Design](./desktop-design.md) for details.

## Core Concepts

- **Host**: the AI-Zen 2.0 host process holding workspaces, sessions, models, settings, assets and credentials. The desktop only holds a connection to it.
- **Workspace**: `{ id, name, cwd, created_at }`; `cwd` is the session working directory. Removing a workspace cascades to its sessions.
- **Session**: `{ id, workspace_id, name, agent_id, model_id, reasoning_level, pinned, ext, ... }` plus runtime state (`alive`, `state`, `queued`, `input_paused`, `output_paused`, `handing_off`, `attended`).
- **Session live view**: `session.open` + `session.update` frames carry messages, streaming chunks, inbox (`_inbox`), gates (`_paused`), forms (`_form`), notices (`_notice`), async tasks (`_async_tasks`), handoff (`_handoff`) and state (`state_update`).
- **Model priority**: session `model_id` > agent definition `model_id` > setting `default_model` (resolved on the host; the client only displays it).
- **Asset**: images are stored via `asset.upload` (4MB limit per image) and sent as `{ type: "asset", asset_id }` content sections; `asset.get` reads the bytes back.
- **Search**: `search.sessions` / `search.messages` search sessions and message snippets on the host.
- **Host upgrade**: `upgrades.upgrade` accepts only an explicit version, writes a version pin and exits; the launcher then starts the target version.
- **Needs-you inbox and tray/system notifications**: aggregates pending forms, handoff confirmations, notices/failures and async task completion; visible in the sidebar and surfaced through tray badge/menu and system notifications that jump to the session (the active session stays silent).
- **Schedules**: `schedule.*` supports at / every / cron rules with create, edit, toggle, delete and next-run preview.
- **Command palette and mini ask window**: `Cmd/Ctrl+K` opens the command palette; the global shortcut `CommandOrControl+Shift+Space` opens a mini window that pushes a message straight to the active session.
- **Context / lineage / usage panels**: the right-side panel shows session context and visible capabilities, the lineage tree with child session live summaries, and token/rate/recent-call usage.

## Documentation Guide

- [Quick Start](./getting-started.md) — requirements, install, dev startup, first-run and usage flows
- [Architecture Design](./desktop-design.md) — layers, connection, protocol surface, data ownership, packaging
- [Environment Setup](./electron-setup.md) — Electron binary download troubleshooting, `path.txt`
- [CDP Debugging](./cdp-debug.md) — debugging the renderer over Chrome DevTools Protocol

For contributor rules, startup and pitfalls, read `AGENTS.md` in the repository root.
