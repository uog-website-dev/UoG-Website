import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PublicStaffProfile } from "@uog/types";

vi.mock("@uog/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@uog/ui")>()),
  usePublicSiteBranding: () => ({ id: 1, modules: { staffDirectory: true }, staffDirectory: { publicListPath: "/staff" } }),
}));
vi.mock("@/public-menus", () => ({ usePublicBreadcrumbTitle: () => undefined }));

import { PublicStaffProfileView } from "./public-staff-detail";
import { staffCategoryLabel, staffInitials, staffMonthYear } from "./public-staff-shared";

const profile = {
  id: "p-1",
  slug: "ada-lovelace",
  display_name: "Dr. Ada Lovelace",
  full_name: "Ada Lovelace",
  category: "FACULTY",
  professional_title: "Dean of Computing",
  home_site: 1,
  institutional_email: "ada@uog.edu.et",
  affiliations: [
    { organization: 5, organization_name: "College of Informatics", is_primary: true, position: "Dean", rank: "Professor", affiliation_type: "PRIMARY_APPOINTMENT", sort_order: 0 },
  ],
  biography: "<p>Leads the college.</p>",
  research_keywords: ["Algorithms"],
  social_links: [
    { platform: "LINKEDIN", url: "https://www.linkedin.com/in/ada" },
    { platform: "GITHUB", url: "https://github.com/ada" },
  ],
} as unknown as PublicStaffProfile;

describe("Public staff profile", () => {
  it("shows the header, contact actions, affiliation link and social media", () => {
    render(<PublicStaffProfileView profile={profile} />);

    expect(screen.getByRole("heading", { level: 1, name: "Dr. Ada Lovelace" })).toBeTruthy();
    expect(screen.getByText("AL")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Email/ })[0]!.getAttribute("href")).toBe("mailto:ada@uog.edu.et");
    expect(screen.getAllByRole("link", { name: "College of Informatics" })[0]!.getAttribute("href")).toBe("/staff?organization=5");

    const social = screen.getByRole("heading", { name: "Social media" }).closest("section, div[class]")!.parentElement!;
    const linkedin = within(social).getByRole("link", { name: "Dr. Ada Lovelace on LinkedIn (opens in a new tab)" });
    expect(linkedin.getAttribute("href")).toBe("https://www.linkedin.com/in/ada");
    expect(linkedin.getAttribute("rel")).toContain("noopener");
    expect(within(social).getByRole("link", { name: /on GitHub/ })).toBeTruthy();
  });

  it("omits the social media card when no links are public", () => {
    render(<PublicStaffProfileView profile={{ ...profile, social_links: undefined }} />);
    expect(screen.queryByRole("heading", { name: "Social media" })).toBeNull();
  });
});

describe("Staff display helpers", () => {
  it("skips titles in initials and labels categories in plain words", () => {
    expect(staffInitials("Mr. Abebe Tesfaye")).toBe("AT");
    expect(staffInitials("Tewodros Alemu Tiruneh (Ass. Professor)")).toBe("TT");
    expect(staffCategoryLabel("ADMINISTRATIVE")).toBe("Administrative staff");
    expect(staffMonthYear("2020-01-15")).toBe("Jan 2020");
    expect(staffMonthYear("2018")).toBe("2018");
  });
});
