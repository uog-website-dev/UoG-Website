export type JobNoticeSort =
  | "CLOSING_SOONEST"
  | "PUBLISHED_DESC"
  | "TITLE_ASC"
  | "DEPARTMENT_ASC";

export type JobNoticeArchiveVisibility =
  | "SHOW_CLOSED"
  | "ARCHIVE_TAB"
  | "HIDE_CLOSED";

export type VacancyStatus = "DRAFT" | "PUBLISHED" | "CLOSED" | "CANCELLED" | "ARCHIVED";

export type VacancyEditorialStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export type VacancyLifecycleOverride = "" | "CLOSED" | "CANCELLED";

export type VacancyApplicationMode =
  | "INSTRUCTIONS_ONLY"
  | "EXTERNAL_LINK_ONLY"
  | "BOTH";

export type VacancyApplicationState =
  | "DRAFT"
  | "UPCOMING"
  | "OPEN"
  | "CLOSED"
  | "CANCELLED";

export type VacancyCtaType = "EXTERNAL_APPLY" | "HOW_TO_APPLY" | "CLOSED";

export type VacancyDocumentType =
  | "OFFICIAL_NOTICE"
  | "JOB_DESCRIPTION"
  | "APPLICATION_FORM"
  | "ELIGIBILITY_CRITERIA"
  | "ADDENDUM"
  | "OTHER";

export type VacancyDocumentVersionPolicy = "PINNED" | "LATEST";

export type VacancyDocumentEffectiveVisibility =
  | "PUBLIC"
  | "LOGIN_REQUIRED"
  | "DRAFT"
  | "RESTRICTED"
  | "UNAVAILABLE";

export interface AvailableVacancyDocumentRecord {
  id: string;
  site: number;
  title: string;
  slug: string;
  version: string;
  revision_number: number;
  status: string;
  visibility: string;
  visible_to_public: boolean;
  require_login_to_download: boolean;
  is_publicly_eligible: boolean;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
}

