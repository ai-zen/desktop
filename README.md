# @ai-zen/desktop

AI-Zen Desktop — a multi-workspace, multi-session AI workbench (Electron + Vue 3 + Element Plus), rewritten on top of the AI-Zen 2.0 host (`@ai-zen/agents-sdk` / `@ai-zen/agents-host`).

> Agents and developers should read [AGENTS.md](./AGENTS.md) first (working rules, architecture, startup/debug notes, pitfalls). Chinese docs: [README.zh.md](./README.zh.md).

## Architecture

| Layer | Technology |
|-------|------------|
| Main process | Electron 43 (Node 24) + TypeScript + rolldown bundle (ESM) |
| Renderer | Vue 3 + Vite + Pinia + Element Plus |
| Streaming Markdown | markdown-it + highlight.js (on-demand languages, synchronous) |
| Host | `@ai-zen/agents-host` 2.0 (bundled as `dist/host.mjs` and launched by the main process when needed) |
| Client connection | `@ai-zen/agents-sdk/server-client` (`connectHost`, `ensureHost`, `localHostOf`, `localToken`) + tRPC routes/subscriptions |

The desktop no longer keeps local business data. Workspaces, sessions, messages, assistants, the model catalog, settings, MCP configuration, plugins and credentials all live in the 2.0 host under `<data root>/v2/`. The only local file the desktop writes is `<data root>/desktop/connection.json` (mode 600, atomic write).

```
desktop/
├── packages/
│   ├── main/     Electron shell, connection state machine, tRPC bridge
│   ├── render/   Vue 3 UI (connection views, chat, settings center)
│   └── shared/   IPC contract types and address normalization (pure, no runtime)
├── scripts/dev.mjs
└── AGENTS.md
```

### main process

- `src/server/hostLayer.ts`: builds one connection layer from `@ai-zen/agents-sdk/server-client`.
  - local: `ensureHost` + discovery file `<data root>/v2/run/host.json` + local token `<data root>/v2/run/token`.
  - remote: explicit address + credential (loopback may fall back to the local token); never launches a local host.
  - generic procedure invocation and subscriptions over the tRPC client; loss detection reconnects.
- `src/connection/settings.ts`: reads/writes/validates `<data root>/desktop/connection.json`
  (`{ "mode": "local" }` or `{ "mode": "remote", "url": "...", "token"?: "..." }`); unreadable file = never configured.
- `src/connection/controller.ts`: `unset` / `connecting` / `ready` / `error` state machine with finite retry (1s / 2s / 5s, max 3 retries) and atomic layer rebuild.
- `src/app.ts` / `src/preload.ts`: window/menu, five connection channels (`connection:get/save/test/state/reconnect`), generic host bridge (`host:invoke`, `host:subscribe`, `host:unsubscribe`, push channel `host:event`), directory dialog and window controls.

### renderer

- `src/apis/host.ts` + `src/apis/index.ts`: typed wrappers over the host bridge; every business call is a 2.0 tRPC route or subscription (`session.*`, `workspace.*`, `agents.*`, `settings.*`, `models.*`, `mcp.*`, `userPlugins.*`, `credentials.*`, `handoff.*`, `form.*`, `notice.*`).
- `src/lib/sessionMirror.ts`: projection of `session.open` + `session.update` frames (messages, streams, inbox, forms, notices, async tasks, gates, handoff, session row).
- `src/lib/sessionClient.ts`: session lifecycle (open, subscribe, wake on `session-missing`, attendance, reattach, mutations).
- `src/lib/status.ts`: message text merge, phase line, model/thinking/usage/rate status, token rate meter, session labels.
- `src/stores/`: connection, UI options/config, workspaces, session list (`session.watch`), active chat session.
- `src/views/`: setup (first run), status (connection), guide (first workspace), main (sidebar + chat panel with forms/inbox/gates/notices/status bar/async task line), settings (connection + general/models/agents/MCP/plugins/credentials).

## Development (Windows real machine)

```bash
pnpm dev
```

Combines `vite` (renderer HMR), `rolldown --watch` (main), `nodemon` (restart Electron) and Electron with `--remote-debugging-port=9222`. The renderer loads `http://localhost:5173`.

Data root: `AI_ZEN_DIR` if set, otherwise `~/.ai-zen`.

## Validation

```bash
pnpm typecheck   # shared/main tsc + render vue-tsc
pnpm test        # main + render vitest
pnpm build       # render Vite build + main rolldown build (copies host.mjs)
```

Local package dependencies point to the sibling repository: `link:../../../agents/packages/{core,sdk,host}`. Build those packages first if their `dist/` is missing.

Electron GUI verification is listed in [TODO.md](./TODO.md); it is performed on Windows by the repository owner.
