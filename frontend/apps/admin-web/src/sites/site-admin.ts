/**
 * Site administration inside the shared admin console.
 *
 * One application serves every Site. A section is shown only when that
 * Site has the module enabled and the signed-in user holds one of the
 * section's permissions. Central module activation is a separate
 * platform permission and is not part of this menu.
 */

export const CENTRAL_MODULE_PERMISSION = "platform.sites.manage_registry";

export interface SiteSection {
  key: "header" | "footer" | "appearance" | "dashboard" | "sidebars" | "pages" | "builder" | "homepage" | "posts" | "documents" | "events" | "staff-directory" | "whoswho" | "pay" | "gebeya" | "course-catalog" | "job-notices" | "assistant" | "audit" | "menus" | "media" | "users";
  label: string;
  segment: "header" | "footer" | "appearance" | "" | "sidebars" | "pages" | "builder" | "homepage" | "posts" | "documents" | "events" | "staff-directory" | "whoswho" | "pay" | "gebeya" | "course-catalog" | "job-notices" | "assistant" | "audit" | "menus" | "media" | "users";
  module: "PAGES" | "POSTS" | "DOCUMENTS" | "EVENTS" | "STAFF_DIRECTORY" | "WHO_IS_WHO" | "PAYMENTS" | "GEBEYA" | "COURSE_CATALOG" | "JOB_NOTICE_BOARD" | "ASSISTANT" | "AUDIT" | "MENUS" | "MEDIA" | "VISUAL_BUILDER" | null;
  /** Any one enabled module satisfies the gate; used when two modules qualify. */
  modules?: readonly ("PAGES" | "POSTS" | "DOCUMENTS" | "EVENTS" | "STAFF_DIRECTORY" | "WHO_IS_WHO" | "PAYMENTS" | "GEBEYA" | "COURSE_CATALOG" | "JOB_NOTICE_BOARD" | "ASSISTANT" | "AUDIT" | "MENUS" | "MEDIA" | "VISUAL_BUILDER")[];
  permissions: readonly string[];
}

export const SITE_SECTIONS: readonly SiteSection[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    segment: "",
    module: null,
    permissions: [],
  },
  {
    key: "pages",
    label: "Pages",
    segment: "pages",
    module: "PAGES",
    permissions: [
      "content.pages.view",
      "content.pages.create",
      "content.pages.update",
      "content.pages.publish",
    ],
  },
  {
    key: "builder",
    label: "Visual Builder",
    segment: "builder",
    module: "VISUAL_BUILDER",
    permissions: ["content.pages.update"],
  },
  {
    key: "posts",
    label: "Posts",
    segment: "posts",
    module: "POSTS",
    permissions: [
      "content.posts.view",
      "content.posts.create",
      "content.posts.update",
      "content.posts.publish",
    ],
  },
  { key: "documents", label: "Documents", segment: "documents", module: "DOCUMENTS", permissions: ["content.documents.view", "content.documents.create", "content.documents.update", "content.documents.publish"] },
  { key: "media", label: "Media", segment: "media", module: "MEDIA", permissions: ["content.media.view"] },
  {
    key: "homepage",
    label: "Homepage Settings",
    segment: "homepage",
    module: "PAGES",
    permissions: ["sites.update"],
  },
  {key: "appearance", label: "Appearance", segment: "appearance", module: null, permissions: ["sites.update"]},
  {key:"header",label:"Header",segment:"header",module:null,modules:["MENUS","PAGES"],permissions:["sites.update"]},
  {key:"footer",label:"Footer",segment:"footer",module:null,permissions:["sites.update"]},
  { key: "sidebars", label: "Sidebars", segment: "sidebars", module: "PAGES", permissions: ["content.pages.update"] },
  {
    key: "menus",
    label: "Menus",
    segment: "menus",
    module: "MENUS",
    permissions: ["menu.read", "menu.write", "menu.publish"],
  },
  { key: "events", label: "Events", segment: "events", module: "EVENTS", permissions: ["sites.update", "events.manage_assigned"] },
  { key: "staff-directory", label: "Staff Directory", segment: "staff-directory", module: "STAFF_DIRECTORY", permissions: ["sites.update"] },
  { key: "whoswho", label: "Who's Who", segment: "whoswho", module: "WHO_IS_WHO", permissions: ["sites.update", "whoswho.review", "whoswho.approve", "whoswho.publish"] },
  { key: "pay", label: "UoGPay", segment: "pay", module: "PAYMENTS", permissions: ["sites.update", "payments.view", "payments.verify", "payments.manage"] },
  { key: "gebeya", label: "UoGGebeya", segment: "gebeya", module: "GEBEYA", permissions: ["sites.update", "gebeya.view", "gebeya.manage", "gebeya.fulfill", "gebeya.audit"] },
  { key: "course-catalog", label: "Course Catalog", segment: "course-catalog", module: "COURSE_CATALOG", permissions: ["sites.update"] },
  { key: "job-notices", label: "Job Notices", segment: "job-notices", module: "JOB_NOTICE_BOARD", permissions: ["sites.update"] },
  { key: "assistant", label: "Assistant", segment: "assistant", module: "ASSISTANT", permissions: ["sites.view", "sites.update"] },
  {
    key: "users",
    label: "Users",
    segment: "users",
    module: null,
    permissions: ["platform.users.view"],
  },
  { key: "audit", label: "Audit", segment: "audit", module: "AUDIT", permissions: ["audit.logs.view"] },
];

