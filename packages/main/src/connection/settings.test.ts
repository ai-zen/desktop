import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  connectionLabel,
  connectionSettingsPath,
  parseConnectionSettings,
  readConnectionSettings,
  writeConnectionSettings,
} from "./settings.js";

const dirs: string[] = [];

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "aiz-desktop-settings-"));
  dirs.push(dir);
  return connectionSettingsPath(dir);
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("parseConnectionSettings", () => {
  it("accepts local and drops remote fields", () => {
    expect(parseConnectionSettings({ mode: "local", url: "ws://x", token: "t" })).toEqual({
      ok: true,
      settings: { mode: "local" },
    });
  });

  it("normalizes remote addresses and keeps an optional token", () => {
    expect(parseConnectionSettings({ mode: "remote", url: "https://example.com/ai-zen" })).toEqual({
      ok: true,
      settings: { mode: "remote", url: "wss://example.com/ai-zen" },
    });
    expect(
      parseConnectionSettings({
        mode: "remote",
        url: "127.0.0.1:8790",
        token: " tok ",
      }),
    ).toEqual({
      ok: true,
      settings: { mode: "remote", url: "ws://127.0.0.1:8790", token: "tok" },
    });
  });

  it("rejects invalid shapes and addresses", () => {
    expect(parseConnectionSettings(null).ok).toBe(false);
    expect(parseConnectionSettings({ mode: "other" }).ok).toBe(false);
    expect(parseConnectionSettings({ mode: "remote" }).ok).toBe(false);
    expect(parseConnectionSettings({ mode: "remote", url: "ftp://x" }).ok).toBe(false);
  });
});

describe("readConnectionSettings / writeConnectionSettings", () => {
  it("returns null when missing or broken", () => {
    const path = tempFile();
    expect(readConnectionSettings(path)).toBeNull();
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "{broken", "utf8");
    expect(readConnectionSettings(path)).toBeNull();
    writeFileSync(path, JSON.stringify({ mode: "remote" }), "utf8");
    expect(readConnectionSettings(path)).toBeNull();
  });

  it("writes 0600 and round-trips", () => {
    const path = tempFile();
    writeConnectionSettings(path, { mode: "remote", url: "127.0.0.1:8790", token: "tok" });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      mode: "remote",
      url: "ws://127.0.0.1:8790",
      token: "tok",
    });
    expect(readConnectionSettings(path)).toEqual({
      mode: "remote",
      url: "ws://127.0.0.1:8790",
      token: "tok",
    });
  });

  it("writing local removes remote address and token from disk", () => {
    const path = tempFile();
    writeConnectionSettings(path, { mode: "remote", url: "wss://example.com", token: "tok" });
    writeConnectionSettings(path, { mode: "local" });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ mode: "local" });
  });

  it("labels never include the token", () => {
    expect(connectionLabel({ mode: "local" })).toBe("本机服务端");
    expect(connectionLabel({ mode: "remote", url: "wss://x", token: "secret" })).toBe("wss://x");
  });
});
