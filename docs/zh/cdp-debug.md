---
title: CDP 调试
description: 通过 Chrome DevTools Protocol 与 electron-devtools MCP 调试 Desktop 渲染进程
---

# CDP 远程调试指南

Electron 启动时通过 `--remote-debugging-port=9222` 开启 Chrome DevTools Protocol（`pnpm dev` 与 `packages/main/package.json` 的 `start` 均已带上）。

## 推荐方式：electron-devtools MCP

项目 `.mcp.json` 已配置 `electron-devtools`（chrome-devtools MCP，`--browserUrl http://127.0.0.1:9222`）。典型顺序：

1. `list_pages` 拿到 pageId（页面标题 `AI-Zen Desktop`，URL `http://localhost:5173/`）
2. `take_snapshot` 拿到元素 uid
3. `click` / `fill` / `press_key` 操作

注意：

- Electron 重启后 pageId 会全部变化，重新 `list_pages`。
- 控制台与网络先做动作，再 `list_console_messages` / `list_network_requests`。
- 工具只覆盖渲染进程；主进程日志在 Electron stdout，宿主日志在 `<数据根>/v2/logs/app.log`。
- 非视觉模型不要截图；确需截图的临时产物用完即删（`preview-*.png` 已在 `.gitignore`）。

## 手动调试方式

### 浏览器访问 DevTools

```
http://127.0.0.1:9222/json
```

返回 JSON 列表，点击 `devtoolsFrontendUrl` 打开完整 DevTools。

### 通过 WebSocket 直接调用 CDP（Node.js ≥ 21）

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

> Node.js ≥ 21 内置 `globalThis.WebSocket`，无需安装 `ws` 包。

## 常用 CDP 方法

| 方法 | 用途 |
|------|------|
| `DOM.getDocument` | 获取完整 DOM 树 |
| `Runtime.evaluate` | 执行 JS 代码 |
| `Page.captureScreenshot` | 页面截图 |
| `Console.enable` | 监听控制台日志 |
| `Network.enable` | 监听网络请求 |

## 注意事项

- 端口默认 `9222`；`ECONNREFUSED 127.0.0.1:9222` 表示应用没带 `--remote-debugging-port=9222` 启动或没启动。
- pageId 与 uid 以当次工具返回为准；Electron 重启后需要重新获取。
- 使用完记得关闭残留的 Electron / dev 进程，避免端口占用。
