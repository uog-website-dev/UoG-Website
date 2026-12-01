import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/public-menus", () => ({
  usePublicBreadcrumbTitle: () => undefined,
}));

import { PublicJobNoticeBoardPage, PublicJobNoticeDetailPage } from "./public-jobs";

describe("PublicJobNoticeBoardPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders applicable category filters and published vacancies when JOB_NOTICE_BOARD is enabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        count: 1,
        next: null,
        previous: null,
        categories: [
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            code: "JOB_ACADEMIC",
            name: "Academic",
            slug: "academic",
            vacancy_count: 1,
          },
        ],
        results: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            site_code: "COI",
            organization_name: "Department of Computer Science",
            categories: [
              {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                code: "JOB_ACADEMIC",
                name: "Academic",
                slug: "academic",
              },
            ],
            reference_number: "UOG-CS-2026-01",
            title: "Assistant Professor of Computer Science",
            slug: "assistant-professor-cs",
            summary: "Teach undergraduate and graduate courses.",
            description: "<p>Sanitized <strong>intro</strong></p>",
            duties: "<ul><li>Teach</li></ul>",
            requirements: "<p>PhD</p>",
            positions_count: 2,
            location: "Gondar",
            workplace_mode: "HYBRID",
            employment_category: "ACADEMIC",
            employment_type: "FULL_TIME",
            experience_level: "SENIOR",
            experience_years_min: 3,
            experience_years_max: 6,
            salary_disclosure: "RANGE",
            salary_min: "25000.00",
            salary_max: "35000.00",
            salary_currency: "ETB",
            salary_period: "MONTHLY",
            salary_note: "",
            opens_at: null,
            closes_at: null,
            published_at: "2026-12-01T10:00:00Z",
          },
        ],
        settings: {
          page_size: 25,
          default_sort: "CLOSING_SOONEST",
          archive_visibility: "ARCHIVE_TAB",
          timezone: "Africa/Addis_Ababa",
          public_list_path: "/jobs",
          public_aggregation_eligible: false,
        },
        scope_mode: "mapped_organization",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PublicJobNoticeBoardPage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Job Notice Board" })).toBeTruthy();
    });
    expect(screen.getByText(/Timezone: Africa\/Addis_Ababa/)).toBeTruthy();
    expect(screen.getByText("Assistant Professor of Computer Science")).toBeTruthy();
    expect(screen.getByText("Academic (1)")).toBeTruthy();
    expect(screen.getByText("HYBRID")).toBeTruthy();

    fireEvent.click(screen.getByText("Academic (1)"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/site-context/jobs/?category=academic",
        expect.anything(),
      );
    });
  });

  it("hides the public job board when the module is disabled (404)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }),
    );

    render(<PublicJobNoticeBoardPage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Page not found" })).toBeTruthy();
    });
    expect(screen.getByText(/not enabled for this Site/i)).toBeTruthy();
  });

  it("renders sanitized public vacancy detail with categories and salary disclosure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "11111111-1111-4111-8111-111111111111",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          categories: [
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              code: "JOB_ACADEMIC",
              name: "Academic",
              slug: "academic",
            },
          ],
          reference_number: "UOG-CS-2026-01",
          title: "Assistant Professor of Computer Science",
          slug: "assistant-professor-cs",
          summary: "Summary text",
          description: "<p>Safe <strong>HTML</strong></p>",
          duties: "<ul><li>Supervise theses</li></ul>",
          requirements: "<p>PhD</p>",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "ACADEMIC",
          employment_type: "FULL_TIME",
          experience_level: "ACADEMIC_RANK",
          experience_years_min: null,
          experience_years_max: null,
          salary_disclosure: "INSTITUTIONAL_SCALE",
          salary_min: null,
          salary_max: null,
          salary_currency: "ETB",
          salary_period: "MONTHLY",
          salary_note: "University academic scale",
          opens_at: null,
          closes_at: null,
          published_at: "2026-12-01T10:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="assistant-professor-cs" />);
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Assistant Professor of Computer Science" }),
      ).toBeTruthy();
    });
    expect(screen.getByTestId("public-vacancy-description").innerHTML).toContain(
      "<strong>HTML</strong>",
    );
    expect(screen.getByText("Academic")).toBeTruthy();
    expect(screen.getByText(/University academic scale/)).toBeTruthy();
  });
});
