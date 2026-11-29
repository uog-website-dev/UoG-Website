import { describe, expect, it } from "vitest";

describe("PublicStaffDirectoryPage module", () => {
  it("exports the directory page component", async () => {
    const mod = await import("./public-staff");
    expect(typeof mod.PublicStaffDirectoryPage).toBe("function");
  });
});
