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

export interface StaffExternalLink {
  label: string;
  url: string;
}

export interface StaffAboutSection {
  title: string;
  body: string;
}

export type StaffSocialPlatform =
  | "LINKEDIN"
  | "X"
  | "FACEBOOK"
  | "INSTAGRAM"
  | "YOUTUBE"
  | "TELEGRAM"
  | "TIKTOK"
  | "GITHUB"
  | "RESEARCHGATE"
  | "ACADEMIA";

export interface StaffSocialLink {
  platform: StaffSocialPlatform;
  url: string;
}

/** Display names and allowed hosts for each social platform (mirrors the API's validation). */
export const STAFF_SOCIAL_PLATFORMS: { value: StaffSocialPlatform; label: string; host: string; example: string }[] = [
  { value: "LINKEDIN", label: "LinkedIn", host: "linkedin.com", example: "https://www.linkedin.com/in/username" },
  { value: "X", label: "X (Twitter)", host: "x.com", example: "https://x.com/username" },
  { value: "FACEBOOK", label: "Facebook", host: "facebook.com", example: "https://www.facebook.com/username" },
  { value: "INSTAGRAM", label: "Instagram", host: "instagram.com", example: "https://www.instagram.com/username" },
  { value: "YOUTUBE", label: "YouTube", host: "youtube.com", example: "https://www.youtube.com/@channel" },
  { value: "TELEGRAM", label: "Telegram", host: "t.me", example: "https://t.me/username" },
  { value: "TIKTOK", label: "TikTok", host: "tiktok.com", example: "https://www.tiktok.com/@username" },
  { value: "GITHUB", label: "GitHub", host: "github.com", example: "https://github.com/username" },
  { value: "RESEARCHGATE", label: "ResearchGate", host: "researchgate.net", example: "https://www.researchgate.net/profile/Name" },
  { value: "ACADEMIA", label: "Academia.edu", host: "academia.edu", example: "https://university.academia.edu/Name" },
];

export interface StaffContactVisibility {
  photo: boolean;
  institutional_email: boolean;
  office_phone: boolean;
  office_location: boolean;
  professional_website: boolean;
  approved_external_links: boolean;
  social_links?: boolean;
}

export type StaffAffiliationType =
  | "PRIMARY_APPOINTMENT"
  | "JOINT"
  | "SECONDARY"
  | "VISITING"
  | "ADJUNCT"
  | "RESEARCH"
  | "OTHER";

export type StaffAffiliationVisibility = "PUBLIC" | "HIDDEN";

export type StaffLeadershipRole =
  | "DEAN"
  | "VICE_DEAN"
  | "DIRECTOR"
  | "DEPARTMENT_HEAD"
  | "CHAIR"
  | "COORDINATOR"
  | "OTHER";

export interface StaffLeadershipAssignment {
  id: string;
  staff_profile: string;
  organization: number;
  organization_name?: string | null;
  organization_code?: string | null;
  role: StaffLeadershipRole;
  role_title: string;
  starts_on: string | null;
  ends_on: string | null;
  is_public: boolean;
  is_exclusive: boolean;
  sort_order: number;
  version?: number;
  created_at?: string;
  updated_at?: string;
  can_manage?: boolean;
}

export type StaffLeadershipInput = Partial<
  Pick<
    StaffLeadershipAssignment,
    | "organization"
    | "role"
    | "role_title"
    | "starts_on"
    | "ends_on"
    | "is_public"
    | "is_exclusive"
    | "sort_order"
  >
>;

export interface PublicLeadershipCard {
  id: string;
  role: StaffLeadershipRole;
  role_title: string;
  organization: number;
  organization_name?: string | null;
  organization_code?: string | null;
  sort_order: number;
  starts_on: string | null;
  ends_on: string | null;
  staff_profile: {
    id: string;
    slug: string;
    display_name: string;
    professional_title: string;
    photo_url?: string | null;
    photo_alt_text?: string;
    profile_path: string;
  };
}

export interface StaffAffiliation {
  id: string;
  staff_profile: string;
  organization: number;
  organization_name?: string | null;
  organization_code?: string | null;
  is_primary: boolean;
  position: string;
  rank: string;
  affiliation_type: StaffAffiliationType;
  starts_on: string | null;
  ends_on: string | null;
  visibility: StaffAffiliationVisibility;
  sort_order: number;
  version?: number;
  created_at?: string;
  updated_at?: string;
  can_manage?: boolean;
}

export interface PublicStaffAffiliation {
  organization: number;
  organization_name?: string | null;
  organization_code?: string | null;
  is_primary: boolean;
  position?: string;
  rank?: string;
  affiliation_type: string;
  sort_order: number;
}

export type StaffAffiliationInput = Partial<
  Pick<
    StaffAffiliation,
    | "organization"
    | "is_primary"
    | "position"
    | "rank"
    | "affiliation_type"
    | "starts_on"
    | "ends_on"
    | "visibility"
    | "sort_order"
  >
