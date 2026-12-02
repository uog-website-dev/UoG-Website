import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchOverview = vi.fn();
const exportCsv = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/14/admin/job-notices/overview",
}));

vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({
    site: { id: 14, name: "College of Informatics", code: "COI" },
    enabledModuleCodes: ["JOB_NOTICE_BOARD"],
    permissions: ["sites.update"],
  }),
}));

vi.mock("@/app/sites/job-vacancy-actions", () => ({
  fetchSiteVacancyOverview: (...args: unknown[]) => fetchOverview(...args),
  exportSiteVacancyOverviewCsv: (...args: unknown[]) => exportCsv(...args),
}));

import { SiteJobVacancyOverview } from "./site-job-vacancy-overview";

describe("SiteJobVacancyOverview", () => {
  beforeEach(() => {
    fetchOverview.mockReset();
    exportCsv.mockReset();
    fetchOverview.mockResolvedValue({
      ok: true,
      data: {
        schema_version: 1,
        site: 14,
        generated_at: "2026-05-01T12:00:00+00:00",
        timezone: "Africa/Addis_Ababa",
        closing_within_days: 7,
        counts: {
          total: 2,
          editorial: { DRAFT: 1, PUBLISHED: 1, CLOSED: 0, CANCELLED: 0, ARCHIVED: 0 },
          application: { DRAFT: 1, UPCOMING: 0, OPEN: 1, CLOSED: 0, CANCELLED: 0 },
          closing_soon: 1,
        },
        by_organization: [{ id: 9, name: "Informatics", code: "INF", count: 2 }],
        by_category: [{ id: "cat-1", name: "Academic", slug: "academic", count: 1 }],
        filters: {},
        count: 1,
        page: 1,
        page_size: 20,
        results: [
          {
            id: "11111111-1111-1111-1111-111111111111",
            reference_number: "UOG-VAC-1",
            title: "Lecturer",
            slug: "lecturer",
            organization: 9,
            organization_name: "Informatics",
            organization_code: "INF",
            categories: ["cat-1"],
            category_items: [{ id: "cat-1", name: "Academic", slug: "academic", position: 1 }],
            editorial_status: "PUBLISHED",
            status: "PUBLISHED",
            application_status: "OPEN",
            employment_category: "ACADEMIC",
            employment_type: "FULL_TIME",
            workplace_mode: "ON_SITE",
            location: "Gondar",
            is_featured: false,
            opens_at: null,
            closes_at: "2026-05-10T17:00:00+00:00",
            closes_at_display: "May 10, 2026, 20:00 EAT (Africa/Addis_Ababa)",
            effective_timezone: "Africa/Addis_Ababa",
            published_at: "2026-04-01T08:00:00+00:00",
            updated_at: "2026-04-02T08:00:00+00:00",
          },
        ],
      },
    });
  });

  it("renders dashboard counts and searchable vacancy metadata", async () => {
    render(<SiteJobVacancyOverview />);
    await waitFor(() => expect(fetchOverview).toHaveBeenCalled());
    expect(screen.getByText("Vacancy Overview")).toBeTruthy();
    expect(screen.getByText("Total (window)")).toBeTruthy();
    expect(screen.getByText("Lecturer")).toBeTruthy();
    expect(screen.getAllByText("Informatics").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeTruthy();
  });

  it("exports CSV via the audited export action", async () => {
    exportCsv.mockResolvedValue({
      ok: true,
      data: { filename: "site-COI-vacancies.csv", content: "id,title\n1,Lecturer\n" },
    });
    const createObjectURL = vi.fn(() => "blob:vacancy");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(<SiteJobVacancyOverview />);
    await waitFor(() => expect(fetchOverview).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(exportCsv).toHaveBeenCalledWith(14, expect.any(Object)));
    clickSpy.mockRestore();
  });
});
