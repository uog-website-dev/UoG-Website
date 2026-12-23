import type { SiteStaffProfile, StaffProfileCategory, StaffProfileStatus } from "@uog/types";
import { APP_BASE_PATH } from "@/base-path";

/** Admin media route for a staff photo. API asset URLs 404 under the admin base path. */
export function staffPhotoSrc(photoUrl?: string | null): string | undefined {
  if (!photoUrl) return undefined;
  const match = /\/sites\/(\d+)\/assets\/([0-9a-f-]{36})\/image\/?/i.exec(photoUrl);
  if (match) return `${APP_BASE_PATH}/sites/${match[1]}/media/${match[2]}/image?variant=display`;
  if (photoUrl.startsWith("http") || photoUrl.startsWith(`${APP_BASE_PATH}/`)) return photoUrl;
  return `${APP_BASE_PATH}${photoUrl.startsWith("/") ? photoUrl : `/${photoUrl}`}`;
}

/**
 * The ETag the API issues for a Staff profile (see `staff_profile_etag` in the
 * backend). List rows carry no ETag header, so actions started from the list
 * rebuild it from the row's version; a stale version is rejected with 412.
 */
export function staffProfileEtag(profile: Pick<SiteStaffProfile, "home_site" | "id" | "version">): string {
  return `"site-staff-profile-${profile.home_site}-${profile.id}-v${profile.version}"`;
}

export const STAFF_CATEGORY_LABELS: Record<StaffProfileCategory, string> = {
  FACULTY: "Faculty",
  ACADEMIC_STAFF: "Academic staff",
  ADMINISTRATIVE: "Administrative staff",
  RESEARCH: "Research staff",
  OTHER: "Other staff",
};

export const STAFF_STATUS_LABELS: Record<StaffProfileStatus, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

const HONORIFICS = new Set([
  "mr", "mrs", "ms", "miss", "dr", "prof", "professor", "ato", "w/ro", "w/t",
  "eng", "engr", "sir", "rev", "assoc", "asst", "phd", "msc", "bsc",
]);

/** "Dr. Ada Lovelace" → "AL": titles and bracketed notes are skipped. */
export function staffInitials(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/[\s,]+/)
    .map((word) => word.replace(/\.$/, ""))
    .filter((word) => word && !HONORIFICS.has(word.toLowerCase()));
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1]?.[0] ?? "" : "";
  return `${first}${last}`.toUpperCase();
}

/** Primary affiliation name, falling back to the stewarding organization. */
export function staffOrganizationName(profile: SiteStaffProfile): string | null {
  const affiliations = profile.affiliations ?? [];
  const primary = affiliations.find((row) => row.is_primary) ?? affiliations[0];
  return primary?.organization_name || profile.steward_organization_name || null;
}

/** Card style shared by every section of the Staff profile and settings forms. */
export const STAFF_SECTION_SX = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  p: { xs: 2, sm: 3 },
  border: 1,
  borderColor: "divider",
  borderRadius: 3,
  bgcolor: "background.paper",
} as const;
