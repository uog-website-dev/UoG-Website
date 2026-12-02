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

  it("renders external Apply CTA with destination domain, safe rel, and Site timezone deadline (AC03, AC05)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "22222222-2222-4222-8222-222222222222",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          categories: [],
          reference_number: "UOG-EXT-2026-01",
          title: "Cloud Infrastructure Engineer",
          slug: "cloud-infrastructure-engineer",
          summary: "Manage university cloud clusters.",
          description: "<p>Full description.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "HYBRID",
          employment_category: "TECHNICAL",
          employment_type: "FULL_TIME",
          experience_level: "MID",
          experience_years_min: 2,
          experience_years_max: 5,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          application_mode: "BOTH",
          application_instructions: "<p>Submit academic credentials via our external careers portal.</p>",
          application_contact: "ICT Directorate Room 302",
          external_apply_label: "Apply on External Website",
          external_apply_domain: "careers.uog.edu.et",
          effective_timezone: "Africa/Addis_Ababa",
          opens_at: "2026-12-01T06:00:00Z",
          closes_at: "2026-12-31T14:00:00Z",
          opens_at_display: "Dec 01, 2026, 09:00 EAT (Africa/Addis_Ababa)",
          closes_at_display: "Dec 31, 2026, 17:00 EAT (Africa/Addis_Ababa)",
          application_state: "OPEN",
          is_accepting_applications: true,
          cta: {
            type: "EXTERNAL_APPLY",
            label: "Apply on External Website",
            apply_enabled: true,
            is_external: true,
            external_url: "https://careers.uog.edu.et/apply/cloud-eng",
            destination_domain: "careers.uog.edu.et",
            external_notice: "Applies on external website (careers.uog.edu.et)",
            rel: "noopener noreferrer nofollow",
          },
          status: "PUBLISHED",
          published_at: "2026-12-01T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="cloud-infrastructure-engineer" />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Cloud Infrastructure Engineer" })).toBeTruthy();
    });
    expect(screen.getByText(/Dec 31, 2026, 17:00 EAT \(Africa\/Addis_Ababa\)/)).toBeTruthy();
    const cta = screen.getByTestId("public-external-apply-cta");
    expect(cta.textContent).toContain("Apply on External Website");
    expect(cta.getAttribute("href")).toBe("https://careers.uog.edu.et/apply/cloud-eng");
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(screen.getByText(/external website \(careers\.uog\.edu\.et\)/i)).toBeTruthy();
  });

  it("never shows an Apply button when no external URL is configured (AC04)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "33333333-3333-4333-8333-333333333333",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          categories: [],
          reference_number: "UOG-INSTR-2026-01",
          title: "Laboratory Technician",
          slug: "laboratory-technician",
          summary: "Support teaching laboratories.",
          description: "<p>Lab support.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "TECHNICAL",
          employment_type: "FULL_TIME",
          experience_level: "ENTRY",
          experience_years_min: 1,
          experience_years_max: null,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          application_mode: "INSTRUCTIONS_ONLY",
          application_instructions: "<p>Submit hardcopy documents in person at HR Room 204.</p>",
          application_contact: "HR Office Room 204",
          external_apply_label: "",
          external_apply_domain: null,
          effective_timezone: "Africa/Addis_Ababa",
          opens_at: null,
          closes_at: "2026-12-31T14:00:00Z",
          closes_at_display: "Dec 31, 2026, 17:00 EAT (Africa/Addis_Ababa)",
          application_state: "OPEN",
          is_accepting_applications: true,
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
          status: "PUBLISHED",
          published_at: "2026-12-01T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="laboratory-technician" />);
    await waitFor(() => {
      expect(screen.getByTestId("public-vacancy-instructions")).toBeTruthy();
    });
    expect(screen.getByText(/Submit hardcopy documents in person/)).toBeTruthy();
    expect(screen.queryByTestId("public-external-apply-cta")).toBeNull();
    expect(screen.queryByRole("link", { name: /Apply/i })).toBeNull();
  });

  it("retains instructions and hides Apply CTA after a vacancy closes (AC07)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "44444444-4444-4444-8444-444444444444",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          categories: [],
          reference_number: "UOG-CLOSED-2026-01",
          title: "Archive Reference Role",
          slug: "archive-reference-role",
          summary: "Closed position retained for history.",
          description: "<p>Historical notice.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "ACADEMIC",
          employment_type: "FULL_TIME",
          experience_level: "",
          experience_years_min: null,
          experience_years_max: null,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          application_mode: "BOTH",
          application_instructions: "<p>Retained historical instructions for reference.</p>",
          application_contact: "HR Office Room 204",
          external_apply_label: "Apply on External Website",
          external_apply_domain: "careers.uog.edu.et",
          effective_timezone: "Africa/Addis_Ababa",
          opens_at: "2020-01-01T06:00:00Z",
          closes_at: "2020-02-01T14:00:00Z",
          closes_at_display: "Feb 01, 2020, 17:00 EAT (Africa/Addis_Ababa)",
          application_state: "CLOSED",
          is_accepting_applications: false,
          cta: {
            type: "CLOSED",
            label: "Applications Closed",
            apply_enabled: false,
            is_external: false,
            external_url: null,
            destination_domain: "careers.uog.edu.et",
            external_notice: null,
            rel: "noopener noreferrer nofollow",
          },
          status: "PUBLISHED",
          published_at: "2020-01-01T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="archive-reference-role" />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Archive Reference Role" })).toBeTruthy();
    });
    expect(screen.getByText(/This vacancy is closed/i)).toBeTruthy();
    expect(screen.getByText(/Retained historical instructions for reference/)).toBeTruthy();
    expect(screen.queryByTestId("public-external-apply-cta")).toBeNull();
    expect(screen.queryByRole("link", { name: /Apply/i })).toBeNull();
  });

  it("renders Active/Closed & Archived tabs when archive_visibility is ARCHIVE_TAB and fetches view=archive", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        count: 0,
        next: null,
        previous: null,
        categories: [],
        results: [],
        settings: {
          page_size: 20,
          default_sort: "CLOSING_SOONEST",
          archive_visibility: "ARCHIVE_TAB",
          timezone: "Africa/Addis_Ababa",
          public_list_path: "/jobs",
          public_aggregation_eligible: false,
        },
        scope_mode: "mapped_organization",
        view: "active",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PublicJobNoticeBoardPage />);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "Closed & Archived" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("tab", { name: "Closed & Archived" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/site-context/jobs/?view=archive",
        expect.anything(),
      );
    });
  });

  it("displays manual cancellation reason and original amended deadline on public detail page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "55555555-5555-4555-8555-555555555555",
          site_code: "COI",
          organization_name: "Department of Computer Science",
          categories: [],
          reference_number: "UOG-CAN-2026-01",
          title: "Cancelled Systems Role",
          slug: "cancelled-systems-role",
          summary: "Cancelled role.",
          description: "<p>Historical details.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "TECHNICAL",
          employment_type: "FULL_TIME",
          experience_level: "",
          experience_years_min: null,
          experience_years_max: null,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          application_mode: "BOTH",
          application_instructions: "<p>Retained instructions.</p>",
          application_contact: "",
          external_apply_label: "Apply on External Website",
          external_apply_domain: "careers.uog.edu.et",
          effective_timezone: "Africa/Addis_Ababa",
          opens_at: "2026-12-01T06:00:00Z",
          closes_at: "2027-01-15T14:00:00Z",
          original_closes_at: "2026-12-31T14:00:00Z",
          original_closes_at_display: "Dec 31, 2026, 17:00 EAT (Africa/Addis_Ababa)",
          deadline_amended_count: 1,
          closes_at_display: "Jan 15, 2027, 17:00 EAT (Africa/Addis_Ababa)",
          editorial_status: "PUBLISHED",
          application_status: "CANCELLED",
          application_state: "CANCELLED",
          lifecycle_override: "CANCELLED",
          lifecycle_reason: "Departmental budget reallocation",
          is_accepting_applications: false,
          cta: {
            type: "CLOSED",
            label: "Vacancy Cancelled",
            apply_enabled: false,
            is_external: false,
            external_url: null,
            destination_domain: "careers.uog.edu.et",
            external_notice: null,
            rel: "noopener noreferrer nofollow",
          },
          status: "PUBLISHED",
          published_at: "2026-12-01T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="cancelled-systems-role" />);
    await waitFor(() => {
      expect(screen.getByText(/Departmental budget reallocation/)).toBeTruthy();
    });
    expect(screen.getByText(/Original published deadline: Dec 31, 2026, 17:00 EAT/)).toBeTruthy();
    expect(screen.queryByTestId("public-external-apply-cta")).toBeNull();
  });

  it("renders accessible official vacancy documents with file sizes, PDF preview, and graceful missing fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "88888888-8888-4888-8888-888888888888",
          site_code: "COI",
          organization_name: "HR Directorate",
          categories: [],
          reference_number: "UOG-HR-2026-88",
          title: "Administrative Officer",
          slug: "administrative-officer",
          summary: "Support university operations.",
          description: "<p>Full role description.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "ADMINISTRATIVE",
          employment_type: "FULL_TIME",
          experience_level: "MID",
          experience_years_min: 2,
          experience_years_max: null,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          opens_at: null,
          closes_at: null,
          editorial_status: "PUBLISHED",
          application_status: "OPEN",
          application_state: "OPEN",
          documents: [
            {
              id: "doc-att-1",
              title: "Official Recruitment Notice",
              document_type: "OFFICIAL_NOTICE",
              position: 0,
              version_policy: "PINNED",
              version: "1.0",
              revision_number: 1,
              effective_visibility: "PUBLIC",
              available: true,
              unavailable_reason: "",
              original_filename: "notice.pdf",
              file_type: "application/pdf",
              file_size: 256000,
              can_preview_inline: true,
              require_login: false,
              download_url: "/api/v1/site-context/jobs/administrative-officer/documents/doc-att-1/file/",
              preview_url:
                "/api/v1/site-context/jobs/administrative-officer/documents/doc-att-1/file/?inline=1",
            },
            {
              id: "doc-att-2",
              title: "Standard Application Form",
              document_type: "APPLICATION_FORM",
              position: 1,
              version_policy: "LATEST",
              version: "2.0",
              revision_number: 2,
              effective_visibility: "PUBLIC",
              available: true,
              unavailable_reason: "",
              original_filename: "form.docx",
              file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              file_size: 51200,
              can_preview_inline: false,
              require_login: false,
              download_url: "/api/v1/site-context/jobs/administrative-officer/documents/doc-att-2/file/",
              preview_url: null,
            },
            {
              id: "doc-att-3",
              title: "Archived Addendum",
              document_type: "ADDENDUM",
              position: 2,
              version_policy: "PINNED",
              version: "1.0",
              revision_number: 1,
              effective_visibility: "UNAVAILABLE",
              available: false,
              unavailable_reason: "This document is currently unavailable.",
              original_filename: null,
              file_type: null,
              file_size: null,
              can_preview_inline: false,
              require_login: false,
              download_url: null,
              preview_url: null,
            },
          ],
          status: "PUBLISHED",
          published_at: "2026-12-01T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="administrative-officer" />);
    await waitFor(() => {
      expect(screen.getByTestId("public-vacancy-documents")).toBeTruthy();
    });
    expect(screen.getByText("Official Recruitment Notice")).toBeTruthy();
    expect(screen.getByText("PDF · 250 KB")).toBeTruthy();
    const previewLink = screen.getByRole("link", {
      name: "Preview Official Recruitment Notice (PDF, 250 KB)",
    });
    expect(previewLink.getAttribute("href")).toContain("/documents/doc-att-1/file/?inline=1");
    const downloadPdf = screen.getByRole("link", {
      name: "Download Official Recruitment Notice (PDF, 250 KB)",
    });
    expect(downloadPdf.getAttribute("href")).toContain("/documents/doc-att-1/file/");

    expect(screen.getByText("Standard Application Form")).toBeTruthy();
    expect(screen.getByText("DOCX · 50 KB")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Preview Standard Application Form/ })).toBeNull();

    // Unavailable document degrades gracefully without breaking the page
    expect(screen.getByText("Archived Addendum")).toBeTruthy();
    expect(screen.getByText("This document is currently unavailable.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Download Archived Addendum/ })).toBeNull();
  });

  it("renders chronological follow-up notices timeline with published dates and authorized attachments", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "99999999-9999-4999-8999-999999999999",
          site_code: "COI",
          organization_name: "HR Directorate",
          categories: [],
          reference_number: "UOG-HR-2026-99",
          title: "Senior Accountant",
          slug: "senior-accountant",
          summary: "Closed vacancy with published follow-up notices.",
          description: "<p>Vacancy description.</p>",
          duties: "",
          requirements: "",
          positions_count: 1,
          location: "Gondar",
          workplace_mode: "ON_SITE",
          employment_category: "ADMINISTRATIVE",
          employment_type: "FULL_TIME",
          experience_level: "SENIOR",
          experience_years_min: 5,
          experience_years_max: null,
          salary_disclosure: "NOT_DISCLOSED",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_note: "",
          opens_at: null,
          closes_at: null,
          editorial_status: "PUBLISHED",
          application_status: "CLOSED",
          application_state: "CLOSED",
          documents: [],
          notices: [
            {
              id: "not-1",
              title: "Shortlisted Candidates for Written Exam",
              category: "SHORTLIST",
              body: "<p>Exam takes place on <strong>Monday at 9:00 AM</strong>.</p>",
              display_order: 0,
              published_at: "2026-12-05T06:00:00Z",
              published_at_display: "Dec 5, 2026, 09:00 EAT (Africa/Addis_Ababa)",
              documents: [
                {
                  id: "natt-1",
                  title: "Approved Shortlist PDF",
                  position: 0,
                  version_policy: "PINNED",
                  version: "1.0",
                  revision_number: 1,
                  effective_visibility: "PUBLIC",
                  available: true,
                  unavailable_reason: "",
                  original_filename: "shortlist.pdf",
                  file_type: "application/pdf",
                  file_size: 102400,
                  can_preview_inline: true,
                  require_login: false,
                  download_url:
                    "/api/v1/site-context/jobs/senior-accountant/notices/not-1/documents/natt-1/file/",
                  preview_url:
                    "/api/v1/site-context/jobs/senior-accountant/notices/not-1/documents/natt-1/file/?inline=1",
                },
              ],
            },
            {
              id: "not-2",
              title: "Final Selection Result",
              category: "RESULT",
              body: "<p>HR-approved final selection posted.</p>",
              display_order: 1,
              published_at: "2026-12-12T06:00:00Z",
              published_at_display: "Dec 12, 2026, 09:00 EAT (Africa/Addis_Ababa)",
              documents: [],
            },
          ],
          status: "PUBLISHED",
          published_at: "2026-11-15T06:00:00Z",
        }),
      }),
    );

    render(<PublicJobNoticeDetailPage slug="senior-accountant" />);
    await waitFor(() => {
      expect(screen.getByTestId("public-vacancy-notices-timeline")).toBeTruthy();
    });
    expect(screen.getByText("Shortlisted Candidates for Written Exam")).toBeTruthy();
    expect(screen.getByText("Final Selection Result")).toBeTruthy();
    expect(screen.getByText(/Published Dec 5, 2026, 09:00 EAT/)).toBeTruthy();
    const previewLink = screen.getByRole("link", {
      name: "Preview Approved Shortlist PDF (PDF, 100 KB)",
    });
    expect(previewLink.getAttribute("href")).toContain(
      "/notices/not-1/documents/natt-1/file/?inline=1",
    );
  });
});
