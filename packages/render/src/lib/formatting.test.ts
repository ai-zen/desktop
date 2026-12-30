import { describe, expect, it } from "vitest";

import { assetSectionsOf, withAssetSections } from "./formatting.js";

describe("asset content helpers", () => {
  it("leaves plain text untouched when there are no assets", () => {
    expect(withAssetSections("hello", [])).toBe("hello");
  });

  it("appends asset sections after the text", () => {
    expect(withAssetSections("look", ["a1", "a2"])).toEqual([
      { type: "text", text: "look" },
      { type: "asset", asset_id: "a1" },
      { type: "asset", asset_id: "a2" },
    ]);
    expect(withAssetSections("", ["a1"])).toEqual([{ type: "asset", asset_id: "a1" }]);
  });

  it("extracts asset sections with label and dimensions", () => {
    expect(
      assetSectionsOf([
        { type: "text", text: "hi" },
        { type: "asset", asset_id: "a1", label: "cat.png", width: 10, height: 20 },
        { type: "asset", asset_id: "" },
      ]),
    ).toEqual([
      { asset_id: "a1", label: "cat.png", width: 10, height: 20 },
      { asset_id: "" },
    ]);
    expect(assetSectionsOf("plain")).toEqual([]);
  });
});
