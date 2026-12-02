import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/14/admin/job-notices/settings",
}));

vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({
    site: { id: 14, name: "College of Informatics" },
    enabledModuleCodes: ["JOB_NOTICE_BOARD"],
    permissions: ["sites.update"],
  }),
}));

import { SiteJobNoticesNav } from "./site-job-notices-nav";
import { sectionByKey, sectionDecision, visibleSiteSections } from "./site-admin";

describe("Job Notices navigation", () => {
  it("exposes Overview, All Vacancies, Add Vacancy, Categories and Settings links", () => {
    render(
      <SiteJobNoticesNav
        title="Job Notice Board Settings"
        description="Configure Job Notice Board for College of Informatics."
      />,
    );
    expect(screen.getByRole("navigation", { name: "Job Notices" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Overview" }).getAttribute("href")).toBe(
      "/sites/14/admin/job-notices/overview",
    );
    expect(screen.getByRole("link", { name: "All Vacancies" }).getAttribute("href")).toBe(
      "/sites/14/admin/job-notices",
    );
    expect(screen.getByRole("link", { name: "Add Vacancy" }).getAttribute("href")).toBe(
      "/sites/14/admin/job-notices/new",
    );
    expect(screen.getByRole("link", { name: "Categories" }).getAttribute("href")).toBe(
      "/sites/14/admin/job-notices/categories",
    );
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe(
      "/sites/14/admin/job-notices/settings",
    );
  });

  it("shows Job Notices in the Site sidebar only when JOB_NOTICE_BOARD is enabled for a Site Admin", () => {
    expect(
      sectionDecision(sectionByKey("job-notices"), {
        enabledModuleCodes: ["JOB_NOTICE_BOARD"],
        permissions: ["sites.update"],
      }),
    ).toBe("visible");
    expect(
      sectionDecision(sectionByKey("job-notices"), {
        enabledModuleCodes: ["PAGES"],
        permissions: ["sites.update"],
      }),
    ).toBe("module_disabled");
    expect(
      sectionDecision(sectionByKey("job-notices"), {
        enabledModuleCodes: ["JOB_NOTICE_BOARD"],
        permissions: ["sites.view"],
      }),
    ).toBe("permission_denied");
    expect(
      visibleSiteSections({
        enabledModuleCodes: ["PAGES"],
        permissions: ["sites.update"],
      }).map((section) => section.key),
    ).not.toContain("job-notices");
    expect(
      visibleSiteSections({
        enabledModuleCodes: ["JOB_NOTICE_BOARD"],
        permissions: ["sites.update"],
      }).map((section) => section.key),
    ).toContain("job-notices");
  });
});
