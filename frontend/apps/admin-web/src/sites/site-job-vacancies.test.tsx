import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VacancyRecord } from "@uog/types";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/14/admin/job-notices",
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({
    site: { id: 14, name: "College of Informatics" },
    enabledModuleCodes: ["JOB_NOTICE_BOARD"],
    permissions: ["sites.update"],
  }),
}));

const listSiteVacanciesMock = vi.fn();
const listSiteVacancyCategoriesMock = vi.fn();
const duplicateSiteVacancyMock = vi.fn();
const transitionSiteVacancyMock = vi.fn();
const listSiteVacancyOrganizationsMock = vi.fn();
const createSiteVacancyMock = vi.fn();
const getSiteVacancyMock = vi.fn();
const updateSiteVacancyMock = vi.fn();
const getSiteVacancyPreviewMock = vi.fn();
const getSiteVacancyHistoryMock = vi.fn();
const listAvailableVacancyDocumentsMock = vi.fn();
const listVacancyDocumentsMock = vi.fn();
const attachVacancyDocumentMock = vi.fn();
const updateVacancyDocumentMock = vi.fn();
const reorderVacancyDocumentsMock = vi.fn();
const detachVacancyDocumentMock = vi.fn();
const listVacancyNoticesMock = vi.fn();
const createVacancyNoticeMock = vi.fn();
const updateVacancyNoticeMock = vi.fn();
const publishVacancyNoticeMock = vi.fn();
const withdrawVacancyNoticeMock = vi.fn();
const reorderVacancyNoticesMock = vi.fn();
const getVacancyNoticeHistoryMock = vi.fn();
const attachVacancyNoticeDocumentMock = vi.fn();
const detachVacancyNoticeDocumentMock = vi.fn();

vi.mock("@/app/sites/job-vacancy-actions", () => ({
  listSiteVacancies: (...args: unknown[]) => listSiteVacanciesMock(...args),
  listSiteVacancyCategories: (...args: unknown[]) => listSiteVacancyCategoriesMock(...args),
  duplicateSiteVacancy: (...args: unknown[]) => duplicateSiteVacancyMock(...args),
  transitionSiteVacancy: (...args: unknown[]) => transitionSiteVacancyMock(...args),
  listSiteVacancyOrganizations: (...args: unknown[]) => listSiteVacancyOrganizationsMock(...args),
  createSiteVacancy: (...args: unknown[]) => createSiteVacancyMock(...args),
  getSiteVacancy: (...args: unknown[]) => getSiteVacancyMock(...args),
  updateSiteVacancy: (...args: unknown[]) => updateSiteVacancyMock(...args),
  getSiteVacancyPreview: (...args: unknown[]) => getSiteVacancyPreviewMock(...args),
  getSiteVacancyHistory: (...args: unknown[]) => getSiteVacancyHistoryMock(...args),
  listAvailableVacancyDocuments: (...args: unknown[]) => listAvailableVacancyDocumentsMock(...args),
  listVacancyDocuments: (...args: unknown[]) => listVacancyDocumentsMock(...args),
  attachVacancyDocument: (...args: unknown[]) => attachVacancyDocumentMock(...args),
  updateVacancyDocument: (...args: unknown[]) => updateVacancyDocumentMock(...args),
  reorderVacancyDocuments: (...args: unknown[]) => reorderVacancyDocumentsMock(...args),
  detachVacancyDocument: (...args: unknown[]) => detachVacancyDocumentMock(...args),
  listVacancyNotices: (...args: unknown[]) => listVacancyNoticesMock(...args),
  createVacancyNotice: (...args: unknown[]) => createVacancyNoticeMock(...args),
  updateVacancyNotice: (...args: unknown[]) => updateVacancyNoticeMock(...args),
  publishVacancyNotice: (...args: unknown[]) => publishVacancyNoticeMock(...args),
  withdrawVacancyNotice: (...args: unknown[]) => withdrawVacancyNoticeMock(...args),
  reorderVacancyNotices: (...args: unknown[]) => reorderVacancyNoticesMock(...args),
  getVacancyNoticeHistory: (...args: unknown[]) => getVacancyNoticeHistoryMock(...args),
  attachVacancyNoticeDocument: (...args: unknown[]) => attachVacancyNoticeDocumentMock(...args),
  detachVacancyNoticeDocument: (...args: unknown[]) => detachVacancyNoticeDocumentMock(...args),
}));

