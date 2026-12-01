import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/public-menus", () => ({
  usePublicBreadcrumbTitle: () => undefined,
}));

import { PublicJobNoticeBoardPage } from "./public-jobs";

describe("PublicJobNoticeBoardPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders configured board details when JOB_NOTICE_BOARD is enabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          count: 0,
          next: null,
          previous: null,
          results: [],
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
});
