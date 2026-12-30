import { describe, expect, it } from "vitest";

import { compareVersions, pickNewest } from "./version.js";

describe("version helpers", () => {
  it("compares core versions and prereleases", () => {
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
    expect(compareVersions("1.3.0", "1.2.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0-alpha.1")).toBe(1);
    expect(compareVersions("1.0.0-alpha.2", "1.0.0-alpha.1")).toBe(1);
    expect(compareVersions("nope", "1.0.0")).toBeNull();
  });

  it("picks the newest parseable tag value", () => {
    expect(pickNewest(["0.9.0", "1.0.0-alpha.23"])).toBe("1.0.0-alpha.23");
    expect(pickNewest(["1.0.0", "1.0.0-alpha.23"])).toBe("1.0.0");
    expect(pickNewest(["9.9.9", "1.0.0-alpha.23"])).toBe("9.9.9");
    expect(pickNewest(["nope", "latest"])).toBeUndefined();
  });
});
