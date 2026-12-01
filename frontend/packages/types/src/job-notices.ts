export type JobNoticeSort =
  | "CLOSING_SOONEST"
  | "PUBLISHED_DESC"
  | "TITLE_ASC"
  | "DEPARTMENT_ASC";

export type JobNoticeArchiveVisibility =
  | "SHOW_CLOSED"
  | "ARCHIVE_TAB"
  | "HIDE_CLOSED";

export type VacancyStatus = "DRAFT" | "PUBLISHED" | "CLOSED" | "ARCHIVED";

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
  reference_number: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  positions_count: number;
  location: string;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  opens_at: string | null;
  closes_at: string | null;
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
  changed_fields: string[];
  snapshot: Record<string, unknown>;
  actor: number | null;
  actor_email: string | null;
  created_at: string | null;
}

export interface VacancyWriteInput {
  organization?: number;
  reference_number?: string;
  title?: string;
  slug?: string;
  summary?: string;
  description?: string;
  duties?: string;
  requirements?: string;
  positions_count?: number;
  location?: string;
  employment_category?: VacancyEmploymentCategory;
  employment_type?: VacancyEmploymentType;
  opens_at?: string | null;
  closes_at?: string | null;
}

export interface PublicVacancyRecord {
  id: string;
  site_code: string | null;
  organization_name: string | null;
  reference_number: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  positions_count: number;
  location: string;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  opens_at: string | null;
  closes_at: string | null;
  published_at: string | null;
}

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
