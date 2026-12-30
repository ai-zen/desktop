---
title: Quick Start
description: Requirements, install, dev startup, first-run flow and core concepts of AI-Zen Desktop 2.0
outline: deep
---

# Quick Start

## Requirements

| Item | Requirement |
|------|-------------|
| Package manager | pnpm (workspace, see `pnpm-workspace.yaml`) |
| Node.js | Node toolchain for development; Electron 43 bundles Node 24.x (used by the packaged host) |
| Platform | Electron is cross-platform; real-machine debugging examples target Windows |
| Sibling repository | `../agents` (`@ai-zen/agents-core` / `@ai-zen/agents-sdk` / `@ai-zen/agents-host`), linked via `link:../../../agents/packages/...` |

## Install

```bash
# in the desktop/ root
pnpm install
```

> If the Electron binary download fails, see [Environment Setup](./electron-setup.md).

## Dev Startup

```bash
pnpm dev
```

- Runs `vite` (renderer HMR) + `rolldown --watch` (main) + `nodemon` (restart Electron on main changes) + Electron with `--remote-debugging-port=9222`.
- In development the renderer loads `http://localhost:5173`.
- Data root: `AI_ZEN_DIR` if set, otherwise `~/.ai-zen`.

> ⚠️ Confirm no dev instance is already running before starting: duplicate vite (5173) or Electron (9222) processes make behavior unpredictable. If one is running, debug it through CDP or terminate the whole process tree first.

## Typecheck, Tests and Build

```bash
pnpm typecheck   # shared / main tsc + render vue-tsc
pnpm test        # main + render vitest
pnpm build       # render Vite build + main rolldown build (copies host.mjs)
```

- Run all three after changing `packages/main/src/**` or `packages/render/src/**`.
- On the Linux server no Electron / browser / resident host is started; real GUI verification items live in `TODO.md`.
- Building requires the `agents` packages (`sdk` / `host` / `core`) to have their `dist/` built.

## Usage Flow

1. **First-run guide**: without `connection.json`, the window shows the setup screen. Choose Local (read/launch the 2.0 host) or Remote (address + credential, with a Test Connection button).
2. **Connection state**: connecting runs in the background. On failure the status screen shows the reason and retry progress (1s / 2s / 5s, up to 3 retries) with Retry / Go to Settings.
3. **API key onboarding**: after connecting, if no endpoint has an API key, the credentials screen appears; fill in the key for any endpoint and save to continue, or open Settings.
4. **Workspace**: the guide screen creates the first workspace (name and directory optional, default desktop); later workspaces can be added, renamed, reloaded or removed from the sidebar.
5. **Chat**: create a session and choose an assistant; messages stream in with collapsible thinking, tool calls and tool results; sending while working queues input; the status bar shows model, thinking level, context usage, rate, gates and async tasks.
6. **Controls**: `Ctrl+C` stops (copy still works with a selection), `Ctrl+R` continues when the output gate is paused, `Esc` stops / cancels handoff / clears input; above the input you can switch model and thinking level, toggle input/output gates and attach images.
7. **`@` mentions**: typing `@` lists workspace files (`workspace.files`); Enter / Tab / click inserts `@path`.
8. **Search**: the sidebar search box queries both sessions and messages (`search.sessions` / `search.messages`); clicking a hit opens that session.
9. **Settings center**: connection, host upgrade, general, models, agents, MCP, plugins, credentials and schedules.

## Core Concepts

- **Host**: the AI-Zen 2.0 host process; the desktop only holds a connection. Stopping the host shows the status screen; when it comes back the desktop reconnects to `ready` and reloads data.
- **Workspace**: `{ id, name, cwd, created_at }`; `cwd` is the session working directory; removing a workspace deletes its sessions.
- **Session**: persisted row (`name`, `agent_id`, `model_id`, `lineage`, `handoff_from`, `pinned`, …) plus runtime state (`alive`, `state`, `queued`, `input_paused`, `output_paused`, `handing_off`, `attended`).
- **Live session events**: `session.open` gives the initial snapshot; `session.update` pushes messages, chunks, state, inbox, gates, forms, notices, async tasks and handoff; `session.watch` pushes session list changes.
- **Model priority**: session `model_id` > agent definition `model_id` > setting `default_model`.
- **Assets**: uploading an image returns an `asset_id`; message content sections send `{ type: "asset", asset_id }` and render the image.
- **Schedules**: `schedule.*` schedules messages on the host with at / every / cron rules targeting an existing or new session.

## References

- [Architecture Design](./desktop-design.md)
- [Environment Setup](./electron-setup.md)
- [CDP Debugging](./cdp-debug.md)
