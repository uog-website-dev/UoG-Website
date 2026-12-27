import { describe, expect, it } from "vitest";

import { whoswhoMenuLinks } from "@/public-menus";

describe("Who's Who portal menu", () => {
  it("keeps the default links when no portal menu is published", () => {
    expect(whoswhoMenuLinks(undefined)).toBeNull();
    expect(whoswhoMenuLinks([])).toBeNull();
  });

  it("uses top-level links and the links inside a heading group", () => {
    expect(whoswhoMenuLinks([
      { label: "Home", href: "/whoswho", children: [] },
      { label: "Explore", href: "", children: [
        { label: "Directory", href: "/whoswho/directory", children: [] },
        { label: "Retired", href: "/whoswho/old", children: [], unavailable: true },
      ] },
      { label: "Apply", href: "/whoswho/apply", children: [] },
    ])).toEqual([["/whoswho", "Home"], ["/whoswho/directory", "Directory"], ["/whoswho/apply", "Apply"]]);
  });
});
