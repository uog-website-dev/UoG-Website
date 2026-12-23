import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache } from "react";
import * as http from "node:http";
import * as https from "node:https";
import { EMPTY_SITE, menuPayloadForSite, pageMetadata, postMetadata, safePagePath, siteFromContext } from "@uog/ui/public-site";
import type { PublicMenusPayload, PublicSiteContext } from "@uog/ui/public-site";

const API = process.env.API_BASE_URL ?? "http://backend:8000/api";

export type PublicApiResponse = {
  status: number;
  body: unknown;
  location: string | null;
};

async function requestPublicApi(path: string, host: string): Promise<PublicApiResponse | null> {
  try {
    const url = new URL(`${API}/v1/site-context/${path}`);
    const transport = url.protocol === "https:" ? https : http;
    return await new Promise((resolve, reject) => {
      const request = transport.request(url, {
        method: "GET",
        headers: { Accept: "application/json", Host: host },
      }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          let body: unknown = null;
          try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* invalid JSON stays unavailable */ }
          const rawLocation = response.headers.location;
          const location = typeof rawLocation === "string" ? rawLocation : Array.isArray(rawLocation) ? rawLocation[0] ?? null : null;
          resolve({ status: response.statusCode ?? 0, body, location });
        });
      });
      request.on("error", reject);
      request.end();
    });
  } catch { return null; }
}

/**
 * Host-scoped public document fetch shared by metadata and the page RSC.
 * One network call per request path; never reused across requests.
 */
export const publicDocumentForHost = cache(async (host: string | null, path: string): Promise<PublicApiResponse | null> => {
  if (!host || /[\s,/@\\]/.test(host) || !path) return null;
  return requestPublicApi(path, host);
});

/** Resolve public Site branding from the request Host without accepting Site ids. */
export const publicSiteForHost = cache(async (host: string | null): Promise<PublicSiteContext> => {
  if (!host || /[\s,/@\\]/.test(host)) return EMPTY_SITE;
  const response = await requestPublicApi("", host);
  return siteFromContext(response?.status ?? 0, response?.body ?? null);
});

/**
 * Server-rendered menus for the Host-resolved Site.
 *
 * Request-scoped React cache keyed by both Host and Site id: one fetch per
 * request, never a cross-request copy that could outlive a menu publication.
 * The backend keeps the delivery cache and bumps it when a menu or location is
 * published. A 404 (MENUS disabled or unknown Host) and any payload for a
 * different Site fail closed to no navigation.
 */
export const publicMenusForHost = cache(async (host: string | null, siteId: number | null): Promise<PublicMenusPayload | null> => {
  if (!host || !siteId || /[\s,/@\\]/.test(host)) return null;
  const response = await requestPublicApi("menus/", host);
  if (!response || response.status !== 200) return null;
  return menuPayloadForSite(response.body, siteId);
});

async function resolvedSite(): Promise<{ site: PublicSiteContext; origin: string } | null> {
  const incoming = await headers();
  const requestHost = incoming.get("host");
  try {
    const site = await publicSiteForHost(requestHost);
    if (!site.id || !site.canonicalDomain) return null;
    const forwarded = incoming.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const localHost = site.canonicalDomain === "localhost" || site.canonicalDomain.endsWith(".uog.local");
    const scheme = forwarded === "http" || forwarded === "https" ? forwarded : localHost ? "http" : "https";
    return { site, origin: `${scheme}://${site.canonicalDomain}` };
  } catch { return null; }
}

async function publicDocument(path: string): Promise<PublicApiResponse | null> {
  try {
    const host = (await headers()).get("host");
    return await publicDocumentForHost(host, path);
  } catch { return null; }
}

/** Published page payload for the request Host — seeds the first paint. */
export async function publicPagePayload(path: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.pages) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `pages${path}/`);
}

/** Published homepage payload for the request Host — seeds the first paint. */
export async function publicHomepagePayload(): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.pages) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, "homepage/");
}

/** Published post payload for the request Host — seeds the first paint. */
export async function publicPostPayload(slug: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.posts || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `posts/${encodeURIComponent(slug)}/`);
}