export interface VacancyDocumentAttachmentRecord {
  id: string;
  vacancy: string;
  site: number;
  document_id: string | null;
  document_site: number | null;
  title: string;
  custom_title: string;
  document_title: string | null;
  document_type: VacancyDocumentType;
  position: number;
  version_policy: VacancyDocumentVersionPolicy;
  effective_version: string;
  effective_revision_number: number | null;
  latest_version: string | null;
  latest_revision_number: number | null;
  has_newer_version: boolean;
  document_status: string;
  effective_visibility: VacancyDocumentEffectiveVisibility;
  available: boolean;
  unavailable_reason: string;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
  can_preview_inline: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface PublicVacancyDocumentRecord {
  id: string;
  title: string;
  document_type: VacancyDocumentType;
  position: number;
  version_policy: VacancyDocumentVersionPolicy;
  version: string;
  revision_number: number | null;
  effective_visibility: "PUBLIC" | "LOGIN_REQUIRED" | "UNAVAILABLE";
  available: boolean;
  unavailable_reason: string;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
  can_preview_inline: boolean;
  require_login: boolean;
  download_url: string | null;
  preview_url: string | null;
}

export type VacancyNoticeCategory = "SHORTLIST" | "EXAM" | "INTERVIEW" | "RESULT" | "OTHER";

export type VacancyNoticeStatus = "DRAFT" | "PUBLISHED" | "WITHDRAWN";

export interface VacancyNoticeDocumentRecord {
  id: string;
  notice: string;
  site: number;
  document_id: string | null;
  document_site: number | null;
  title: string;
  custom_title: string;
  document_title: string | null;
  position: number;
  version_policy: VacancyDocumentVersionPolicy;
  effective_version: string;
  effective_revision_number: number | null;
  latest_version: string | null;
  latest_revision_number: number | null;
  has_newer_version: boolean;
  document_status: string;
  effective_visibility: VacancyDocumentEffectiveVisibility;
  available: boolean;
  unavailable_reason: string;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
  can_preview_inline: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface VacancyNoticeRecord {
  id: string;
  site: number;
  vacancy: string;
  title: string;
  category: VacancyNoticeCategory;
  body: string;
  status: VacancyNoticeStatus;
  display_order: number;
  hr_approval_confirmed: boolean;
  hr_approval_confirmed_at: string | null;
  hr_approval_confirmed_by: number | null;
  published_at: string | null;
  published_at_display: string | null;
  withdrawn_at: string | null;
  withdrawal_reason: string;
  version: number;
  documents: VacancyNoticeDocumentRecord[];
  created_by: number | null;
  updated_by: number | null;
  created_at: string | null;
  updated_at: string | null;
  etag?: string;
}

export interface VacancyNoticeRevisionRecord {
  id: string;
  site: number;
  vacancy: string;
  notice: string;
  version: number;
  event_type: string;
  status: VacancyNoticeStatus;
  reason: string;
  changed_fields: string[];
  snapshot: Record<string, unknown>;
  actor: number | null;
  actor_email: string | null;
  created_at: string | null;
}

export interface PublicVacancyNoticeDocumentRecord {
  id: string;
  title: string;
  position: number;
  version_policy: VacancyDocumentVersionPolicy;
  version: string;
  revision_number: number | null;
  effective_visibility: "PUBLIC" | "LOGIN_REQUIRED" | "UNAVAILABLE";
  available: boolean;
  unavailable_reason: string;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
  can_preview_inline: boolean;
  require_login: boolean;
  download_url: string | null;
  preview_url: string | null;
}

export interface PublicVacancyNoticeRecord {
  id: string;
  title: string;
  category: VacancyNoticeCategory;
  body: string;
  display_order: number;
  published_at: string | null;
  published_at_display: string | null;
  documents: PublicVacancyNoticeDocumentRecord[];
}

export interface VacancyCtaMetadata {
  type: VacancyCtaType;
  label: string;
  apply_enabled: boolean;
  is_external: boolean;
  external_url: string | null;
  destination_domain: string | null;
  external_notice: string | null;
  rel: string;
}

export type VacancyEmploymentCategory =
  | "ACADEMIC"
  | "ADMINISTRATIVE"
  | "TECHNICAL"
  | "RESEARCH"
  | "CLINICAL"
  | "SUPPORT"
  | "OTHER";

export type VacancyEmploymentType =
  | "FULL_TIME"
  | "PART_TIME"
  | "CONTRACT"
  | "TEMPORARY"
  | "VISITING"
  | "INTERNSHIP"
  | "OTHER";

export type VacancyWorkplaceMode = "ON_SITE" | "HYBRID" | "REMOTE";

export type VacancyExperienceLevel =
  | ""
  | "ENTRY"
  | "MID"
  | "SENIOR"
  | "LEAD"
  | "EXECUTIVE"
  | "ACADEMIC_RANK";

export type VacancySalaryDisclosure =
  | "NOT_DISCLOSED"
  | "RANGE"
  | "FIXED"
  | "NEGOTIABLE"
  | "INSTITUTIONAL_SCALE";

export type VacancySalaryPeriod = "MONTHLY" | "ANNUAL" | "HOURLY" | "CONTRACT";

export interface VacancyCategoryRecord {
  id: string;
  site: number;
  code: string;
  name: string;
  slug: string;
  description: string;
  position: number;
  is_active: boolean;
  vacancy_count: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface VacancyCategorySummary {
  id: string;
  code: string;
  name: string;
  slug: string;
  position?: number;
  is_active?: boolean;
  vacancy_count?: number;
}

export interface VacancyOrganizationOption {
  id: number;
  code: string;
  name: string;
  unit_type: string;
}

export interface VacancyRecord {
  id: string;
  site: number;
  site_code: string | null;
  organization: number;
  organization_name: string | null;
  organization_code: string | null;
  categories: string[];
  category_items: VacancyCategorySummary[];
  reference_number: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  is_featured?: boolean;
  positions_count: number;
  location: string;
  workplace_mode: VacancyWorkplaceMode;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  experience_level: VacancyExperienceLevel;
  experience_years_min: number | null;
  experience_years_max: number | null;
  salary_disclosure: VacancySalaryDisclosure;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string;
  salary_period: VacancySalaryPeriod;
  salary_note: string;
  application_mode?: VacancyApplicationMode;
  application_instructions?: string;
  application_contact?: string;
  external_apply_url?: string;
  external_apply_label?: string;
  application_timezone?: string;
  external_apply_domain?: string | null;
  effective_timezone?: string;
  opens_at: string | null;
  closes_at: string | null;
  original_closes_at?: string | null;
  original_closes_at_display?: string | null;
  deadline_amended_count?: number;
  scheduled_publish_at?: string | null;
  is_scheduled_pending?: boolean;
  opens_at_local?: string | null;
  closes_at_local?: string | null;
  opens_at_display?: string | null;
  closes_at_display?: string | null;
  editorial_status?: VacancyEditorialStatus;
  application_status?: VacancyApplicationState;
  application_state?: VacancyApplicationState;
  lifecycle_override?: VacancyLifecycleOverride;
  lifecycle_reason?: string;
  closed_at?: string | null;
  cancelled_at?: string | null;
  is_accepting_applications?: boolean;
  cta?: VacancyCtaMetadata;
  documents?: VacancyDocumentAttachmentRecord[];
  notices?: VacancyNoticeRecord[];
  status: VacancyStatus;
  published_at: string | null;
  archived_at: string | null;
  duplicated_from: string | null;
  version: number;
  created_by: number | null;
  updated_by: number | null;
  created_at: string | null;
  updated_at: string | null;
  etag?: string;
}

export interface VacancyRevisionRecord {
  id: string;
  vacancy: string;
  site: number;
  version: number;
  event_type: string;
  status: VacancyStatus;
  reason?: string;
  changed_fields: string[];
  snapshot: Record<string, unknown>;
  actor: number | null;
  actor_email: string | null;
  created_at: string | null;
}

export interface VacancyWriteInput {
  organization?: number;
  categories?: string[];
  reference_number?: string;
  title?: string;
  slug?: string;
  summary?: string;
  description?: string;
  duties?: string;
  requirements?: string;
  is_featured?: boolean;
  positions_count?: number;
  location?: string;
  workplace_mode?: VacancyWorkplaceMode;
  employment_category?: VacancyEmploymentCategory;
  employment_type?: VacancyEmploymentType;
  experience_level?: VacancyExperienceLevel;
  experience_years_min?: number | null;
  experience_years_max?: number | null;
  salary_disclosure?: VacancySalaryDisclosure;
  salary_min?: string | number | null;
  salary_max?: string | number | null;
  salary_currency?: string;
  salary_period?: VacancySalaryPeriod;
  salary_note?: string;
  application_mode?: VacancyApplicationMode;
  application_instructions?: string;
  application_contact?: string;
  external_apply_url?: string;
  external_apply_label?: string;
  application_timezone?: string;
  opens_at?: string | null;
  closes_at?: string | null;
  scheduled_publish_at?: string | null;
  amendment_reason?: string;
}

export interface PublicVacancySeoMetadata {
  meta_title: string;
  meta_description: string;
  canonical_path: string;
  robots: string;
}

export interface PublicVacancyBreadcrumb {
  label: string;
  href: string;
}

export interface PublicVacancyRecord {
  id: string;
  site_code: string | null;
  site_name?: string | null;
  organization_id?: number | null;
  organization_name: string | null;
  categories: VacancyCategorySummary[];
  reference_number: string;
  title: string;
  slug: string;
  canonical_path?: string;
  seo?: PublicVacancySeoMetadata;
  breadcrumbs?: PublicVacancyBreadcrumb[];
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  is_featured?: boolean;
  positions_count: number;
  location: string;
  workplace_mode: VacancyWorkplaceMode;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  experience_level: VacancyExperienceLevel;
  experience_years_min: number | null;
  experience_years_max: number | null;
  salary_disclosure: VacancySalaryDisclosure;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string | null;
  salary_period: VacancySalaryPeriod | null;
  salary_note: string;
  application_mode?: VacancyApplicationMode;
  application_instructions?: string;
  application_contact?: string;
  external_apply_label?: string;
  external_apply_domain?: string | null;
  effective_timezone?: string;
  opens_at: string | null;
  closes_at: string | null;
  original_closes_at?: string | null;
  original_closes_at_display?: string | null;
  deadline_amended_count?: number;
  opens_at_local?: string | null;
  closes_at_local?: string | null;
  opens_at_display?: string | null;
  closes_at_display?: string | null;
  editorial_status?: VacancyEditorialStatus;
  application_status?: VacancyApplicationState;
  application_state?: VacancyApplicationState;
  lifecycle_override?: VacancyLifecycleOverride;
  lifecycle_reason?: string;
  is_accepting_applications?: boolean;
  cta?: VacancyCtaMetadata;
  documents?: PublicVacancyDocumentRecord[];
  notices?: PublicVacancyNoticeRecord[];
  status?: VacancyStatus;
  published_at: string | null;
}

export type PublicVacancyStatusFilter = "" | "OPEN" | "UPCOMING" | "CLOSED";

export interface PublicVacancyStatusCounts {
  all: number;
  open: number;
  upcoming: number;
  closed: number;
}

export interface PublicVacancyOrganizationFilter {
  id: number;
  code: string;
  name: string;
  unit_type: string;
  vacancy_count: number;
}

export type PublicVacancyLetterFilter = "" | "OTHER" | string;

export interface PublicVacancyLetterCount {
  value: string;
  label: string;
  available: boolean;
  count: number;
}

export interface PublicJobNoticeBoardResponse {
  count: number;
  next: string | null;
  previous: string | null;
  page?: number;
  page_size?: number;
  total_pages?: number;
  results: PublicVacancyRecord[];
  categories?: VacancyCategorySummary[];
  organizations?: PublicVacancyOrganizationFilter[];
  status_counts?: PublicVacancyStatusCounts;
  letter_counts?: PublicVacancyLetterCount[];
  letter?: PublicVacancyLetterFilter | null;
  archive_count?: number;
  sort?: JobNoticeSort;
  status?: PublicVacancyStatusFilter;
  timezone?: string;
  settings?: SiteJobNoticeSettings;
  scope_mode?: string;
  view?: "active" | "archive" | string;
}

export const VACANCY_LATIN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" as const;

export const VACANCY_SORT_OPTIONS: readonly { value: JobNoticeSort; label: string }[] = [
  { value: "CLOSING_SOONEST", label: "Closing soonest" },
  { value: "PUBLISHED_DESC", label: "Newest published" },
  { value: "TITLE_ASC", label: "Title (A–Z)" },
  { value: "DEPARTMENT_ASC", label: "Organization (A–Z)" },
];

export interface SiteJobNoticeSettings {
  page_size: number;
  default_sort: JobNoticeSort;
  archive_visibility: JobNoticeArchiveVisibility;
  timezone: string;
  public_list_path: string;
  public_aggregation_eligible: boolean;
}

export interface JobNoticeScope {
  organization_unit_id: number | null;
  organization_ids: number[];
  mode: "mapped_organization" | "main_with_eligible_aggregation" | string;
  aggregation_site_ids: number[];
  aggregation_write_access: boolean;
}

export const VACANCY_APPLICATION_MODES: readonly { value: VacancyApplicationMode; label: string }[] = [
  { value: "INSTRUCTIONS_ONLY", label: "Instructions only (How to Apply)" },
  { value: "EXTERNAL_LINK_ONLY", label: "External link only (Apply on External Website)" },
  { value: "BOTH", label: "Both instructions and external link" },
];

export const VACANCY_DOCUMENT_TYPES: readonly { value: VacancyDocumentType; label: string }[] = [
  { value: "OFFICIAL_NOTICE", label: "Official Notice" },
  { value: "JOB_DESCRIPTION", label: "Job Description / TOR" },
  { value: "APPLICATION_FORM", label: "Official Form" },
  { value: "ELIGIBILITY_CRITERIA", label: "Eligibility Criteria" },
  { value: "ADDENDUM", label: "Addendum / Corrigendum" },
  { value: "OTHER", label: "Other Supporting Document" },
];

export const VACANCY_DOCUMENT_VERSION_POLICIES: readonly {
  value: VacancyDocumentVersionPolicy;
  label: string;
}[] = [
  { value: "PINNED", label: "Pinned version (preserve attached version)" },
  { value: "LATEST", label: "Always latest approved version" },
];

export const VACANCY_NOTICE_CATEGORIES: readonly {
  value: VacancyNoticeCategory;
  label: string;
}[] = [
  { value: "SHORTLIST", label: "Shortlist" },
  { value: "EXAM", label: "Exam Notice" },
  { value: "INTERVIEW", label: "Interview Notice" },
  { value: "RESULT", label: "Final Result" },
  { value: "OTHER", label: "Other Update" },
];

export const VACANCY_EMPLOYMENT_CATEGORIES: readonly { value: VacancyEmploymentCategory; label: string }[] = [
  { value: "ACADEMIC", label: "Academic" },
  { value: "ADMINISTRATIVE", label: "Administrative" },
  { value: "TECHNICAL", label: "Technical" },
  { value: "RESEARCH", label: "Research" },
  { value: "CLINICAL", label: "Clinical" },
  { value: "SUPPORT", label: "Support" },
  { value: "OTHER", label: "Other" },
];

export const VACANCY_EMPLOYMENT_TYPES: readonly { value: VacancyEmploymentType; label: string }[] = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "PART_TIME", label: "Part-time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "TEMPORARY", label: "Temporary" },
  { value: "VISITING", label: "Visiting" },
  { value: "INTERNSHIP", label: "Internship" },
  { value: "OTHER", label: "Other" },
];

export const VACANCY_WORKPLACE_MODES: readonly { value: VacancyWorkplaceMode; label: string }[] = [
  { value: "ON_SITE", label: "On-site" },
  { value: "HYBRID", label: "Hybrid" },
  { value: "REMOTE", label: "Remote" },
];

export const VACANCY_EXPERIENCE_LEVELS: readonly { value: VacancyExperienceLevel; label: string }[] = [
  { value: "", label: "Not specified" },
  { value: "ENTRY", label: "Entry level" },
  { value: "MID", label: "Mid level" },
  { value: "SENIOR", label: "Senior level" },
  { value: "LEAD", label: "Lead / Principal" },
  { value: "EXECUTIVE", label: "Executive" },
  { value: "ACADEMIC_RANK", label: "Academic rank" },
];

export const VACANCY_SALARY_DISCLOSURES: readonly { value: VacancySalaryDisclosure; label: string }[] = [
  { value: "NOT_DISCLOSED", label: "Not disclosed" },
  { value: "RANGE", label: "Salary range" },
  { value: "FIXED", label: "Fixed amount" },
  { value: "NEGOTIABLE", label: "Negotiable" },
  { value: "INSTITUTIONAL_SCALE", label: "Institutional scale" },
];

export const VACANCY_SALARY_PERIODS: readonly { value: VacancySalaryPeriod; label: string }[] = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "ANNUAL", label: "Annual" },
  { value: "HOURLY", label: "Hourly" },
  { value: "CONTRACT", label: "Per contract" },
];

