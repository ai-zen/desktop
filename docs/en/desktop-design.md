---
title: Architecture Design
description: AI-Zen Desktop 2.0 layers, connection, protocol surface, data ownership and packaging
outline: deep
---

# Architecture Design

## 1. Position: Desktop Shell + 2.0 Host

Desktop is the **desktop shell** of AI-Zen 2.0: window, native directory picker and the IPC bridge belong to the desktop; workspaces, session execution (agent loop, model requests, tools, archives), the model catalog, settings, MCP, plugins, credentials and assets all belong to the **2.0 host** (`@ai-zen/agents-host`). The desktop is a thin client: it runs no agent and keeps no local business database; it holds one tRPC connection to the host and translates UI actions into 2.0 route calls and subscriptions.

A crashed desktop does not lose sessions (the host still has them); when the host restarts, the desktop reconnects and reloads data; "what state is this session in" has one answer, on the host.

## 2. Three Packages

```
packages/
├── main/     Electron main process (rolldown bundle, ESM)
├── render/   Vue 3 renderer (Vite; calls host routes + subscriptions)
└── shared/   IPC contract types + address normalization (pure, no runtime)
```

Dependency direction: `render → shared`, `main → shared + @ai-zen/agents-sdk/server-client`. The renderer does not import main; its imports from 2.0 sdk/core are type-only.

## 3. Main Process Layers

```
packages/main/src/
├── main.ts               entry: new DesktopApp().start()
├── app.ts                DesktopApp: window / menu / IPC / directory dialog / event pushes
├── config.ts             AI_ZEN_DIR (resolveDataRoot(): AI_ZEN_DIR wins, else ~/.ai-zen)
├── preload.ts            contextBridge exposes window.electronAPI
├── connection/
│   ├── settings.ts       read/write/validate <data root>/desktop/connection.json, 0600 atomic write
│   └── controller.ts     ConnectionController: unset / connecting / ready / error + finite retry
└── server/
    └── hostLayer.ts      one connection layer on @ai-zen/agents-sdk/server-client:
                          connectHost / ensureHost / localHostOf / localToken,
                          generic procedure calls and subscriptions, handshake, loss detection
```

Two hard boundaries:

- **`server/hostLayer.ts` does not touch Electron**: local launch only temporarily sets `ELECTRON_RUN_AS_NODE`; windows, menus, `dialog` and `webContents.send` live only in `app.ts`.
- **The desktop writes only connection settings**: `<data root>/desktop/connection.json` is the only local persistence. Workspaces, sessions, settings, models, agents, MCP, plugins, credentials and assets are persisted by the host under `<data root>/v2/`.

### Startup order: window first, connection after

```
await app.whenReady()
nativeTheme / Menu
registerIpc()                 ← before the window: the renderer invokes on mount
createMainWindow()            ← window appears first
void connection.start()       ← background connect, not awaited
```

- IPC is registered before the window so the renderer can query connection state and load data on mount.
- The window does not wait for the connection: an unreachable host still shows the window, with the status screen inside it.
- `connection.start()` failures are logged and handled by the state machine's retry.

## 4. Connection

### One connection layer (`server/hostLayer.ts`)

Built by `createHostLayer({ dataRoot, mode, url?, token? })` and rebuilt atomically on every attempt:

- **Local mode**: `ensureHost(paths, { entry })` reads discovery file `<data root>/v2/run/host.json`; if no live host exists it launches the bundled `dist/host.mjs` with `ELECTRON_RUN_AS_NODE=1`. Then `localHostOf(paths)` gives the address and local token.
- **Remote mode**: address normalized by `normalizeServerAddress` (no scheme defaults to `ws://`, `http/https` map to `ws/wss`); an explicit credential wins; blank falls back to the local `<data root>/v2/run/token` only for loopback addresses. Remote mode **never launches** a local host.
- **Handshake**: `host.initialize` provides `protocolVersion` and `versions.host`; failures are logged without blocking the connection.
- **Invoke and subscribe**: `invoke(path, kind, input)` walks the tRPC client and runs query/mutate; `subscribe(id, path, input, sink)` tracks subscriptions and pushes `host:event` frames to the renderer.
- **Loss detection**: the WebSocket staying away from `pending` for over 15 seconds triggers a reconnect; local mode polls the discovery file and process liveness every 2 seconds and also reconnects when the host exits or changes address.

