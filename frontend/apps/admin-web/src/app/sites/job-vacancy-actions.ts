"use server";

import { createApiClient } from "@uog/api-client";
import type {
  VacancyEmploymentCategory,
  VacancyEmploymentType,
  VacancyOrganizationOption,
  VacancyRecord,
  VacancyRevisionRecord,
  VacancyStatus,
  VacancyWriteInput,
} from "@uog/types";
import { getAccessToken } from "@/access-token";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";
import { serverApiFetch } from "@/performance/server-fetch";

export interface VacancyListPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: VacancyRecord[];
}

export interface VacancyListQuery {
  search?: string;
  status?: VacancyStatus | "";
  includeArchived?: boolean;
  organization?: number | "";
  employmentCategory?: VacancyEmploymentCategory | "";
  employmentType?: VacancyEmploymentType | "";
  ordering?: string;
  page?: number;
  pageSize?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertSiteId(site: number) {
  if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a valid Site.");
}

function assertVacancyId(vacancyId: string) {
  if (!UUID_RE.test(vacancyId)) throw new Error("Invalid vacancy identifier.");
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

export async function listSiteVacancyOrganizations(
  site: number,
): Promise<ActionResult<VacancyOrganizationOption[]>> {
  try {
    assertSiteId(site);
    const response = await (await api()).getDetailed<{ results: VacancyOrganizationOption[] }>(
      `/v1/sites/${site}/vacancies/organizations/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function listSiteVacancies(
  site: number,
  query: VacancyListQuery = {},
): Promise<ActionResult<VacancyListPage>> {
  try {
    assertSiteId(site);
    const params = new URLSearchParams();
    if (query.search?.trim()) params.set("search", query.search.trim());
    if (query.status) params.set("status", query.status);
    if (query.includeArchived) params.set("include_archived", "true");
    if (query.organization) params.set("organization", String(query.organization));
    if (query.employmentCategory) params.set("employment_category", query.employmentCategory);
    if (query.employmentType) params.set("employment_type", query.employmentType);
    if (query.ordering) params.set("ordering", query.ordering);
    if (query.page && query.page > 1) params.set("page", String(query.page));
    if (query.pageSize) params.set("page_size", String(query.pageSize));
    const suffix = params.toString() ? `?${params.toString()}` : "";
    const response = await (await api()).getDetailed<VacancyListPage>(
      `/v1/sites/${site}/vacancies/${suffix}`,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getSiteVacancy(
  site: number,
  vacancyId: string,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const response = await (await api()).getDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/`,
    );
    if (response.data.site !== site) throw new Error("Vacancy belongs to another Site.");
    return { ok: true, data: { data: response.data, etag: response.etag ?? response.data.etag ?? null } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function createSiteVacancy(
  site: number,
  input: VacancyWriteInput,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    const response = await (await api()).postDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/`,
      input,
    );
    if (response.data.site !== site) throw new Error("Vacancy belongs to another Site.");
    return { ok: true, data: { data: response.data, etag: response.etag ?? response.data.etag ?? null } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateSiteVacancy(
  site: number,
  vacancyId: string,
  etag: string,
  input: VacancyWriteInput,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const response = await (await api()).patchDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/`,
      input,
      { ifMatch: etag },
    );
    if (response.data.site !== site) throw new Error("Vacancy belongs to another Site.");
    return { ok: true, data: { data: response.data, etag: response.etag ?? response.data.etag ?? null } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function duplicateSiteVacancy(
  site: number,
  vacancyId: string,
  referenceNumber?: string,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const body = referenceNumber?.trim() ? { reference_number: referenceNumber.trim() } : {};
    const response = await (await api()).postDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/duplicate/`,
      body,
    );
    return { ok: true, data: { data: response.data, etag: response.etag ?? response.data.etag ?? null } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function transitionSiteVacancy(
  site: number,
  vacancyId: string,
  action: "publish" | "unpublish" | "archive" | "restore",
  etag: string,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const response = await (await api()).postDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/${action}/`,
      {},
      { headers: { "If-Match": etag } },
    );
    return { ok: true, data: { data: response.data, etag: response.etag ?? response.data.etag ?? null } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getSiteVacancyPreview(
  site: number,
  vacancyId: string,
): Promise<ActionResult<VacancyRecord>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const response = await (await api()).getDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/preview/`,
    );
    if (response.data.site !== site) throw new Error("Vacancy belongs to another Site.");
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getSiteVacancyHistory(
  site: number,
  vacancyId: string,
): Promise<ActionResult<VacancyRevisionRecord[]>> {
  try {
    assertSiteId(site);
    assertVacancyId(vacancyId);
    const response = await (await api()).getDetailed<{ results: VacancyRevisionRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/history/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}