export async function pageRouteMetadata(path: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.pages) return {};
  const response = await publicDocument(`pages${path}/`);
  if (!response || response.status !== 200) return {};
  const page = pageForMetadata(response.body);
  const route = page ? safePagePath(page.path.split("/").filter(Boolean)) : null;
  if (!page || page.site !== resolved.site.id || !route) return {};
  const canonical = new URL(route, resolved.origin).toString();
  const values = pageMetadata(resolved.site, page);
  return { title: values.title, description: values.description, alternates: { canonical }, openGraph: { type: "website", url: canonical, title: values.title, description: values.description } };
}

export async function postRouteMetadata(slug: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.posts || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return {};
  const response = await publicDocument(`posts/${encodeURIComponent(slug)}/`);
  if (!response || response.status !== 200) return {};
  const post = postForMetadata(response.body);
  if (!post || post.site !== resolved.site.id) return {};
  const canonical = new URL(`/posts/${post.slug}`, resolved.origin).toString();
  const values = postMetadata(resolved.site, post);
  return { title: values.title, description: values.description, alternates: { canonical }, openGraph: { type: "article", url: canonical, title: values.title, description: values.description } };
}

/** Published Event payload for the request Host — seeds detail first paint. */
export async function publicEventPayload(slug: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.events || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `events/${encodeURIComponent(slug)}/`);
}

/** Published Staff profile payload for the request Host — seeds detail first paint. */
export async function publicStaffPayload(slug: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (
    !resolved
    || !resolved.site.modules.staffDirectory
    || !/^[a-z0-9-]+$/.test(slug)
    || slug.length > 255
  ) {
    return null;
  }
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `staff/${encodeURIComponent(slug)}/`);
}

/** Host-scoped Program directory payload for the initial render. */
export async function publicCourseCatalogPayload(query = ""): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog) return null;
  const host = (await headers()).get("host");
  const suffix = query ? `?${query}` : "";
  return publicDocumentForHost(host, `course-catalog/${suffix}`);
}

/** Host-scoped Program detail payload; the UUID remains stable across Sites. */
export async function publicCourseCatalogProgramPayload(stableId: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog || !/^[0-9a-f-]{36}$/i.test(stableId)) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(
    host,
    `course-catalog/programs/${encodeURIComponent(stableId)}/`,
  );
}

export async function courseCatalogDirectoryMetadata(): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog) return {};
  const path = resolved.site.courseCatalog?.publicListPath ?? "/academics";
  if (!path.startsWith("/") || path.startsWith("//")) return {};
  const canonical = new URL(path, resolved.origin).toString();
  const title = `Academic Programs | ${resolved.site.displayName}`;
  const description = `Explore published academic programs at ${resolved.site.displayName}. Search and filter by College, Department, degree level, and study mode.`;
  return {
    title,
    description,
    alternates: {canonical},
    openGraph: {type: "website", url: canonical, title, description},
  };
}

export async function courseCatalogCoursesMetadata(): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog) return {};
  const base = resolved.site.courseCatalog?.publicListPath ?? "/academics";
  if (!base.startsWith("/") || base.startsWith("//")) return {};
  const path = `${base.replace(/\/+$/, "")}/courses`;
  const canonical = new URL(path, resolved.origin).toString();
  const title = `Courses | ${resolved.site.displayName}`;
  const description = `Explore published Courses owned by or used in eligible Programs at ${resolved.site.displayName}.`;
  return {
    title,
    description,
    alternates: {canonical},
    openGraph: {type: "website", url: canonical, title, description},
  };
}

export async function publicCourseCatalogCoursePayload(slug: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog || !/^[a-z0-9-]{1,255}$/i.test(slug)) return null;
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `course-catalog/courses/${encodeURIComponent(slug)}/`);
}

