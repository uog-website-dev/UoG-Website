export const STAFF_PROFILE_STEPS = [
  { key: "basic", label: "Basic details" },
  { key: "contact", label: "Photo and contact" },
  { key: "affiliation", label: "Affiliation" },
  { key: "leadership", label: "Leadership" },
  { key: "about", label: "About" },
  { key: "career", label: "Education" },
  { key: "research", label: "Research" },
] as const;

export const STAFF_PROFILE_ADD_STEPS = [
  ...STAFF_PROFILE_STEPS,
  { key: "review", label: "Review" },
] as const;

export type StaffProfileStepKey = (typeof STAFF_PROFILE_STEPS)[number]["key"];
export type StaffProfileAddStepKey = (typeof STAFF_PROFILE_ADD_STEPS)[number]["key"];

/** Which step holds each profile API field, so a server error opens the right step. */
export const STAFF_PROFILE_FIELD_STEP: Record<string, StaffProfileStepKey> = {
  full_name: "basic",
  display_name: "basic",
  slug: "basic",
  institutional_identifier: "basic",
  category: "basic",
  professional_title: "basic",
  photo_asset: "contact",
  photo_alt_text: "contact",
  institutional_email: "contact",
  office_phone: "contact",
  office_location: "contact",
  professional_website: "contact",
  approved_external_links: "contact",
  social_links: "contact",
  contact_visibility: "contact",
  organization: "affiliation",
  biography: "about",
  teaching_interests: "about",
  responsibilities: "about",
  about_sections: "about",
  orcid: "research",
  google_scholar_url: "research",
  research_url: "research",
};

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const HTTPS = /^https:\/\/[^\s]+\.[^\s]+/i;

export function slugFromName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function staffProfileFieldProblems(
  values: {
    full_name?: string;
    professional_title?: string;
    slug?: string;
    institutional_email?: string;
    professional_website?: string;
    google_scholar_url?: string;
    research_url?: string;
    social_links?: { url: string }[];
    about_sections?: { title: string; body: string }[];
  },
  socialInvalid: boolean,
): Partial<Record<StaffProfileStepKey, Record<string, string>>> {
  const basic: Record<string, string> = {};
  if (!values.full_name?.trim()) basic.full_name = "Enter the person's full name.";
  if (!values.professional_title?.trim()) basic.professional_title = "Enter a job title.";
  if (values.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.slug)) {
    basic.slug = "Use lowercase letters, numbers and single hyphens only.";
  }

  const contact: Record<string, string> = {};
  if (values.institutional_email && !EMAIL.test(values.institutional_email.trim())) {
    contact.institutional_email = "Enter a valid email address, e.g. name@uog.edu.et.";
  }
  if (values.professional_website && !HTTPS.test(values.professional_website.trim())) {
    contact.professional_website = "Enter a full web address starting with https://.";
  }
  if (socialInvalid) contact.social_links = "Fix the highlighted social media links.";

  const about: Record<string, string> = {};
  if ((values.about_sections ?? []).some((row) => row.body.replace(/<[^>]*>/g, "").trim() && !row.title.trim())) {
    about.about_sections = "Give each About section a title.";
  }

  const research: Record<string, string> = {};
  if (values.google_scholar_url && !HTTPS.test(values.google_scholar_url.trim())) {
    research.google_scholar_url = "Enter a full web address starting with https://.";
  }
  if (values.research_url && !HTTPS.test(values.research_url.trim())) {
    research.research_url = "Enter a full web address starting with https://.";
  }

  return {
    ...(Object.keys(basic).length ? { basic } : {}),
    ...(Object.keys(contact).length ? { contact } : {}),
    ...(Object.keys(about).length ? { about } : {}),
    ...(Object.keys(research).length ? { research } : {}),
  };
}