const SORTS: readonly JobNoticeSort[] = [
  "CLOSING_SOONEST",
  "PUBLISHED_DESC",
  "TITLE_ASC",
  "DEPARTMENT_ASC",
];

const ARCHIVE_VISIBILITIES: readonly JobNoticeArchiveVisibility[] = [
  "SHOW_CLOSED",
  "ARCHIVE_TAB",
  "HIDE_CLOSED",
];

export function defaultSiteJobNoticeSettings(): SiteJobNoticeSettings {
  return {
    page_size: 20,
    default_sort: "CLOSING_SOONEST",
    archive_visibility: "SHOW_CLOSED",
    timezone: "Africa/Addis_Ababa",
    public_list_path: "/jobs",
    public_aggregation_eligible: false,
  };
}

export function jobNoticeSettingsFrom(value: unknown): SiteJobNoticeSettings {
  const result = defaultSiteJobNoticeSettings();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const row = value as Record<string, unknown>;
  if (
    typeof row.page_size === "number" &&
    Number.isInteger(row.page_size) &&
    row.page_size >= 5 &&
    row.page_size <= 100
  ) {
    result.page_size = row.page_size;
  }
  if (typeof row.default_sort === "string" && (SORTS as readonly string[]).includes(row.default_sort)) {
    result.default_sort = row.default_sort as JobNoticeSort;
  }
  if (
    typeof row.archive_visibility === "string" &&
    (ARCHIVE_VISIBILITIES as readonly string[]).includes(row.archive_visibility)
  ) {
    result.archive_visibility = row.archive_visibility as JobNoticeArchiveVisibility;
  }
  if (typeof row.timezone === "string" && row.timezone.trim()) {
    result.timezone = row.timezone.trim();
  }
  if (typeof row.public_list_path === "string" && row.public_list_path.trim()) {
    result.public_list_path = row.public_list_path.trim();
  }
  if (typeof row.public_aggregation_eligible === "boolean") {
    result.public_aggregation_eligible = row.public_aggregation_eligible;
  }
  return result;
}

