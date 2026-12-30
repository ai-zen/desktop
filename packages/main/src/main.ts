import { DesktopApp } from "./app.js";

void new DesktopApp()
  .start()
  .catch((error: unknown) => {
    console.error(`桌面端启动失败：${String(error)}`);
  });
