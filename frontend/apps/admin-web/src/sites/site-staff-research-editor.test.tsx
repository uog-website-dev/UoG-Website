import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SiteStaffResearchEditor } from "./site-staff-research-editor";

const replaceStaffResearchKeywords = vi.fn();
const listStaffProfilePublications = vi.fn();
const createStaffProfilePublication = vi.fn();
const deleteStaffProfilePublication = vi.fn();
const reorderStaffProfilePublications = vi.fn();

vi.mock("@/app/sites/staff-research-actions", () => ({
  replaceStaffResearchKeywords: (...args: unknown[]) => replaceStaffResearchKeywords(...args),
  listStaffProfilePublications: (...args: unknown[]) => listStaffProfilePublications(...args),
  createStaffProfilePublication: (...args: unknown[]) => createStaffProfilePublication(...args),
  deleteStaffProfilePublication: (...args: unknown[]) => deleteStaffProfilePublication(...args),
  reorderStaffProfilePublications: (...args: unknown[]) => reorderStaffProfilePublications(...args),
}));

vi.mock("@uog/ui", async () => {
  const actual = await vi.importActual<typeof import("@uog/ui")>("@uog/ui");
  return {
    ...actual,
    useToast: () => ({ success: vi.fn(), error: vi.fn() }),
  };
});

describe("SiteStaffResearchEditor", () => {
  beforeEach(() => {
    replaceStaffResearchKeywords.mockReset();
    listStaffProfilePublications.mockReset();
    createStaffProfilePublication.mockReset();
    deleteStaffProfilePublication.mockReset();
    reorderStaffProfilePublications.mockReset();
    listStaffProfilePublications.mockResolvedValue({ ok: true, data: { results: [] } });
  });

  it("adds a research keyword and creates a publication", async () => {
    replaceStaffResearchKeywords.mockResolvedValue({
      ok: true,
      data: { results: [{ id: "k1", keyword: "kw", label: "Logic", normalized: "logic", sort_order: 0 }] },
    });
    createStaffProfilePublication.mockResolvedValue({
      ok: true,
      data: {
        data: {
          id: "a1",
          staff_profile: "p1",
          publication: "pub1",
          sort_order: 0,
          version: 1,
          publication_detail: {
            id: "pub1",
            home_site: 1,
            title: "Notes",
            authors: "Ada",
            year: 1843,
            venue: "",
            doi: "",
            url: "",
            publication_type: "JOURNAL",
            description: "",
          },
          duplicate_warnings: [],
        },
        etag: '"etag"',
      },
    });
    listStaffProfilePublications
      .mockResolvedValueOnce({ ok: true, data: { results: [] } })
      .mockResolvedValue({
        ok: true,
        data: {
          results: [{
            id: "a1",
            staff_profile: "p1",
            publication: "pub1",
            sort_order: 0,
            version: 1,
            publication_detail: {
              id: "pub1",
              home_site: 1,
              title: "Notes",
              authors: "Ada",
              year: 1843,
              venue: "",
              doi: "",
              url: "",
              publication_type: "JOURNAL",
              description: "",
            },
          }],
        },
      });

    render(<SiteStaffResearchEditor siteId={1} profileId="p1" canEdit initialKeywords={[]} />);

    fireEvent.change(await screen.findByLabelText(/Add keyword/i), { target: { value: "Logic" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/i }));
    await waitFor(() => expect(replaceStaffResearchKeywords).toHaveBeenCalledWith(1, "p1", ["Logic"]));
    expect(await screen.findByText("Logic")).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: "Notes" } });
    fireEvent.change(screen.getByLabelText(/Authors/i), { target: { value: "Ada" } });
    fireEvent.click(screen.getByRole("button", { name: /Add publication/i }));
    await waitFor(() => expect(createStaffProfilePublication).toHaveBeenCalled());
    expect(await screen.findByText("Notes")).toBeTruthy();
  });

  it("blocks edits when the Site is not the steward", async () => {
    render(<SiteStaffResearchEditor siteId={1} profileId="p1" canEdit={false} initialKeywords={["Logic"]} />);
    expect(screen.getByText(/Only the Site that owns this profile can change research details/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Add keyword/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Add publication/i })).toBeNull();
  });
});
