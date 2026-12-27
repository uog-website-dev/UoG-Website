import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { WhoApplicationSheet } from "./public-whoswho-sheet";

describe("WhoApplicationSheet", () => {
  it("prints the site letterhead, application title, and application number", () => {
    render(
      <PublicSiteBrandingProvider site={{ ...EMPTY_SITE, name: "Addis Ababa University", displayName: "Addis Ababa University" }}>
        <WhoApplicationSheet
          record={{
            reference_number: "UOG-WW-2026-000014",
            status_label: "In review",
            full_name: "Hana Bekele",
            professional_title: "Professor",
            gender: "Female",
            submitted_at: "2026-12-20T08:00:00Z",
          }}
        />
      </PublicSiteBrandingProvider>,
    );

    expect(screen.getByRole("img", { name: "Addis Ababa University logo" })).toBeTruthy();
    expect(screen.getByText("Addis Ababa University")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Who's Who Application" })).toBeTruthy();
    expect(screen.getByText("UOG-WW-2026-000014")).toBeTruthy();
    expect(screen.getAllByText("Hana Bekele").length).toBeGreaterThan(0);
    expect(screen.getByText("20 December 2026")).toBeTruthy();
  });
});