export type SiteSectionGroupKey = "overview" | "cms" | "appearance" | "modules" | "administration";

export interface SiteSectionGroup {
  key: SiteSectionGroupKey;
  label: string;
  sections: SiteSection[];
}

/** Standard Site menu groups. Empty groups are omitted after permission filtering. */
export const SITE_SECTION_GROUPS: readonly { key: SiteSectionGroupKey; label: string; keys: readonly SiteSection["key"][] }[] = [
  { key: "overview", label: "Overview", keys: ["dashboard"] },
  { key: "cms", label: "CMS", keys: ["pages", "builder", "posts", "documents", "media"] },
  { key: "appearance", label: "Appearance", keys: ["homepage", "appearance", "header", "footer", "sidebars", "menus"] },
  { key: "modules", label: "Modules", keys: ["events", "staff-directory", "whoswho", "pay", "gebeya", "course-catalog", "job-notices", "assistant"] },
  { key: "administration", label: "Administration", keys: ["users", "audit"] },
];

export type SectionDecision = "visible" | "module_disabled" | "permission_denied";

export interface SiteAccessInput {
  enabledModuleCodes: readonly string[];
  permissions: readonly string[];
}

export function findSiteSection(key: string): SiteSection | null {
  return SITE_SECTIONS.find((item) => item.key === key) ?? null;
}

export function sectionByKey(key: SiteSection["key"] | string): SiteSection {
  const section = findSiteSection(key);
  if (!section) throw new Error(`Unknown site section: ${key}`);
  return section;
}

/** Pages, Posts and Menus need both an enabled Site module and a permission. */
export function sectionDecision(section: SiteSection, access: SiteAccessInput): SectionDecision {
  if (section.key === "dashboard") return "visible";
  const requiredModules = section.modules ?? (section.module ? [section.module] : []);
  if (requiredModules.length > 0 && !requiredModules.some((code) => access.enabledModuleCodes.includes(code))) {
    return "module_disabled";
  }
  return section.permissions.some((code) => access.permissions.includes(code))
    ? "visible"
    : "permission_denied";
}

export function visibleSiteSections(access: SiteAccessInput): SiteSection[] {
  return SITE_SECTIONS.filter((section) => sectionDecision(section, access) === "visible");
}

/** Visible Site sections arranged into the standard menu groups. */
export function groupedVisibleSiteSections(access: SiteAccessInput): SiteSectionGroup[] {
  const visible = new Map(visibleSiteSections(access).map((section) => [section.key, section]));
  return SITE_SECTION_GROUPS.flatMap((group) => {
    const sections = group.keys.flatMap((key) => {
      const section = visible.get(key);
      return section ? [section] : [];
    });
    return sections.length ? [{ key: group.key, label: group.label, sections }] : [];
  });
}

export function siteAdminHref(siteId: number, segment: SiteSection["segment"] = ""): string {
  if (!Number.isInteger(siteId) || siteId < 1) {
    throw new Error("A site administration link needs one Site id.");
  }
  return segment ? `/sites/${siteId}/admin/${segment}` : `/sites/${siteId}/admin`;
}

export function isSiteSectionActive(section:SiteSection,siteId:number,path:string):boolean {
  const canvas=path.startsWith(`${siteAdminHref(siteId,"pages")}/`) && path.endsWith("/builder");
  if(canvas)return section.key==="builder";
  const href=siteAdminHref(siteId,section.segment);
  return path===href || Boolean(section.segment && path.startsWith(`${href}/`));
}

/**
 * In-section Events links. `adminOnly` items need Site Administrator access;
 * Event Managers only see the Events assigned to them.
 */
export const EVENT_NAV_ITEMS = [
  { key: "all", label: "All Events", suffix: "", adminOnly: false },
  { key: "new", label: "Add New Event", suffix: "/new", adminOnly: true },
  { key: "managers", label: "Event Managers", suffix: "/managers", adminOnly: true },
  { key: "settings", label: "Event Settings", suffix: "/settings", adminOnly: true },
] as const;

export function eventAdminHref(siteId: number, suffix: "" | "/new" | "/settings" | "/managers" = ""): string {
  return `${siteAdminHref(siteId, "events")}${suffix}`;
}

/** In-section Staff Directory links: All Staff, Add Staff Profile, Directory Settings. */
export const STAFF_NAV_ITEMS = [
  { key: "all", label: "All Staff", suffix: "" },
  { key: "new", label: "Add Staff Profile", suffix: "/new" },
  { key: "settings", label: "Directory Settings", suffix: "/settings" },
] as const;