import { ToastProvider } from "@uog/ui";
import { SiteJobVacanciesList } from "./site-job-vacancies-list";
import { SiteJobVacancyEditor } from "./site-job-vacancy-editor";
import { SiteJobVacancyPreview } from "./site-job-vacancy-preview";

const SAMPLE_VACANCY: VacancyRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  site: 14,
  site_code: "COI",
  organization: 7,
  organization_name: "Department of Computer Science",
  organization_code: "CS",
  categories: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
  category_items: [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      code: "JOB_ACADEMIC",
      name: "Academic",
      slug: "academic",
      position: 10,
      is_active: true,
    },
  ],
  reference_number: "UOG-CS-2026-01",
  title: "Lecturer in Distributed Systems",
  slug: "lecturer-in-distributed-systems",
  summary: "Teach core distributed computing courses.",
  description: "<p>Sanitized <strong>description</strong></p>",
  duties: "<ul><li>Deliver lectures</li></ul>",
  requirements: "<p>MSc or PhD</p>",
  positions_count: 2,
  location: "Gondar",
  workplace_mode: "ON_SITE",
  employment_category: "ACADEMIC",
  employment_type: "FULL_TIME",
  experience_level: "MID",
  experience_years_min: 2,
  experience_years_max: 5,
  salary_disclosure: "RANGE",
  salary_min: "20000.00",
  salary_max: "30000.00",
  salary_currency: "ETB",
  salary_period: "MONTHLY",
  salary_note: "",
  opens_at: "2026-12-01T08:00:00Z",
  closes_at: "2026-12-31T17:00:00Z",
  status: "DRAFT",
  published_at: null,
  archived_at: null,
  duplicated_from: null,
  version: 1,
  created_by: 1,
  updated_by: 1,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-01T08:00:00Z",
  etag: '"site-vacancy-14-11111111-1111-4111-8111-111111111111-v1"',
};

