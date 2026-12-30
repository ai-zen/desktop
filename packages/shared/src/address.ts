/**
 * Connection address rules shared by main and renderer.
 *
 * Mirrors cli/src/server-address.ts (2.0): no scheme defaults to ws://, http/https map to
 * ws/wss, only the scheme is swapped so the rest of the address is kept verbatim.
 */

export function normalizeServerAddress(raw: string): string {
  const text = raw.trim();
  if (text === "") throw new Error("请填写服务端地址");
  const withScheme = text.includes("://") ? text : `ws://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw badAddress(raw);
  }
  const scheme = parsed.protocol.replace(/:$/, "");
  if (scheme === "http" || scheme === "ws") return swapScheme(parsed, "ws:");
  if (scheme === "https" || scheme === "wss") return swapScheme(parsed, "wss:");
  throw badAddress(raw);
}

function swapScheme(parsed: URL, scheme: string): string {
  const rest = parsed.href.slice(parsed.protocol.length);
  const bare =
    rest.endsWith("/") && parsed.search === "" && parsed.hash === "" ? rest.slice(0, -1) : rest;
  return `${scheme}${bare}`;
}

export function isLoopbackHost(address: string): boolean {
  const text = address.trim();
  let hostname: string;
  try {
    hostname = new URL(text.includes("://") ? text : `ws://${text}`).hostname;
  } catch {
    return false;
  }
  const host = hostname.replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}

function badAddress(raw: string): Error {
  return new Error(`「${raw}」不是有效的服务端地址`);
}
