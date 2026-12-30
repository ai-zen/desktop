import { describe, expect, it } from "vitest";

import { extractMention, mentionInsertText, rankPaths } from "./mention.js";

function file(path: string) {
  return { path };
}

describe("extractMention", () => {
  it("finds the active mention at the cursor", () => {
    const text = "看看 @src";
    expect(extractMention(text, text.length)).toEqual({ query: "src", start: 3, end: 7 });
  });

  it("ignores @ inside an email address", () => {
    expect(extractMention("mail me@example.com", 17)).toBeNull();
  });

  it("returns an empty query right after @", () => {
    expect(extractMention("@", 1)).toEqual({ query: "", start: 0, end: 1 });
  });
});

describe("mention insertion and ranking", () => {
  it("inserts the full path with @", () => {
    expect(mentionInsertText("src/tui/chat.tsx")).toBe("@src/tui/chat.tsx");
  });

  it("ranks prefix and basename matches ahead of scattered matches", () => {
    const entries = [file("src/deep/other.ts"), file("src/app.ts"), file("docs/app-guide.md")];
    const ranked = rankPaths("app", entries).map((entry) => entry.path);
    expect(ranked[0]).toBe("src/app.ts");
    expect(ranked).toContain("docs/app-guide.md");
  });
});