export function whoswhoAdminHref(
  siteId: number,
  suffix: "" | "/new" | `/${string}` | `/${string}/edit` = "",
): string {
  return `${siteAdminHref(siteId, "whoswho")}${suffix}`;
}

export function staffAdminHref(siteId: number, suffix: "" | "/new" | "/settings" = ""): string {
  return `${siteAdminHref(siteId, "staff-directory")}${suffix}`;
}

/** In-section Course Catalog links: Programs, Courses, Catalog Settings. */
export const COURSE_CATALOG_NAV_ITEMS = [
  { key: "programs", label: "Programs", suffix: "" },
  { key: "courses", label: "Courses", suffix: "/courses" },
  { key: "settings", label: "Catalog Settings", suffix: "/settings" },
] as const;

export function courseCatalogAdminHref(
  siteId: number,
  suffix: "" | "/courses" | "/settings" = "",
): string {
  return `${siteAdminHref(siteId, "course-catalog")}${suffix}`;
}

/** In-section Job Notices links: Overview, All Vacancies, Add Vacancy, Categories, Settings. */
export const JOB_NOTICE_NAV_ITEMS = [
  { key: "overview", label: "Overview", suffix: "/overview" },
  { key: "all", label: "All Vacancies", suffix: "" },
  { key: "new", label: "Add Vacancy", suffix: "/new" },
  { key: "categories", label: "Categories", suffix: "/categories" },
  { key: "settings", label: "Settings", suffix: "/settings" },
] as const;

export function jobNoticesAdminHref(
  siteId: number,
  suffix:
    | ""
    | "/overview"
    | "/new"
    | "/categories"
    | "/settings"
    | `/${string}/edit`
    | `/${string}/preview` = "",
): string {
  return `${siteAdminHref(siteId, "job-notices")}${suffix}`;
}

/** Preserve only a section, never another Site's object ID, query or draft. */
export function siteSwitchHref(siteId: number, path = "", access?: SiteAccessInput): string {
  const source = /^\/sites\/[1-9]\d*\/admin(?:\/([^/?#]+))?/.exec(path);
  const section = SITE_SECTIONS.find(item => item.segment === (source?.[1] ?? ""));
  if (!section) return siteAdminHref(siteId);
  // A Page-specific visual canvas returns to the Builder directory, not Pages.
  const canvas = source?.[1] === "pages" && /\/pages\/[^/]+\/builder\/?$/.test(path);
  const destination = canvas ? sectionByKey("builder") : section;
  return access && sectionDecision(destination, access) !== "visible" ? siteAdminHref(siteId) : siteAdminHref(siteId, destination.segment);
}

export function accessibleSiteOptions<T extends { id: number }>(sites: readonly T[]): T[] {
  const seen = new Set<number>();
  const choices: T[] = [];
  for (const site of sites) {
    if (!Number.isInteger(site.id) || site.id < 1 || seen.has(site.id)) continue;
    seen.add(site.id);
    choices.push(site);
  }
  return choices;
}

export function enabledModuleCodes(
  rows: readonly { site: number; is_enabled: boolean; is_available?: boolean; module_code?: string }[],
  siteId: number,
): string[] {
  return rows
    .filter((row) => row.site === siteId && row.is_enabled && row.is_available !== false && typeof row.module_code === "string" && row.module_code.length > 0)
    .map((row) => row.module_code as string);
}

export function canActivateCentralModules(permissions: readonly string[]): boolean {
  return permissions.includes(CENTRAL_MODULE_PERMISSION);
}

export const PAY_NAV_ITEMS = [
  { key: "overview", label: "Overview", suffix: "", permission: null },
  { key: "transactions", label: "Transactions", suffix: "/transactions", permission: null },
  { key: "services", label: "Services", suffix: "/services", permission: null },
  { key: "categories", label: "Categories", suffix: "/categories", permission: null },
  { key: "methods", label: "Payment methods", suffix: "/methods", permission: null },
  { key: "reports", label: "Reports", suffix: "/reports", permission: null },
] as const;

export function payAdminHref(siteId: number, suffix = ""): string {
  return `${siteAdminHref(siteId, "pay")}${suffix}`;
}

export const GEBEYA_NAV_ITEMS = [
  { key: "overview", label: "Overview", suffix: "" },
  { key: "products", label: "Products", suffix: "/products" },
  { key: "categories", label: "Categories", suffix: "/categories" },
  { key: "orders", label: "Orders", suffix: "/orders" },
  { key: "reports", label: "Reports", suffix: "/reports" },
  { key: "settings", label: "Settings", suffix: "/settings" },
] as const;

export function gebeyaAdminHref(siteId: number, suffix = ""): string {
  return `${siteAdminHref(siteId, "gebeya")}${suffix}`;
}