export async function courseCatalogCourseMetadata(slug: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.courseCatalog || !/^[a-z0-9-]{1,255}$/i.test(slug)) return {};
  const response = await publicCourseCatalogCoursePayload(slug);
  if (!response || response.status !== 200) return {};
  const course = record(response.body);
  if (!course || course.slug !== slug || typeof course.title !== "string") return {};
  const path = typeof course.canonical_url === "string" && course.canonical_url.startsWith("/") && !course.canonical_url.startsWith("//")
    ? course.canonical_url
    : `/academics/courses/${encodeURIComponent(slug)}`;
  const canonical = new URL(path, resolved.origin).toString();
  const title = `${plainText(course.title, 255)} | ${resolved.site.displayName}`;
  const description = plainText(course.description, 300)
    || `Published Course ${plainText(course.code, 64)} at ${resolved.site.displayName}.`;
  return {
    title, description, alternates: {canonical},
    openGraph: {type: "article", url: canonical, title, description},
  };
}

export async function courseCatalogProgramMetadata(stableId: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (
    !resolved
    || !resolved.site.modules.courseCatalog
    || !/^[0-9a-f-]{36}$/i.test(stableId)
  ) return {};
  const response = await publicCourseCatalogProgramPayload(stableId);
  if (!response || response.status !== 200) return {};
  const program = record(response.body);
  if (!program || program.stable_id !== stableId || typeof program.title !== "string") return {};
  const detailBase = resolved.site.courseCatalog?.publicDetailPath ?? "/academics";
  if (!detailBase.startsWith("/") || detailBase.startsWith("//")) return {};
  const path = `${detailBase.replace(/\/+$/, "")}/programs/${encodeURIComponent(stableId)}`;
  const canonical = new URL(path, resolved.origin).toString();
  const title = `${plainText(program.title, 255)} | ${resolved.site.displayName}`;
  const description = plainText(program.summary || program.overview, 300)
    || `Published academic program from ${resolved.site.displayName}.`;
  return {
    title,
    description,
    alternates: {canonical},
    openGraph: {type: "website", url: canonical, title, description},
  };
}

export async function staffRouteMetadata(slug: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (
    !resolved
    || !resolved.site.modules.staffDirectory
    || !/^[a-z0-9-]+$/.test(slug)
    || slug.length > 255
  ) {
    return {};
  }
  const response = await publicDocument(`staff/${encodeURIComponent(slug)}/`);
  if (!response || response.status !== 200) return {};
  const profile = staffForMetadata(response.body);
  if (!profile) return {};
  const canonical = new URL(`/staff/${profile.slug}`, resolved.origin).toString();
  const title = profile.name ? `${profile.name} | ${resolved.site.name}` : resolved.site.name;
  const role = [profile.title, profile.organization].filter(Boolean).join(", ");
  const description = role
    ? `${profile.name}, ${role}. Contact details, biography, research and publications.`
    : `Staff profile of ${profile.name} at ${resolved.site.name}.`;
  const images = profile.photo ? [{ url: new URL(profile.photo, resolved.origin).toString(), alt: profile.name }] : undefined;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: "profile", url: canonical, title, description, ...(images ? { images } : {}) },
  };
}

/**
 * schema.org Person data for a published staff profile. Only fields the
 * public API already returned are used, so hidden contact details stay hidden.
 */
export async function staffStructuredData(profile: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const resolved = await resolvedSite();
  const meta = staffForMetadata(profile);
  if (!resolved || !meta) return null;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? plainText(value, 500) : undefined);
  const httpsUrl = (value: unknown) => (typeof value === "string" && /^https:\/\//.test(value) ? value : undefined);
  const affiliations = (Array.isArray(profile.affiliations) ? profile.affiliations : [])
    .map(record)
    .map((item) => text(item?.organization_name))
    .filter((name): name is string => Boolean(name));
  const links = Array.isArray(profile.approved_external_links) ? profile.approved_external_links.map(record).map((item) => httpsUrl(item?.url)) : [];
  const social = Array.isArray(profile.social_links) ? profile.social_links.map(record).map((item) => httpsUrl(item?.url)) : [];
  const sameAs = [httpsUrl(profile.orcid_url), httpsUrl(profile.google_scholar_url), httpsUrl(profile.research_url), httpsUrl(profile.professional_website), ...links, ...social]
    .filter((url): url is string => Boolean(url));
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: meta.name,
    url: new URL(`/staff/${meta.slug}`, resolved.origin).toString(),
    jobTitle: meta.title || undefined,
    image: meta.photo ? new URL(meta.photo, resolved.origin).toString() : undefined,
    email: text(profile.institutional_email),
    telephone: text(profile.office_phone),
    worksFor: affiliations.length ? affiliations.map((name) => ({ "@type": "Organization", name })) : { "@type": "Organization", name: resolved.site.name },
    knowsAbout: Array.isArray(profile.research_keywords) ? profile.research_keywords.map(text).filter(Boolean) : undefined,
    sameAs: sameAs.length ? [...new Set(sameAs)] : undefined,
  };
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