>;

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
  photo_asset: string | null;
  photo_alt_text: string;
  photo_url?: string | null;
  institutional_email: string;
  office_phone: string;
  office_location: string;
  professional_website: string;
  approved_external_links: StaffExternalLink[];
  social_links?: StaffSocialLink[];
  contact_visibility: StaffContactVisibility;
  affiliations?: StaffAffiliation[];
  biography: string;
  teaching_interests: string;
  responsibilities: string;
  about_sections?: StaffAboutSection[];
  orcid: string;
  google_scholar_url: string;
  research_url: string;
  qualifications?: StaffQualification[];
  experiences?: StaffExperience[];
  research_keywords?: StaffResearchKeywordLink[];
  publications?: StaffPublicationAssociation[];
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

/** Public payload: private contact keys are omitted entirely when not public. */
export interface PublicStaffProfile {
  id: string;
  slug: string;
  display_name: string;
  full_name: string;
  category: string;
  professional_title: string;
  home_site: number;
  home_site_code?: string | null;
  photo_url?: string;
  photo_alt_text?: string;
  institutional_email?: string;
  office_phone?: string;
  office_location?: string;
  professional_website?: string;
  approved_external_links?: StaffExternalLink[];
  social_links?: StaffSocialLink[];
  affiliations?: PublicStaffAffiliation[];
  biography?: string;
  teaching_interests?: string;
  responsibilities?: string;
  about_sections?: StaffAboutSection[];
  qualifications?: PublicStaffQualification[];
  experiences?: PublicStaffExperience[];
  research_keywords?: string[];
  publications?: PublicStaffPublication[];
  orcid?: string;
  orcid_url?: string;
  google_scholar_url?: string;
  research_url?: string;
}

export type StaffPublicationType =
  | "JOURNAL"
  | "CONFERENCE"
  | "BOOK"
  | "CHAPTER"
  | "REPORT"
  | "THESIS"
  | "PREPRINT"
  | "OTHER";

export interface StaffResearchKeywordLink {
  id: string;
  keyword: string;
  label: string;
  normalized: string;
  sort_order: number;
}

export interface StaffPublication {
  id: string;
  home_site: number;
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  publication_type: StaffPublicationType;
  description: string;
  version?: number;
  duplicate_warnings?: { code: string; message: string; publication_id?: string; title?: string }[];
}

export interface StaffPublicationAssociation {
  id: string;
  staff_profile: string;
  publication: string;
  sort_order: number;
  version?: number;
  publication_detail?: StaffPublication;
  duplicate_warnings?: StaffPublication["duplicate_warnings"];
}

export interface PublicStaffPublication {
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  publication_type: string;
  sort_order: number;
  doi?: string;
  doi_url?: string;
  url?: string;
  description?: string;
}

export type StaffPublicationInput = Partial<
  Pick<StaffPublication, "title" | "authors" | "year" | "venue" | "doi" | "url" | "publication_type" | "description">
> & { publication?: string; sort_order?: number };

export interface StaffQualification {
  id: string;
  staff_profile: string;
  degree: string;
  field: string;
  institution: string;
  year_completed: number | null;
  verification_note: string;
  sort_order: number;
  version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface StaffExperience {
  id: string;
  staff_profile: string;
  employer: string;
  role_title: string;
  starts_on: string | null;
  ends_on: string | null;
  sort_order: number;
  version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface PublicStaffQualification {
  degree: string;
  field: string;
  institution: string;
  year_completed: number | null;
  sort_order: number;
}

export interface PublicStaffExperience {
  employer: string;
  role_title: string;
  starts_on: string | null;
  ends_on: string | null;
  sort_order: number;
}

export type StaffQualificationInput = Partial<
  Pick<StaffQualification, "degree" | "field" | "institution" | "year_completed" | "verification_note" | "sort_order">
>;

export type StaffExperienceInput = Partial<
  Pick<StaffExperience, "employer" | "role_title" | "starts_on" | "ends_on" | "sort_order">
>;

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
    | "photo_asset"
    | "photo_alt_text"
    | "institutional_email"
    | "office_phone"
    | "office_location"
    | "professional_website"
    | "approved_external_links"
    | "social_links"
    | "contact_visibility"
    | "biography"
    | "teaching_interests"
    | "responsibilities"
    | "about_sections"
    | "orcid"
    | "google_scholar_url"
    | "research_url"
  >
>;

export function defaultStaffContactVisibility(): StaffContactVisibility {
  return {
    photo: true,
    institutional_email: false,
    office_phone: false,
    office_location: true,
    professional_website: true,
    approved_external_links: true,
    social_links: true,
  };
}

export function emptyStaffProfileInput(): SiteStaffProfileInput {
  return {
    institutional_identifier: "",
    full_name: "",
    display_name: "",
    slug: "",
    category: "OTHER",
    professional_title: "",
    photo_asset: null,
    photo_alt_text: "",
    institutional_email: "",
    office_phone: "",
    office_location: "",
    professional_website: "",
    approved_external_links: [],
    social_links: [],
    contact_visibility: defaultStaffContactVisibility(),
    biography: "",
    teaching_interests: "",
    responsibilities: "",
    about_sections: [],
    orcid: "",
    google_scholar_url: "",
    research_url: "",
  };
}
