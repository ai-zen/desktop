interface ParsedVersion {
  core: number[];
  pre: string[];
}

const NUMERIC = /^\d+$/;

export function parseVersion(version: string): ParsedVersion | null {
  if (typeof version !== "string") return null;
  const trimmed = version.trim().replace(/^v/i, "");
  if (!trimmed) return null;
  const plus = trimmed.indexOf("+");
  const noBuild = plus >= 0 ? trimmed.slice(0, plus) : trimmed;
  const dash = noBuild.indexOf("-");
  const coreText = dash >= 0 ? noBuild.slice(0, dash) : noBuild;
  const preText = dash >= 0 ? noBuild.slice(dash + 1) : "";

  const parts = coreText.split(".");
  if (!parts.every((part) => NUMERIC.test(part))) return null;
  return { core: parts.map(Number), pre: preText ? preText.split(".") : [] };
}

function compareIdentifier(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a);
  const bNumeric = NUMERIC.test(b);
  if (aNumeric && bNumeric) return Number(a) - Number(b);
  if (aNumeric) return -1;
  if (bNumeric) return 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;

  const coreLength = Math.max(pa.core.length, pb.core.length);
  for (let i = 0; i < coreLength; i += 1) {
    const diff = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }

  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;

  const preLength = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < preLength; i += 1) {
    const left = pa.pre[i];
    const right = pb.pre[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const diff = compareIdentifier(left, right);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function pickNewest(versions: Iterable<string>): string | undefined {
  let newest: string | undefined;
  for (const version of versions) {
    if (!parseVersion(version)) continue;
    if (newest === undefined || (compareVersions(version, newest) ?? 0) > 0) newest = version;
  }
  return newest;
}
