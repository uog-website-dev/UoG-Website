import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SiteStaffProfile } from "@uog/types";
import { ToastProvider } from "@uog/ui";

const workflow = vi.fn();
let rows: SiteStaffProfile[] = [];

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/11/admin/staff-directory",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({ site: { id: 11, name: "Informatics", status: "ACTIVE", primaryDomain: null }, permissions: ["sites.update"] }),
}));
vi.mock("@/data/query-cache", () => ({
  useSiteQuery: () => ({ data: { count: rows.length, next: null, previous: null, results: rows }, error: null }),
}));
vi.mock("@/app/sites/staff-profile-actions", () => ({
  listSiteStaffProfiles: vi.fn(),
  staffProfileWorkflow: (...args: unknown[]) => workflow(...args),
}));
vi.mock("./site-staff-profile-editor", () => ({ SiteStaffProfileEditorPage: () => null }));

import { SiteStaffDirectoryList } from "./site-staff-directory-list";

function profile(overrides: Partial<SiteStaffProfile>): SiteStaffProfile {
  return {
    id: "p-1",
    home_site: 11,
    steward_organization: 5,
    steward_organization_name: "College of Informatics",
    institutional_identifier: "",
    full_name: "Ada Lovelace",
    display_name: "Dr. Ada Lovelace",
    slug: "ada-lovelace",
    category: "FACULTY",
    professional_title: "Dean of Computing",
    photo_asset: null,
    photo_alt_text: "",
    institutional_email: "",
    office_phone: "",
    office_location: "",
    professional_website: "",
    approved_external_links: [],
    contact_visibility: {
      photo: true,
      institutional_email: true,
      office_phone: false,
      office_location: true,
      professional_website: true,
      approved_external_links: true,
    },
    affiliations: [],
    biography: "",
    teaching_interests: "",
    responsibilities: "",
    orcid: "",
    google_scholar_url: "",
    research_url: "",
    status: "DRAFT",
    can_edit_canonical: true,
    published_at: null,
    archived_at: null,
    version: 3,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-02-01T00:00:00Z",
    ...overrides,
  } as SiteStaffProfile;
}

const renderList = () => render(<ToastProvider><SiteStaffDirectoryList /></ToastProvider>);

describe("Staff Directory list", () => {
  beforeEach(() => {
    workflow.mockReset();
    workflow.mockResolvedValue({ ok: true, data: { data: rows[0], etag: null } });
  });

  it("shows readable profile rows with organization, category and status", () => {
    rows = [
      profile({}),
      profile({
        id: "p-2",
        display_name: "Mr. Abebe Tesfaye",
        full_name: "Abebe Tesfaye",
        category: "ADMINISTRATIVE",
        status: "PUBLISHED",
        can_edit_canonical: false,
        affiliations: [{
          id: "a-1", staff_profile: "p-2", organization: 9, organization_name: "Main Library", is_primary: true,
          position: "", rank: "", affiliation_type: "PRIMARY_APPOINTMENT", starts_on: null, ends_on: null, visibility: "PUBLIC", sort_order: 0,
        } as NonNullable<SiteStaffProfile["affiliations"]>[number]],
      }),
    ];
    renderList();

    const table = screen.getByRole("table");
    expect(within(table).getByText("Dr. Ada Lovelace")).toBeTruthy();
    expect(within(table).getByText("AL")).toBeTruthy();
    expect(within(table).getByText("AT")).toBeTruthy();
    expect(within(table).getByText("College of Informatics")).toBeTruthy();
    expect(within(table).getByText("Main Library")).toBeTruthy();
    expect(within(table).getByText("Administrative staff")).toBeTruthy();
    expect(within(table).getByText("Published")).toBeTruthy();
    expect(within(table).getByText("Shared")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit Dr. Ada Lovelace" }).getAttribute("href")).toBe("/sites/11/admin/staff-directory/p-1/edit");
    expect(screen.getByRole("link", { name: "View Mr. Abebe Tesfaye" })).toBeTruthy();
    expect(screen.queryByText("ADMINISTRATIVE")).toBeNull();
  });

  it("asks for confirmation before archiving and sends the profile version", async () => {
    rows = [profile({})];
    const user = userEvent.setup();
    renderList();

    await user.click(screen.getByRole("button", { name: "More actions for Dr. Ada Lovelace" }));
    await user.click(await screen.findByRole("menuitem", { name: "Archive" }));
    expect(workflow).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Archive profile" }));

    await waitFor(() => expect(workflow).toHaveBeenCalledWith(11, "p-1", "archive", '"site-staff-profile-11-p-1-v3"'));
  });

  it("publishes a draft straight from the row menu", async () => {
    rows = [profile({})];
    const user = userEvent.setup();
    renderList();

    await user.click(screen.getByRole("button", { name: "More actions for Dr. Ada Lovelace" }));
    await user.click(await screen.findByRole("menuitem", { name: "Publish" }));

    await waitFor(() => expect(workflow).toHaveBeenCalledWith(11, "p-1", "publish", '"site-staff-profile-11-p-1-v3"'));
  });

  it("offers to add the first profile when the directory is empty", () => {
    rows = [];
    renderList();
    expect(screen.getByText("There are no staff profiles yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add the first profile" }).getAttribute("href")).toBe("/sites/11/admin/staff-directory/new");
  });
});
