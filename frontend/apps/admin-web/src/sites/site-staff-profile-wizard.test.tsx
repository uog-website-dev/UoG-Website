import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@uog/ui";

const push = vi.fn();
const createProfile = vi.fn();
const createAffiliation = vi.fn();
const createLeadership = vi.fn();
const createQualification = vi.fn();
const createExperience = vi.fn();
const replaceKeywords = vi.fn();
const createPublication = vi.fn();
const getProfile = vi.fn();
const workflow = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/11/admin/staff-directory/new",
  useRouter: () => ({ push }),
}));
vi.mock("next/dynamic", () => ({
  default: () => ({ label, value, onChange }: { label: string; value: string; onChange: (html: string) => void }) => (
    <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({ site: { id: 11, name: "Informatics" }, permissions: ["sites.update"] }),
}));
vi.mock("@/sites/site-image-field", () => ({ SiteImageField: () => <div>Photograph picker</div> }));
vi.mock("@/app/organizations/actions", () => ({
  getOrganizationTree: async () => ({ ok: true, data: { results: [{ id: 5, name: "College of Informatics", code: "COI" }, { id: 6, name: "Elsewhere", code: "X" }] } }),
}));
vi.mock("@/app/sites/staff-directory-actions", () => ({
  getSiteStaffDirectorySettings: async () => ({ ok: true, data: { data: { scope: { organization_ids: [5] } }, etag: null } }),
}));
vi.mock("@/app/sites/staff-affiliation-actions", () => ({
  createStaffAffiliation: (...args: unknown[]) => createAffiliation(...args),
  listStaffAffiliations: async () => ({ ok: true, data: { results: [] } }),
  updateStaffAffiliation: vi.fn(),
  deleteStaffAffiliation: vi.fn(),
}));
vi.mock("@/app/sites/staff-leadership-actions", () => ({
  createStaffLeadership: (...args: unknown[]) => createLeadership(...args),
  listStaffLeadership: async () => ({ ok: true, data: { results: [] } }),
  deleteStaffLeadership: vi.fn(),
}));
vi.mock("@/app/sites/staff-credential-actions", () => ({
  createStaffQualification: (...args: unknown[]) => createQualification(...args),
  createStaffExperience: (...args: unknown[]) => createExperience(...args),
  listStaffQualifications: async () => ({ ok: true, data: { results: [] } }),
  listStaffExperiences: async () => ({ ok: true, data: { results: [] } }),
  deleteStaffQualification: vi.fn(),
  deleteStaffExperience: vi.fn(),
  reorderStaffQualifications: vi.fn(),
  reorderStaffExperiences: vi.fn(),
}));
vi.mock("@/app/sites/staff-research-actions", () => ({
  replaceStaffResearchKeywords: (...args: unknown[]) => replaceKeywords(...args),
  createStaffProfilePublication: (...args: unknown[]) => createPublication(...args),
  listStaffProfilePublications: async () => ({ ok: true, data: { results: [] } }),
  deleteStaffProfilePublication: vi.fn(),
  reorderStaffProfilePublications: vi.fn(),
}));
vi.mock("@/app/sites/staff-profile-actions", () => ({
  createSiteStaffProfile: (...args: unknown[]) => createProfile(...args),
  getSiteStaffProfile: (...args: unknown[]) => getProfile(...args),
  staffProfileWorkflow: (...args: unknown[]) => workflow(...args),
}));

import { SiteStaffProfileWizard, slugFromName } from "./site-staff-profile-wizard";

const renderWizard = () => render(<ToastProvider><SiteStaffProfileWizard siteId={11} /></ToastProvider>);

function fill(label: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("Add staff profile wizard", () => {
  beforeEach(() => {
    push.mockReset();
    createProfile.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "new-1", version: 1, home_site: 11 }, etag: '"e1"' } });
    createAffiliation.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "aff-1" }, etag: null } });
    createLeadership.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "lead-1" }, etag: null } });
    createQualification.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "qual-1" }, etag: null } });
    createExperience.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "exp-1" }, etag: null } });
    replaceKeywords.mockReset().mockResolvedValue({ ok: true, data: { results: [] } });
    createPublication.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "pub-1", duplicate_warnings: [] }, etag: null } });
    getProfile.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "new-1" }, etag: '"e2"' } });
    workflow.mockReset().mockResolvedValue({ ok: true, data: { data: { id: "new-1" }, etag: '"e3"' } });
  });

  it("builds a clean web address from a name", () => {
    expect(slugFromName("Dr. Ada Lovelace (PhD)")).toBe("dr-ada-lovelace");
    expect(slugFromName("  Abebe   Tesfaye ")).toBe("abebe-tesfaye");
  });

  it("requires the basic details before moving on", () => {
    renderWizard();
    click("Continue");
    expect(screen.getByText("Enter the person's full name.")).toBeTruthy();
    expect(screen.getByText("Enter a job title.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Basic details" })).toBeTruthy();
  });

  it("walks through every step and publishes with affiliation, leadership, education and publications", async () => {
    renderWizard();

    fill("Full name", "Ada Lovelace");
    fill("Job title", "Dean of Computing");
    expect((screen.getByRole("textbox", { name: "Web address" }) as HTMLInputElement).value).toBe("ada-lovelace");
    click("Continue");

    expect(screen.getByRole("heading", { name: "Photo and contact" })).toBeTruthy();
    fill("Work email", "not-an-email");
    click("Continue");
    expect(screen.getByText(/Enter a valid email address/)).toBeTruthy();
    fill("Work email", "ada@uog.edu.et");
    click("Add social link");
    fill("LinkedIn link", "https://evil.example/ada");
    expect(screen.getByText("Use an https:// address on linkedin.com.")).toBeTruthy();
    click("Continue");
    expect(screen.getByRole("heading", { name: "Photo and contact" })).toBeTruthy();
    fill("LinkedIn link", "https://www.linkedin.com/in/ada");
    click("Continue");

    expect(screen.getByRole("heading", { name: "Affiliation" })).toBeTruthy();
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Organization" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).not.toContain("Elsewhere (X)");
    fireEvent.click(screen.getByRole("option", { name: "College of Informatics (COI)" }));
    click("Add affiliation");
    expect((await screen.findAllByText(/College of Informatics/)).length).toBeGreaterThan(0);
    click("Continue");

    expect(screen.getByRole("heading", { name: "Leadership" })).toBeTruthy();
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Organization" }));
    fireEvent.click(await screen.findByRole("option", { name: "College of Informatics (COI)" }));
    click("Add leadership assignment");
    click("Continue");

    expect(screen.getByRole("heading", { name: "About" })).toBeTruthy();
    fill("About", "Leads the college.");
    click("Continue");

    expect(screen.getByRole("heading", { name: "Education and experience" })).toBeTruthy();
    fill("Degree / credential", "PhD");
    click("Add qualification");
    fill("Employer", "University of Gondar");
    click("Add experience");
    click("Continue");

    expect(screen.getByRole("heading", { name: "Research" })).toBeTruthy();
    fill("Add keyword", "Logic");
    click("Add");
    fill("Title", "Notes on the Engine");
    click("Add publication");
    click("Continue");

    expect(screen.getByRole("heading", { name: "Review" })).toBeTruthy();
    const review = screen.getByRole("heading", { name: "Affiliation", level: 3 }).closest("div")!.parentElement!;
    expect(within(review).getByText(/College of Informatics/)).toBeTruthy();
    expect(screen.getAllByText("LinkedIn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Logic").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Notes on the Engine").length).toBeGreaterThan(0);

    click("Save and publish");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/11/admin/staff-directory/new-1/edit"));
    expect(createProfile).toHaveBeenCalledWith(11, expect.objectContaining({
      full_name: "Ada Lovelace",
      slug: "ada-lovelace",
      institutional_email: "ada@uog.edu.et",
      social_links: [{ platform: "LINKEDIN", url: "https://www.linkedin.com/in/ada" }],
    }));
    expect(createAffiliation).toHaveBeenCalledWith(11, "new-1", expect.objectContaining({ organization: 5, is_primary: true, visibility: "PUBLIC" }));
    expect(createLeadership).toHaveBeenCalledWith(11, "new-1", expect.objectContaining({ organization: 5, role: "DEAN" }));
    expect(createQualification).toHaveBeenCalledWith(11, "new-1", expect.objectContaining({ degree: "PhD" }));
    expect(createExperience).toHaveBeenCalledWith(11, "new-1", expect.objectContaining({ employer: "University of Gondar" }));
    expect(replaceKeywords).toHaveBeenCalledWith(11, "new-1", ["Logic"]);
    expect(createPublication).toHaveBeenCalledWith(11, "new-1", expect.objectContaining({ title: "Notes on the Engine" }));
    expect(workflow).toHaveBeenCalledWith(11, "new-1", "publish", '"e2"');
  }, 90000);

  it("will not publish without an affiliation but saves a draft", async () => {
    renderWizard();
    fill("Full name", "Abebe Tesfaye");
    fill("Job title", "Lab Coordinator");
    click("Continue");
    click("Skip to review");
    expect(screen.getByText(/can be saved as a draft, but not published/)).toBeTruthy();

    click("Save and publish");
    expect(screen.getByRole("heading", { name: "Affiliation" })).toBeTruthy();
    expect(createProfile).not.toHaveBeenCalled();

    click("Skip to review");
    click("Save as draft");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/11/admin/staff-directory/new-1/edit"));
    expect(createAffiliation).not.toHaveBeenCalled();
    expect(workflow).not.toHaveBeenCalled();
  });
});
