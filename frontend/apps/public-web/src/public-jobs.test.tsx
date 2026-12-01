import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/public-menus", () => ({
  usePublicBreadcrumbTitle: () => undefined,
}));

import { PublicJobNoticeBoardPage, PublicJobNoticeDetailPage } from "./public-jobs";

describe("PublicJobNoticeBoardPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders configured board details and published vacancies when JOB_NOTICE_BOARD is enabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              site_code: "COI",
              organization_name: "Department of Computer Science",
              reference_number: "UOG-CS-2026-01",
              title: "Assistant Professor of Computer Science",
              slug: "assistant-professor-cs",
              summary: "Teach undergraduate and graduate courses.",
              description: "<p>Sanitized <strong>intro</strong></p>",
              duties: "<ul><li>Teach</li></ul>",
              requirements: "<p>PhD</p>",
              positions_count: 2,
              location: "Gondar",
              employment_category: "ACADEMIC",
              employment_type: "FULL_TIME",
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
      }),
    );

    render(<PublicJobNoticeBoardPage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Job Notice Board" })).toBeTruthy();
    });
    expect(screen.getByText(/Timezone: Africa\/Addis_Ababa/)).toBeTruthy();
    expect(screen.getByText(/Archive: ARCHIVE_TAB/)).toBeTruthy();
    expect(screen.getByText("Assistant Professor of Computer Science")).toBeTruthy();
    expect(screen.getByText("UOG-CS-2026-01")).toBeTruthy();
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

  it("renders sanitized public vacancy detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "11111111-1111-4111-8111-111111111111",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          reference_number: "UOG-CS-2026-01",
          title: "Assistant Professor of Computer Science",
          slug: "assistant-professor-cs",
          summary: "Summary text",
          description: "<p>Safe <strong>HTML</strong></p>",
          duties: "<ul><li>Supervise theses</li></ul>",
          requirements: "<p>PhD</p>",
          positions_count: 1,
          location: "Gondar",
          employment_category: "ACADEMIC",
          employment_type: "FULL_TIME",
          opens_at: null,
          closes_at: null,
          published_at: "2026-12-01T10:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="assistant-professor-cs" />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Assistant Professor of Computer Science" })).toBeTruthy();
    });
    expect(screen.getByTestId("public-vacancy-description").innerHTML).toContain("<strong>HTML</strong>");
  });
});
