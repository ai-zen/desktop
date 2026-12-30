export interface Mention {
  query: string;
  start: number;
  end: number;
}

const BOUNDARY = new Set([
  "(",
  ")",
  "[",
  "]",
  "{",
  "}",
  "<",
  ">",
  '"',
  "'",
  "`",
  "“",
  "”",
  "‘",
  "’",
  ",",
  "，",
  ":",
  "：",
  ";",
  "；",
  "。",
  "、",
  "！",
  "？",
  "（",
  "）",
  "《",
  "》",
  "【",
  "】",
  "〔",
  "〕",
  "「",
  "」",
  "『",
  "』",
  "…",
  "—",
  "～",
]);

export const MENTION_LIMIT = 50;

function isSpace(ch: string): boolean {
  return ch !== "" && /\s/.test(ch);
}

export function extractMention(text: string, cursor: number): Mention | null {
  const cp = Math.max(0, Math.min(cursor, text.length));
  let i = cp;
  while (i > 0) {
    const ch = text[i - 1]!;
    if (ch === "@") break;
    if (isSpace(ch) || BOUNDARY.has(ch)) return null;
    i -= 1;
  }
  if (i === 0) return null;
  const start = i - 1;

  const prev = start > 0 ? text[start - 1]! : "";
  if (prev && !isSpace(prev) && !BOUNDARY.has(prev)) return null;

  let end = cp;
  while (end < text.length) {
    const ch = text[end]!;
    if (isSpace(ch) || BOUNDARY.has(ch)) break;
    end += 1;
  }

  return { query: text.slice(start + 1, cp), start, end };
}

export function mentionInsertText(path: string): string {
  return `@${path}`;
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function depth(path: string): number {
  let n = 0;
  for (const ch of path) if (ch === "/") n += 1;
  return n;
}

export function scorePath(query: string, path: string): number | null {
  if (!query) return depth(path) * 4 + path.length * 0.05;

  const q = query.toLowerCase();
  const p = path.toLowerCase();
  let pi = 0;
  let score = 0;
  let lastHit = -1;
  for (const ch of q) {
    const hit = p.indexOf(ch, pi);
    if (hit === -1) return null;
    score += hit - pi;
    if (hit === lastHit + 1) score -= 1;
    lastHit = hit;
    pi = hit + 1;
  }

  if (p.startsWith(q)) score -= 200;
  else if (basename(p).startsWith(q)) score -= 40;

  return score + path.length * 0.05 + depth(path) * 2;
}

export function rankPaths<T extends { path: string }>(
  query: string,
  entries: readonly T[],
  limit = MENTION_LIMIT,
): T[] {
  const scored: { entry: T; score: number }[] = [];
  for (const entry of entries) {
    const score = scorePath(query, entry.path);
    if (score !== null) scored.push({ entry, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score || (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0),
  );
  return scored.slice(0, Math.max(0, limit)).map((item) => item.entry);
}
