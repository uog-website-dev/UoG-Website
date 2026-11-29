import { describe, expect, it } from "vitest";
import { PublicLeadershipPage } from "./public-leadership";

describe("PublicLeadershipPage", () => {
  it("exports the public leadership page component", () => {
    expect(typeof PublicLeadershipPage).toBe("function");
  });
});