export async function eventRouteMetadata(slug: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (!resolved || !resolved.site.modules.events || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return {};
  const response = await publicDocument(`events/${encodeURIComponent(slug)}/`);
  if (!response || response.status !== 200) return {};
  const event = eventForMetadata(response.body);
  // Host-resolved API already scopes visibility; aggregated Main listings may
  // return another Site's published Event without leaking drafts.
  if (!event) return {};
  const canonical = new URL(`/events/${event.slug}`, resolved.origin).toString();
  const title = event.title ? `${event.title} | ${resolved.site.name}` : resolved.site.name;
  const description = event.summary || event.description || `Event details from ${resolved.site.name}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, description },
  };
}

const VACANCY_IDENTIFIER_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

/** Published Job Vacancy payload for the request Host — seeds detail first paint. */
export async function publicJobVacancyPayload(identifier: string): Promise<PublicApiResponse | null> {
  const resolved = await resolvedSite();
  if (
    !resolved
    || !resolved.site.modules.jobNoticeBoard
    || !VACANCY_IDENTIFIER_RE.test(identifier)
    || identifier.length > 255
  ) {
    return null;
  }
  const host = (await headers()).get("host");
  return publicDocumentForHost(host, `jobs/${encodeURIComponent(identifier)}/`);
}

export async function jobVacancyRouteMetadata(identifier: string): Promise<Metadata> {
  const resolved = await resolvedSite();
  if (
    !resolved
    || !resolved.site.modules.jobNoticeBoard
    || !VACANCY_IDENTIFIER_RE.test(identifier)
    || identifier.length > 255
  ) {
    return {};
  }
  const response = await publicDocument(`jobs/${encodeURIComponent(identifier)}/`);
  if (!response || response.status !== 200) return {};
  const vacancy = vacancyForMetadata(response.body);
  if (!vacancy) return {};
  const listPath = resolved.site.jobNoticeBoard?.publicListPath ?? "/jobs";
  const canonicalPath = vacancy.canonicalPath || `${listPath}/${vacancy.slug}`;
  const canonical = new URL(canonicalPath, resolved.origin).toString();
  const title =
    vacancy.seoTitle ||
    (vacancy.referenceNumber
      ? `${vacancy.title} (${vacancy.referenceNumber}) | ${resolved.site.displayName}`
      : `${vacancy.title} | ${resolved.site.displayName}`);
  const description =
    vacancy.seoDescription ||
    vacancy.summary ||
    vacancy.description ||
    `Official vacancy announcement from ${resolved.site.displayName}`;
  const isArchived = vacancy.status === "ARCHIVED" || vacancy.robots.includes("noindex");
  return {
    title,
    description,
    alternates: { canonical },
    robots: isArchived ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { type: "article", url: canonical, title, description },
  };
}

function plainText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function seoValues(value: unknown) {
  const seo = record(value) ?? {};
  return { title: plainText(seo.meta_title, 120), description: plainText(seo.meta_description, 300) };
}

function pageForMetadata(value: unknown): { title: string; path: string; site: number | null; seo: { title: string; description: string } } | null {
  const row = record(value);
  if (!row || (row.status != null && row.status !== "PUBLISHED") || typeof row.title !== "string" || typeof row.path !== "string") return null;
  return { title: plainText(row.title, 255), path: row.path, site: typeof row.site === "number" ? row.site : null, seo: seoValues(row.seo) };
}

function postForMetadata(value: unknown): { title: string; slug: string; excerpt: string; site: number | null; seo: { title: string; description: string } } | null {
  const row = record(value);
  if (!row || (row.status != null && row.status !== "PUBLISHED") || typeof row.title !== "string" || typeof row.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)) return null;
  return { title: plainText(row.title, 255), slug: row.slug, excerpt: typeof row.excerpt === "string" ? plainText(row.excerpt, 300) : "", site: typeof row.site === "number" ? row.site : null, seo: seoValues(row.seo) };
}

function eventForMetadata(value: unknown): {
  title: string;
  slug: string;
  summary: string;
  description: string;
  site: number | null;
} | null {
  const row = record(value);
  if (!row || typeof row.title !== "string" || typeof row.slug !== "string") return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)) return null;
  if (row.status != null && row.status !== "PUBLISHED" && row.status !== "CANCELLED") return null;
  if ("organizer_email" in row || "organizer_phone" in row) return null;
  return {
    title: plainText(row.title, 255),
    slug: row.slug,
    summary: typeof row.summary === "string" ? plainText(row.summary, 300) : "",
    description: typeof row.description === "string" ? plainText(row.description, 300) : "",
    site: typeof row.site === "number" ? row.site : null,
  };
}

function staffForMetadata(value: unknown): { name: string; slug: string; title: string; organization: string; photo: string } | null {
  const row = record(value);
  if (!row || typeof row.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)) return null;
  if ("contact_visibility" in row || "institutional_identifier" in row) return null;
  const name =
    typeof row.display_name === "string" && row.display_name
      ? plainText(row.display_name, 255)
      : typeof row.full_name === "string"
        ? plainText(row.full_name, 255)
        : "";
  if (!name) return null;
  const affiliations = Array.isArray(row.affiliations) ? row.affiliations.map(record).filter(Boolean) : [];
  const primary = affiliations.find((item) => item?.is_primary === true) ?? affiliations[0] ?? null;
  const organization = primary && typeof primary.organization_name === "string" ? plainText(primary.organization_name, 255) : "";
  // Only same-origin media paths are trusted for share images.
  const photo = typeof row.photo_url === "string" && row.photo_url.startsWith("/api/") ? row.photo_url : "";
  return {
    name,
    slug: row.slug,
    title: typeof row.professional_title === "string" ? plainText(row.professional_title, 255) : "",
    organization,
    photo,
  };
}

function vacancyForMetadata(value: unknown): {
  title: string;
  slug: string;
  referenceNumber: string;
  summary: string;
  description: string;
  status: string;
  canonicalPath: string;
  seoTitle: string;
  seoDescription: string;
  robots: string;
} | null {
  const row = record(value);
  if (!row || typeof row.title !== "string" || typeof row.slug !== "string") return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)) return null;
  // Never emit metadata for drafts or records leaking admin-only keys.
  if (row.status === "DRAFT" || "created_by" in row || "scheduled_publish_at" in row) return null;
  const seo = record(row.seo);
  return {
    title: plainText(row.title, 255),
    slug: row.slug,
    referenceNumber: typeof row.reference_number === "string" ? plainText(row.reference_number, 80) : "",
    summary: typeof row.summary === "string" ? plainText(row.summary, 300) : "",
    description: typeof row.description === "string" ? plainText(row.description, 300) : "",
    status: typeof row.status === "string" ? row.status : "PUBLISHED",
    canonicalPath:
      typeof row.canonical_path === "string" && row.canonical_path.startsWith("/")
        ? row.canonical_path
        : "",
    seoTitle: seo && typeof seo.meta_title === "string" ? plainText(seo.meta_title, 120) : "",
    seoDescription:
      seo && typeof seo.meta_description === "string" ? plainText(seo.meta_description, 300) : "",
    robots: seo && typeof seo.robots === "string" ? seo.robots : "index, follow",
  };
}