### Connection settings (`connection/settings.ts`)

The only local file `<data root>/desktop/connection.json`:

```json
{ "mode": "local" }
```

```json
{ "mode": "remote", "url": "wss://example.com/ai-zen", "token": "…" }
```

- Mode `0600`, atomic write via temp file + rename.
- Reads accept legacy `serverUrl` / `serverToken`; writes normalize to `url` / `token`.
- Unreadable files (missing, broken JSON, invalid fields) return `null` = **never configured**, driving the first-run setup screen instead of silently falling back to local.

### State machine (`connection/controller.ts`)

- `unset`: no readable `connection.json`; no layer is built and the UI shows the setup guide.
- `connecting`: first attempt or retry wait; `attempt` (0 = first) and `nextRetryInMs` distinguish phases.
- `ready`: connected, with host-reported `protocol` / `version` and a connection label (local "本机服务端" or the remote address, never credentials).
- `error`: terminal state after retries are exhausted, with a human-readable message; only manual Retry / Save & reconnect remains.

**Finite retry**: up to 3 retries after the first failure with 1s / 2s / 5s backoff. Each attempt `swap()`s the old layer for a new one so subscriptions and listeners never leak. `save()` validates, writes settings, bumps the generation and connects the new layer; a write failure leaves the current connection untouched.

### Switching connections

The settings "Connection" section and the setup screen share the same actions:

- **Test connection**: probes the candidate address and credential without writing settings or affecting the current connection.
- **Save & reconnect**: switches immediately; in-flight answers are interrupted. On success all host data (endpoints, models, agents, settings, workspaces, session list) is reloaded.

## 5. Protocol Surface

Business calls go through the generic host bridge; there is no legacy service dispatch:

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `host:invoke` | render → main | `(path, kind, input)` calls a 2.0 query/mutate route |
| `host:subscribe` / `host:unsubscribe` | render → main | subscribe / unsubscribe by client-generated id |
| `host:event` | main → render | subscription frames `{ id, kind: "data" \| "error" \| "complete", ... }` |
| `connection:get` / `save` / `test` / `state` / `reconnect` | render → main | read, test, query, manually reconnect |
| `connection:state` | main → render | connection state pushes |
| `dialog:selectDirectory` / `dialog:defaultDirectory` | render → main | native directory picker / default desktop directory |
| `window:*` | render → main | frameless window controls |

Routes wrapped in `packages/render/src/apis/index.ts`:

| Prefix | Purpose |
|--------|---------|
| `workspace.*` | list/create/rename/remove/reload, `workspace.files` (file list for `@` mentions) |
| `session.*` | list/create/`open`/`update` subscription/`watch` subscription/`push`/inbox/cancel/continue/gates/close/wake/rename/pin/retitle/model/thinking/rewind/delete/attend/auto-handoff/thresholds/gc |
| `handoff.*` / `form.*` / `notice.*` | handoff start/cancel, form list/answer, notice list/clear/delete |
| `agents.*` / `settings.*` / `models.*` | agent definitions, settings read/write, endpoints/text models/image models |
| `mcp.*` / `userPlugins.*` / `credentials.*` | MCP config (plus status/test), user plugins, host tokens |
| `asset.*` | `asset.upload`, `asset.get`, `asset.list` |
| `search.*` | `search.messages`, `search.sessions` |
| `upgrades.upgrade` | upgrade host to an explicit version |

`host:invoke` returns `{ ok: true, value }` or `{ ok: false, error: { message, hostCode? } }`; `HostRpcError` preserves `hostCode` (for example `session-missing` drives wake/reattach).

## 6. Renderer Layers