describe("Job Vacancies admin UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listAvailableVacancyDocumentsMock.mockResolvedValue({ ok: true, data: [] });
    listVacancyDocumentsMock.mockResolvedValue({ ok: true, data: [] });
    listVacancyNoticesMock.mockResolvedValue({ ok: true, data: [] });
    listSiteVacancyCategoriesMock.mockResolvedValue({
      ok: true,
      data: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          site: 14,
          code: "JOB_ACADEMIC",
          name: "Academic",
          slug: "academic",
          description: "",
          position: 10,
          is_active: true,
          vacancy_count: 1,
          created_at: null,
          updated_at: null,
        },
      ],
    });
  });

  it("renders list with search, category chip, duplicate-as-draft and archive actions", async () => {
    listSiteVacanciesMock.mockResolvedValue({
      ok: true,
      data: { count: 1, next: null, previous: null, results: [SAMPLE_VACANCY] },
    });
    duplicateSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: {
        data: {
          ...SAMPLE_VACANCY,
          id: "22222222-2222-4222-8222-222222222222",
          reference_number: "UOG-CS-2026-01-COPY",
          status: "DRAFT",
        },
        etag: '"etag-copy"',
      },
    });
    transitionSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: { data: { ...SAMPLE_VACANCY, status: "ARCHIVED" }, etag: '"etag-v2"' },
    });

    render(<ToastProvider><SiteJobVacanciesList /></ToastProvider>);

    await waitFor(() => {
      expect(screen.getByText("Lecturer in Distributed Systems")).toBeTruthy();
    });
    expect(screen.getByText(/UOG-CS-2026-01/)).toBeTruthy();
    expect(screen.getByText("Academic")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "More actions for Lecturer in Distributed Systems" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => {
      expect(duplicateSiteVacancyMock).toHaveBeenCalledWith(14, SAMPLE_VACANCY.id);
    });
    expect(pushMock).toHaveBeenCalledWith(
      "/sites/14/admin/job-notices/22222222-2222-4222-8222-222222222222/edit",
    );

    fireEvent.click(screen.getByRole("button", { name: "More actions for Lecturer in Distributed Systems" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
    expect(transitionSiteVacancyMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Archive vacancy" }));
    await waitFor(() => {
      expect(transitionSiteVacancyMock).toHaveBeenCalledWith(
        14,
        SAMPLE_VACANCY.id,
        "archive",
        SAMPLE_VACANCY.etag,
      );
    });
  });

  it("surfaces field-level validation errors on create form and renders category checkboxes", async () => {
    listSiteVacancyOrganizationsMock.mockResolvedValue({
      ok: true,
      data: [{ id: 7, code: "CS", name: "Department of Computer Science", unit_type: "DEPARTMENT" }],
    });
    createSiteVacancyMock.mockResolvedValue({
      ok: false,
      error: {
        status: 400,
        code: "validation_error",
        message: "Please fix the highlighted fields.",
        details: {
          title: ["Vacancy title is required."],
          reference_number: ["Reference number is required."],
        },
      },
    });

    render(<SiteJobVacancyEditor mode="create" />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create draft vacancy" })).toBeTruthy();
    });
    expect(screen.getByRole("checkbox", { name: "Academic" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Create draft vacancy" }));
    await waitFor(() => {
      expect(screen.getByText("Could not save vacancy")).toBeTruthy();
    });
    expect(screen.getAllByText(/Vacancy title is required/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Reference number is required/i).length).toBeGreaterThan(0);
  });

  it("renders sanitized rich text, deadline in Site timezone, and safe external CTA in admin preview", async () => {
    getSiteVacancyPreviewMock.mockResolvedValue({
      ok: true,
      data: {
        ...SAMPLE_VACANCY,
        application_mode: "BOTH",
        application_instructions: "<p>Bring original transcripts to HR Room 204.</p>",
        application_contact: "HR Office Room 204",
        external_apply_url: "https://careers.uog.edu.et/apply/1",
        external_apply_label: "Apply on External Website",
        external_apply_domain: "careers.uog.edu.et",
        effective_timezone: "Africa/Addis_Ababa",
        closes_at_display: "Dec 31, 2026, 20:00 EAT (Africa/Addis_Ababa)",
        application_state: "OPEN",
        is_accepting_applications: true,
        cta: {
          type: "EXTERNAL_APPLY",
          label: "Apply on External Website",
          apply_enabled: true,
          is_external: true,
          external_url: "https://careers.uog.edu.et/apply/1",
          destination_domain: "careers.uog.edu.et",
          external_notice: "Applies on external website (careers.uog.edu.et)",
          rel: "noopener noreferrer nofollow",
        },
      },
    });

    render(<SiteJobVacancyPreview vacancyId={SAMPLE_VACANCY.id} />);
    await waitFor(() => {
      expect(screen.getByText("Lecturer in Distributed Systems")).toBeTruthy();
    });
    expect(screen.getByTestId("vacancy-preview-description").innerHTML).toContain(
      "<strong>description</strong>",
    );
    expect(screen.getByText("Academic")).toBeTruthy();
    expect(screen.getByText(/ETB 20000.00/)).toBeTruthy();
    expect(screen.getByText(/Dec 31, 2026, 20:00 EAT/)).toBeTruthy();
    const extLink = screen.getByRole("link", { name: "Apply on External Website" });
    expect(extLink.getAttribute("href")).toBe("https://careers.uog.edu.et/apply/1");
    expect(extLink.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(screen.getByText(/careers\.uog\.edu\.et/)).toBeTruthy();
  });

  it("never renders an external Apply button in admin preview when mode is instructions-only", async () => {
    getSiteVacancyPreviewMock.mockResolvedValue({
      ok: true,
      data: {
        ...SAMPLE_VACANCY,
        application_mode: "INSTRUCTIONS_ONLY",
        application_instructions: "<p>Apply in person at HR Room 204.</p>",
        external_apply_url: "",
        cta: {
          type: "HOW_TO_APPLY",
          label: "How to Apply",
          apply_enabled: false,
          is_external: false,
          external_url: null,
          destination_domain: null,
          external_notice: null,
          rel: "noopener noreferrer nofollow",
        },
      },
    });

    render(<SiteJobVacancyPreview vacancyId={SAMPLE_VACANCY.id} />);
    await waitFor(() => {
      expect(screen.getByTestId("vacancy-preview-instructions")).toBeTruthy();
    });
    expect(screen.queryByRole("link", { name: /Apply/i })).toBeNull();
  });

  it("displays separated editorial/application status chips and requires an audit reason when closing", async () => {
    listSiteVacancyOrganizationsMock.mockResolvedValue({
      ok: true,
      data: [{ id: 7, code: "CS", name: "Department of Computer Science", unit_type: "DEPARTMENT" }],
    });
    const publishedVacancy: VacancyRecord = {
      ...SAMPLE_VACANCY,
      status: "PUBLISHED",
      editorial_status: "PUBLISHED",
      application_status: "OPEN",
      application_state: "OPEN",
      lifecycle_override: "",
      published_at: "2026-12-01T08:00:00Z",
      original_closes_at: "2026-12-31T17:00:00Z",
      original_closes_at_display: "Dec 31, 2026, 20:00 EAT (Africa/Addis_Ababa)",
      deadline_amended_count: 0,
    };
    getSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: { data: publishedVacancy, etag: publishedVacancy.etag! },
    });
    getSiteVacancyHistoryMock.mockResolvedValue({
      ok: true,
      data: [
        {
          id: "rev-1",
          vacancy: publishedVacancy.id,
          site: 14,
          version: 2,
          event_type: "PUBLISHED",
          status: "PUBLISHED",
          reason: "",
          changed_fields: ["status"],
          snapshot: {},
          actor: 1,
          actor_email: "admin@uog.edu.et",
          created_at: "2026-12-01T08:00:00Z",
        },
      ],
    });
    transitionSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: {
        data: {
          ...publishedVacancy,
          application_status: "CLOSED",
          application_state: "CLOSED",
          lifecycle_override: "CLOSED",
          lifecycle_reason: "Position filled early",
          version: 3,
        },
        etag: '"etag-v3"',
      },
    });

    render(<SiteJobVacancyEditor mode="edit" vacancyId={publishedVacancy.id} />);
    await waitFor(() => {
      expect(screen.getByText("Editorial: PUBLISHED")).toBeTruthy();
    });
    expect(screen.getByText("Application: OPEN")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close applications" }));
    expect(screen.getByTestId("vacancy-lifecycle-reason-panel")).toBeTruthy();
    const confirmBtn = screen.getByRole("button", { name: "Confirm close" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Audit reason/i), {
      target: { value: "Position filled early" },
    });
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(transitionSiteVacancyMock).toHaveBeenCalledWith(
        14,
        publishedVacancy.id,
        "close",
        publishedVacancy.etag,
        "Position filled early",
      );
    });
  });

  it("manages attached official vacancy documents (reorder, sync version, detach) in edit mode", async () => {
    const att1 = {
      id: "22222222-2222-4222-8222-222222222221",
      vacancy: SAMPLE_VACANCY.id,
      site: 14,
      document_id: "33333333-3333-4333-8333-333333333331",
      document_site: 14,
      title: "Official Vacancy Notice",
      custom_title: "",
      document_title: "Official Vacancy Notice",
      document_type: "OFFICIAL_NOTICE" as const,
      position: 0,
      version_policy: "PINNED" as const,
      effective_version: "1.0",
      effective_revision_number: 1,
      latest_version: "2.0",
      latest_revision_number: 2,
      has_newer_version: true,
      document_status: "PUBLISHED",
      effective_visibility: "PUBLIC" as const,
      available: true,
      unavailable_reason: "",
      original_filename: "notice-v1.pdf",
      file_type: "application/pdf",
      file_size: 204800,
      can_preview_inline: true,
      created_at: "2026-12-01T08:00:00Z",
      updated_at: "2026-12-01T08:00:00Z",
    };
    const att2 = {
      ...att1,
      id: "22222222-2222-4222-8222-222222222222",
      document_id: "33333333-3333-4333-8333-333333333332",
      title: "Standard Application Form",
      document_title: "Standard Application Form",
      document_type: "APPLICATION_FORM" as const,
      position: 1,
      version_policy: "LATEST" as const,
      has_newer_version: false,
      original_filename: "form.docx",
      file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      file_size: 40960,
      can_preview_inline: false,
    };

    getSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: { data: { ...SAMPLE_VACANCY, documents: [att1, att2] }, etag: SAMPLE_VACANCY.etag ?? null },
    });
    getSiteVacancyHistoryMock.mockResolvedValue({ ok: true, data: [] });
    listVacancyDocumentsMock.mockResolvedValue({ ok: true, data: [att1, att2] });
    reorderVacancyDocumentsMock.mockResolvedValue({ ok: true, data: [att2, att1] });
    updateVacancyDocumentMock.mockResolvedValue({
      ok: true,
      data: { ...att1, effective_version: "2.0", has_newer_version: false },
    });
    detachVacancyDocumentMock.mockResolvedValue({ ok: true, data: { detached: true } });

    render(<SiteJobVacancyEditor mode="edit" vacancyId={SAMPLE_VACANCY.id} />);
    await waitFor(() => {
      expect(screen.getByTestId("admin-vacancy-documents-panel")).toBeTruthy();
    });
    expect(screen.getByText("Official Vacancy Notice")).toBeTruthy();
    expect(screen.getByText("Standard Application Form")).toBeTruthy();
    expect(screen.getByText(/200 KB/)).toBeTruthy();

    // Move second item up -> calls reorder with reversed IDs
    fireEvent.click(screen.getByRole("button", { name: "Move Standard Application Form up" }));
    await waitFor(() => {
      expect(reorderVacancyDocumentsMock).toHaveBeenCalledWith(14, SAMPLE_VACANCY.id, [
        att2.id,
        att1.id,
      ]);
    });

    // Update pinned document to latest version
    fireEvent.click(screen.getByRole("button", { name: "Update to 2.0" }));
    await waitFor(() => {
      expect(updateVacancyDocumentMock).toHaveBeenCalledWith(14, SAMPLE_VACANCY.id, att1.id, {
        sync_to_latest: true,
      });
    });

    // Detach unlinks without deleting shared asset
    const detachButtons = screen.getAllByRole("button", { name: "Detach" });
    fireEvent.click(detachButtons[0]);
    await waitFor(() => {
      expect(detachVacancyDocumentMock).toHaveBeenCalled();
    });
    expect(screen.getByText(/shared Site document was not deleted/i)).toBeTruthy();
  });

  it("requires explicit HR confirmation before publishing a follow-up notice independently", async () => {
    const draftNotice = {
      id: "44444444-4444-4444-8444-444444444441",
      site: 14,
      vacancy: SAMPLE_VACANCY.id,
      title: "Shortlisted Candidates for Written Exam",
      category: "SHORTLIST" as const,
      body: "<p>Approved shortlist.</p>",
      status: "DRAFT" as const,
      display_order: 0,
      hr_approval_confirmed: false,
      hr_approval_confirmed_at: null,
      hr_approval_confirmed_by: null,
      published_at: null,
      published_at_display: null,
      withdrawn_at: null,
      withdrawal_reason: "",
      version: 1,
      documents: [],
      created_by: 1,
      updated_by: 1,
      created_at: "2026-12-01T08:00:00Z",
      updated_at: "2026-12-01T08:00:00Z",
    };

    getSiteVacancyMock.mockResolvedValue({
      ok: true,
      data: {
        data: { ...SAMPLE_VACANCY, notices: [draftNotice] },
        etag: SAMPLE_VACANCY.etag ?? null,
      },
    });
    getSiteVacancyHistoryMock.mockResolvedValue({ ok: true, data: [] });
    listVacancyNoticesMock.mockResolvedValue({ ok: true, data: [draftNotice] });
    publishVacancyNoticeMock.mockResolvedValue({
      ok: true,
      data: {
        ...draftNotice,
        status: "PUBLISHED",
        hr_approval_confirmed: true,
        published_at: "2026-12-02T10:00:00Z",
        published_at_display: "Dec 2, 2026, 13:00 EAT (Africa/Addis_Ababa)",
      },
    });

    render(<SiteJobVacancyEditor mode="edit" vacancyId={SAMPLE_VACANCY.id} />);
    await waitFor(() => {
      expect(screen.getByTestId("admin-vacancy-notices-panel")).toBeTruthy();
    });
    expect(screen.getByText("Shortlisted Candidates for Written Exam")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Publish notice" }));
    expect(screen.getByTestId("notice-hr-publish-confirmation")).toBeTruthy();
    const confirmBtn = screen.getByRole("button", { name: "Confirm publish" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.click(
      screen.getByLabelText(/I confirm this HR-approved follow-up notice/i),
    );
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(publishVacancyNoticeMock).toHaveBeenCalledWith(
        14,
        SAMPLE_VACANCY.id,
        draftNotice.id,
        true,
      );
    });
  });
});
