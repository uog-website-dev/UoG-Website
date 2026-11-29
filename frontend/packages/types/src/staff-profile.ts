export type StaffProfileStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type StaffProfileCategory =
  | "FACULTY"
  | "ACADEMIC_STAFF"
  | "ADMINISTRATIVE"
  | "RESEARCH"
  | "OTHER";

export interface StaffProfileDuplicateWarning {
  code: string;
  message: string;
  profile_id: string;
  full_name?: string;
  display_name?: string;
  status?: string;
}

export interface SiteStaffProfile {
  id: string;
  home_site: number;
  home_site_code?: string | null;
  steward_organization: number;
  steward_organization_name?: string | null;
  institutional_identifier: string;
  full_name: string;
  display_name: string;
  slug: string;
  category: StaffProfileCategory;
  professional_title: string;
  status: StaffProfileStatus;
  can_edit_canonical: boolean;
  duplicate_warnings?: StaffProfileDuplicateWarning[];
  published_at: string | null;
  archived_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  preview?: boolean;
}

export type SiteStaffProfileInput = Partial<
  Pick<
    SiteStaffProfile,
    | "institutional_identifier"
    | "full_name"
    | "display_name"
    | "slug"
    | "category"
    | "professional_title"
    | "steward_organization"
  >
>;

export function emptyStaffProfileInput(): SiteStaffProfileInput {
  return {
    institutional_identifier: "",
    full_name: "",
    display_name: "",
    slug: "",
    category: "OTHER",
    professional_title: "",
  };
}