```
packages/render/src/
├── main.ts             Vue entry (Pinia / ElementPlus / icons)
├── App.vue             root: TitleBar + view routing; watches connection and initializes on ready
├── apis/
│   ├── host.ts         HostRpcError, hostQuery / hostMutate / hostSubscribe
│   └── index.ts        typed wrappers for all used 2.0 routes and subscriptions
├── lib/
│   ├── sessionMirror.ts  projection of session.open + session.update (pure, tested)
│   ├── sessionClient.ts  session lifecycle (open, subscribe, wake, attend, reattach, mutations)
│   ├── status.ts         text merge, phase line, model/thinking/usage/rate, labels, rate meter
│   ├── mention.ts        @ mention parsing, path scoring and ranking (tested)
│   ├── version.ts        version parsing/comparison and newest selection (tested)
│   └── formatting.ts     asset content section helpers (tested)
├── components/         TitleBar, MarkdownContent, EndpointFields, MessageAssets
├── composables/        useMessageWindow, useAutoScroll
├── stores/             connection / ui / workspace / sessions / chat
└── views/              setup, status, onboarding, guide, main, settings
```

### View routing (`App.vue`)

Priority chain:

```
settings → first-run setup (unset) → connection status (not ready) → API key onboarding (no key) → guide / main
```

- **Settings is always reachable**: it is the recovery path and the user is never pulled out of it by state changes.
- **Setup**: shown when `connection.json` cannot be read; choose local or remote and connect.
- **Status**: `connecting` shows retry progress; `error` shows the reason with Retry / Go to Settings.
- **API key onboarding**: after connecting, if no endpoint has an `api_key`, the credentials screen appears; its form is shared with the settings Models section.
- **guide / main**: the first workspace guide when there are no workspaces, otherwise the main UI.

### Data loading

On `connectionStore.isReady` flipping `false → true`, initialization runs once: load endpoints, text/image models, agents, settings, workspaces, and start `session.watch`. When the connection drops, subscriptions stop, the active session closes and the initialized flag resets; reconnecting runs initialization again.

`connectionStore.save()` / `refreshServerData()` reload the same data after switching connections.

### Session mirror and connection (`sessionMirror.ts` / `sessionClient.ts`)

- `SessionMirror` is a pure state machine: applies the `session.open` view, then folds `session.update` frames into a snapshot (messages, streaming chunks, state, gates, inbox, forms, notices, async tasks, handoff, session row). Frames arriving before open are buffered.
- `SessionConnection` subscribes to `session.update`: on `session-missing` it calls `session.wake` and reopens; stream loss retries with 250ms / 500ms / 1s / 2s / 4s / 5s backoff; switching or disposing reports `session.attend(false)`.
- The renderer only subscribes to the active session; `stores/sessions.ts` keeps the full list live through `session.watch` (snapshot / changed / removed).
- Sending goes through `session.push`; with attachments the content is assembled as `[{ type: "text", text }, { type: "asset", asset_id }, ...]`.

### Status and interaction

- `lib/status.ts`: merge whole messages with streaming deltas, compute the phase line, model/thinking source, context and total usage, rate meter, session labels.
- The status bar shows model, thinking level, context usage, rate, gates and queue hints; the async tasks line comes from `_async_tasks`.
- `FormPrompt` renders forms (blocking/non-blocking, string/enum/number/integer/boolean/array, required validation, accept/decline/cancel).
- Input area: Enter sends, Shift+Enter inserts a newline; sending while working queues input; `Ctrl+C` stops (keeps copy when text is selected), `Ctrl+R` continues when the output gate is paused, `Esc` stops / cancels handoff / clears input.
- Images: selected or pasted images show thumbnails first, are uploaded one by one via `asset.upload` (with `session_id`), and their `asset_id`s are sent with the text; message bubbles fetch images via `asset.get`.
- `@` file completion: typing `@` calls `workspace.files` (polling while the host is scanning), ranks paths locally and inserts `@path` on Enter/Tab/click.
- Search: the sidebar search box calls `search.sessions` and `search.messages`; hits open the corresponding session.
- Settings center: connection, host upgrade, general, models, agents, MCP, plugins, credentials and schedules; MCP shows connection state and a test button, endpoints show API key state.
- Extended panels and global entries: sidebar "Needs you" inbox (forms / handoff confirmation / notices and failures / async task completion, silent for the active session) and search box; right-side chat panel tabs lineage / usage / context; `Cmd/Ctrl+K` command palette; `Ctrl/Cmd+Shift+Space` mini ask window (main creates a frameless window that calls `session.push` through the same host bridge).
- Extra main IPC: `app:info` (data root / memory file / log / database / host file paths), `attention:update` (renderer pushes aggregated items, main updates tray and system notifications and opens sessions via `attention:open`), `mini:context` / `mini:setActive` / `mini:hide` (mini window context and hiding).