/** Lean vacancy row for Site Admin overview / export table (P0-JOB-012). */
export interface VacancyOverviewRow {
  id: string;
  reference_number: string;
  title: string;
  slug: string;
  organization: number | null;
  organization_name: string | null;
  organization_code: string | null;
  categories: string[];
  category_items: Array<{ id: string; name: string; slug: string; position: number }>;
  editorial_status: VacancyStatus;
  status: VacancyStatus;
  application_status: VacancyApplicationState;
  lifecycle_override?: VacancyLifecycleOverride | "";
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  workplace_mode: VacancyWorkplaceMode;
  location: string;
  is_featured: boolean;
  opens_at: string | null;
  closes_at: string | null;
  closes_at_display?: string | null;
  effective_timezone?: string | null;
  published_at: string | null;
  updated_at: string | null;
}

export interface VacancyOverviewOrganizationCount {
  id: number;
  name: string;
  code: string;
  count: number;
}

export interface VacancyOverviewCategoryCount {
  id: string;
  name: string;
  slug: string;
  count: number;
}

export interface VacancyOverviewPayload {
  schema_version: number;
  site: number;
  generated_at: string;
  timezone: string;
  closing_within_days: number;
  counts: {
    total: number;
    editorial: Partial<Record<VacancyStatus, number>>;
    application: Partial<Record<VacancyApplicationState, number>>;
    closing_soon: number;
  };
  by_organization: VacancyOverviewOrganizationCount[];
  by_category: VacancyOverviewCategoryCount[];
  filters: Record<string, unknown>;
  count: number;
  page: number;
  page_size: number;
  results: VacancyOverviewRow[];
}
