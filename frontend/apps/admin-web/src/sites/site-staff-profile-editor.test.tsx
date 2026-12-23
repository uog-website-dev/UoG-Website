import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@uog/ui";

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/11/admin/staff-directory/p-1/edit",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/dynamic", () => ({
  default: () => ({ label, value, onChange }: { label: string; value: string; onChange: (html: string) => void }) => (
    <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({ site: { id: 11, name: "Informatics" }, permissions: ["sites.update", "content.media.upload"] }),
}));
vi.mock("@/sites/site-image-field", () => ({ SiteImageField: () => <div>Photograph picker</div> }));
vi.mock("@/app/organizations/actions", () => ({
  getOrganizationTree: async () => ({ ok: true, data: { results: [{ id: 5, name: "College of Informatics", code: "COI" }] } }),
}));
vi.mock("@/app/sites/staff-directory-actions", () => ({
  getSiteStaffDirectorySettings: async () => ({ ok: true, data: { data: { scope: { organization_ids: [5] } }, etag: null } }),
}));
vi.mock("@/app/sites/staff-affiliation-actions", () => ({
  listStaffAffiliations: async () => ({ ok: true, data: { results: [] } }),
  createStaffAffiliation: vi.fn(),
  updateStaffAffiliation: vi.fn(),
  deleteStaffAffiliation: vi.fn(),
}));
vi.mock("@/app/sites/staff-leadership-actions", () => ({
  listStaffLeadership: async () => ({ ok: true, data: { results: [] } }),
  createStaffLeadership: vi.fn(),
  deleteStaffLeadership: vi.fn(),
}));
vi.mock("@/app/sites/staff-credential-actions", () => ({
  listStaffQualifications: async () => ({ ok: true, data: { results: [] } }),
  listStaffExperiences: async () => ({ ok: true, data: { results: [] } }),
  createStaffQualification: vi.fn(),
  createStaffExperience: vi.fn(),
  deleteStaffQualification: vi.fn(),
  deleteStaffExperience: vi.fn(),
  reorderStaffQualifications: vi.fn(),
  reorderStaffExperiences: vi.fn(),
}));
vi.mock("@/app/sites/staff-research-actions", () => ({
  listStaffProfilePublications: async () => ({ ok: true, data: { results: [] } }),
  replaceStaffResearchKeywords: vi.fn(),
  createStaffProfilePublication: vi.fn(),
  deleteStaffProfilePublication: vi.fn(),
  reorderStaffProfilePublications: vi.fn(),
}));
vi.mock("@/app/sites/staff-profile-actions", () => ({
  getSiteStaffProfile: async () => ({
    ok: true,
    data: {
      etag: '"e1"',
      data: {
        id: "p-1",
        home_site: 11,
        steward_organization: 5,
        institutional_identifier: "",
        full_name: "Ada Lovelace",
        display_name: "Dr. Ada Lovelace",
        slug: "ada-lovelace",
        category: "FACULTY",
        professional_title: "Dean of Computing",
        photo_asset: null,
        photo_alt_text: "",
        institutional_email: "ada@uog.edu.et",
        office_phone: "",
        office_location: "",
        professional_website: "",
        approved_external_links: [],
        social_links: [],
        contact_visibility: {
          photo: true,
          institutional_email: false,
          office_phone: false,
          office_location: true,
          professional_website: true,
          approved_external_links: true,
          social_links: true,
        },
        biography: "",
        teaching_interests: "",
        responsibilities: "",
        orcid: "",
        google_scholar_url: "",
        research_url: "",
        research_keywords: [{ id: "k1", keyword: "kw", label: "Logic", normalized: "logic", sort_order: 0 }],
        status: "DRAFT",
        can_edit_canonical: true,
        published_at: null,
        archived_at: null,
        version: 1,
        created_at: "",
        updated_at: "",
      },
    },
  }),
  previewSiteStaffProfile: vi.fn(),
  updateSiteStaffProfile: vi.fn(),
  staffProfileWorkflow: vi.fn(),
}));

import { SiteStaffProfileEditorPage } from "./site-staff-profile-editor";

describe("Edit staff profile stepper", () => {
  it("uses the same steps as add and keeps leadership, education and publications available", async () => {
    render(
      <ToastProvider>
        <SiteStaffProfileEditorPage siteId={11} mode="edit" profileId="p-1" />
      </ToastProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Basic details" })).toBeTruthy();
    expect(screen.getByDisplayValue("Ada Lovelace")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Photo and contact" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Work email" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add social link" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Affiliation" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add affiliation" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Leadership" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add leadership assignment" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "About" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "About" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Teaching interests" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Responsibilities" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add section" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Section title" }), { target: { value: "Grants and awards" } });
    expect(screen.getByDisplayValue("Grants and awards")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Education and experience" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add qualification" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add experience" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Research" })).toBeTruthy();
    expect(screen.getByText("Logic")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add publication" })).toBeTruthy();
  }, 40000);
});
