---
title: CDP Debugging
description: Debugging the desktop renderer with Chrome DevTools Protocol and the electron-devtools MCP
---

# CDP Remote Debugging Guide

Electron starts with `--remote-debugging-port=9222`, enabling the Chrome DevTools Protocol (`pnpm dev` and `packages/main/package.json`'s `start` both pass it).

## Recommended: electron-devtools MCP

`.mcp.json` configures `electron-devtools` (chrome-devtools MCP with `--browserUrl http://127.0.0.1:9222`). Typical sequence:

1. `list_pages` to get the pageId (title `AI-Zen Desktop`, URL `http://localhost:5173/`)
2. `take_snapshot` to get element uids
3. `click` / `fill` / `press_key` to interact

Notes:

- pageIds change after every Electron restart; call `list_pages` again.
- Perform an action before inspecting `list_console_messages` / `list_network_requests`.
- The tool only covers the renderer; main process logs go to Electron stdout, host logs to `<data root>/v2/logs/app.log`.
- Do not screenshot with non-vision models; delete temporary screenshots afterwards (`preview-*.png` is gitignored).

## Manual Debugging

### DevTools in a browser

```
http://127.0.0.1:9222/json
```

Open `devtoolsFrontendUrl` from the returned JSON list.

### Raw CDP over WebSocket (Node.js ≥ 21)

```js
const ws = new WebSocket("ws://127.0.0.1:9222/devtools/page/{PAGE_ID}");

let id = 0;
function send(method, params = {}) {
  ws.send(JSON.stringify({ id: ++id, method, params }));
}

ws.onopen = () => {
  send("Runtime.evaluate", {
    expression: `document.body.innerHTML.substring(0, 3000)`,
  });
};

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.result) console.log(msg.result);
};
```

> Node.js ≥ 21 ships `globalThis.WebSocket`; no `ws` package needed.

## Common CDP Methods

| Method | Purpose |
|--------|---------|
| `DOM.getDocument` | Fetch the DOM tree |
| `Runtime.evaluate` | Evaluate JavaScript |
| `Page.captureScreenshot` | Capture a screenshot |
| `Console.enable` | Listen to console logs |
| `Network.enable` | Listen to network requests |

## Notes

- Default port is `9222`; `ECONNREFUSED 127.0.0.1:9222` means the app was not started with `--remote-debugging-port=9222` or is not running.
- Always use pageId / uid values from the latest tool call.
- Terminate leftover Electron / dev processes after debugging to free the port.