## 7. Data Ownership

```
<data root>/
├── desktop/                     the only place the desktop writes
│   └── connection.json          connection settings (local / remote + url + token, 0600)
└── v2/                          the 2.0 host data generation
    ├── ai-zen.db                SQLite (workspaces, sessions, messages, assets index, search…)
    ├── assets/                  asset bytes
    ├── settings.json            settings
    ├── models.json              model catalog overrides
    ├── agents/                  agent definitions
    ├── plugins/ + plugins.json  user plugins
    ├── memory/                  memory
    ├── logs/app.log             host log (including spawned output)
    └── run/                     how to find the host
        ├── host.json            discovery file (url / pid / version)
        ├── app.lock             single-instance lock
        ├── token                local token (0600)
        └── next-version.json    upgrade version pin
```

The desktop only reads `host.json` and `token` under `<data root>/v2/run/` (through the SDK) and only writes `desktop/connection.json`. Session reclaim, idle grace periods and `session.close` belong to the host.

## 8. Packaging and Distribution

**Tooling**: electron-builder 26.18.0; project directory `packages/main`.

**Commands** (from the `desktop/` root):

```bash
pnpm run pack   # unpacked directory: release/linux-unpacked/
pnpm dist       # distributable package
```

`pack` collides with pnpm's own `pnpm pack`, so run `pnpm run pack`.

**Metadata**:

- `packages/main/package.json`: `version`, `description`, `type: module`, `main: dist/main.mjs`;
- `packages/main/electron-builder.yml`: `appId` / `productName` / `executableName`, `files: dist/**`, output `../../release`, reuse the local Electron binary.

**Artifact**:

```
release/
└── linux-unpacked/
    ├── ai-zen-desktop             Electron executable (also the Node runtime for the host)
    └── resources/app.asar         dist/ + package.json
```

Key files in the asar:

```
/dist/main.mjs      main entry (ESM, everything except electron inlined)
/dist/host.mjs      bundled 2.0 host (self-contained ESM copied from @ai-zen/agents-host/dist/cli.js)
/dist/preload.js    contextBridge
/dist/static/…      renderer output (Vite base: "./")
/package.json       type: module + main: dist/main.mjs
```

- `host.mjs` must sit beside `main.mjs`: `hostLayer.ts` derives the sibling path from `import.meta.url`; Electron runs it with `ELECTRON_RUN_AS_NODE=1`, and asar paths work without `asarUnpack`.
- The packaged host relies on Electron's built-in Node features such as `node:sqlite`; client machines do not need Node.js / npm installed.
- Renderer loading: development uses `http://localhost:5173`; otherwise `loadFile(dist/static/index.html)`.

**Not done yet**: app icons, `author` / `desktopName`, macOS and Windows targets.

## 9. Testing

- `packages/main`: `connection/settings.test.ts` (read/write, 0600, unreadable → null, legacy fields) and `connection/controller.test.ts` (state machine, backoff retries, save/reconnect/lost, layer rebuild); all dependencies are injected fake layers and schedulers with no network.
- `packages/render`: `lib/sessionMirror.test.ts` (open, buffering, updates, rewind removal), `lib/status.test.ts` (text merge, phase, model/thinking/usage/rate, labels), `lib/mention.test.ts`, `lib/version.test.ts`, `lib/formatting.test.ts`.
- On the Linux server only `pnpm typecheck`, `pnpm test` and `pnpm build` run; Electron GUI and real-host end-to-end checks happen on the Windows real machine, tracked in `TODO.md`.
