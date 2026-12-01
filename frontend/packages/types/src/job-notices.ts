export type JobNoticeSort =
  | "CLOSING_SOONEST"
  | "PUBLISHED_DESC"
  | "TITLE_ASC"
  | "DEPARTMENT_ASC";

export type JobNoticeArchiveVisibility =
  | "SHOW_CLOSED"
  | "ARCHIVE_TAB"
  | "HIDE_CLOSED";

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
