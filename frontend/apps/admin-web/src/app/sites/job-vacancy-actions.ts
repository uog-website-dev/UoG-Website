"use server";

import { createApiClient } from "@uog/api-client";
import type {
  AvailableVacancyDocumentRecord,
  VacancyApplicationMode,
  VacancyCategoryRecord,
  VacancyDocumentAttachmentRecord,
  VacancyDocumentType,
  VacancyDocumentVersionPolicy,
  VacancyEmploymentCategory,
  VacancyEmploymentType,
  VacancyNoticeCategory,
  VacancyNoticeDocumentRecord,
  VacancyNoticeRecord,
  VacancyNoticeRevisionRecord,
  VacancyOrganizationOption,
  VacancyOverviewPayload,
  VacancyRecord,
  VacancyRevisionRecord,
  VacancyStatus,
  VacancyWorkplaceMode,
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
  category?: string;
  employmentCategory?: VacancyEmploymentCategory | "";
  employmentType?: VacancyEmploymentType | "";
  workplaceMode?: VacancyWorkplaceMode | "";
  applicationMode?: VacancyApplicationMode | "";
  ordering?: string;
  page?: number;
  pageSize?: number;
}

export interface VacancyOverviewQuery {
  search?: string;
  status?: VacancyStatus | "";
  applicationStatus?: string;
  includeArchived?: boolean;
  organization?: number | "";
  category?: string;
  employmentCategory?: VacancyEmploymentCategory | "";
  employmentType?: VacancyEmploymentType | "";
  workplaceMode?: VacancyWorkplaceMode | "";
  applicationMode?: VacancyApplicationMode | "";
  dateFrom?: string;
  dateTo?: string;
  dateField?: "updated_at" | "published_at" | "closes_at" | "created_at";
  closingWithinDays?: number;
  closingSoon?: boolean;
  featured?: boolean;
  ordering?: string;
  page?: number;
  pageSize?: number;
}

function appendVacancyOverviewParams(params: URLSearchParams, query: VacancyOverviewQuery) {
  if (query.search?.trim()) params.set("search", query.search.trim());
  if (query.status) params.set("status", query.status);
  if (query.applicationStatus) params.set("application_status", query.applicationStatus);
  if (query.includeArchived) params.set("include_archived", "true");
  if (query.organization) params.set("organization", String(query.organization));
  if (query.category) params.set("category", query.category);
  if (query.employmentCategory) params.set("employment_category", query.employmentCategory);
  if (query.employmentType) params.set("employment_type", query.employmentType);
  if (query.workplaceMode) params.set("workplace_mode", query.workplaceMode);
  if (query.applicationMode) params.set("application_mode", query.applicationMode);
  if (query.dateFrom) params.set("date_from", query.dateFrom);
  if (query.dateTo) params.set("date_to", query.dateTo);
  if (query.dateField) params.set("date_field", query.dateField);
  if (query.closingWithinDays) params.set("closing_within_days", String(query.closingWithinDays));
  if (query.closingSoon) params.set("closing_soon", "true");
  if (query.featured === true) params.set("featured", "true");
  if (query.featured === false) params.set("featured", "false");
  if (query.ordering) params.set("ordering", query.ordering);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  if (query.pageSize) params.set("page_size", String(query.pageSize));
}

export interface VacancyCategoryInput {
  name?: string;
  slug?: string;
  description?: string;
  position?: number;
  is_active?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertSiteId(site: number) {
  if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a valid Site.");
}

function assertUuid(value: string, label: string) {
  if (!UUID_RE.test(value)) throw new Error(`Invalid ${label} identifier.`);
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

export async function listSiteVacancyCategories(
  site: number,
  options: { includeInactive?: boolean } = {},
): Promise<ActionResult<VacancyCategoryRecord[]>> {
  try {
    assertSiteId(site);
    const inc = options.includeInactive === false ? "false" : "true";
    const response = await (await api()).getDetailed<{ results: VacancyCategoryRecord[] }>(
      `/v1/sites/${site}/vacancy-categories/?include_inactive=${inc}`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function createSiteVacancyCategory(
  site: number,
  input: VacancyCategoryInput,
): Promise<ActionResult<VacancyCategoryRecord>> {
  try {
    assertSiteId(site);
    const response = await (await api()).postDetailed<VacancyCategoryRecord>(
      `/v1/sites/${site}/vacancy-categories/`,
      input,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateSiteVacancyCategory(
  site: number,
  categoryId: string,
  input: VacancyCategoryInput,
): Promise<ActionResult<VacancyCategoryRecord>> {
  try {
    assertSiteId(site);
    assertUuid(categoryId, "category");
    const response = await (await api()).patch<VacancyCategoryRecord>(
      `/v1/sites/${site}/vacancy-categories/${categoryId}/`,
      input,
    );
    return { ok: true, data: response };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function deleteSiteVacancyCategory(
  site: number,
  categoryId: string,
  reassignTo?: string,
): Promise<ActionResult<{ deleted: boolean; reassigned_count?: number }>> {
  try {
    assertSiteId(site);
    assertUuid(categoryId, "category");
    const suffix = reassignTo
      ? `?reassign_to=${encodeURIComponent(reassignTo)}`
      : "";
    if (reassignTo) assertUuid(reassignTo, "reassignment category");
    const data = await (await api()).delete<{ deleted?: boolean; reassigned_count?: number } | undefined>(
      `/v1/sites/${site}/vacancy-categories/${categoryId}/${suffix}`,
    );
    return {
      ok: true,
      data: {
        deleted: true,
        reassigned_count: data?.reassigned_count ?? 0,
      },
    };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function seedDefaultSiteVacancyCategories(
  site: number,
): Promise<ActionResult<VacancyCategoryRecord[]>> {
  try {
    assertSiteId(site);
    const response = await (await api()).postDetailed<{ results: VacancyCategoryRecord[] }>(
      `/v1/sites/${site}/vacancy-categories/seed-defaults/`,
      {},
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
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
    if (query.category) params.set("category", query.category);
    if (query.employmentCategory) params.set("employment_category", query.employmentCategory);
    if (query.employmentType) params.set("employment_type", query.employmentType);
    if (query.workplaceMode) params.set("workplace_mode", query.workplaceMode);
    if (query.applicationMode) params.set("application_mode", query.applicationMode);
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

export async function fetchSiteVacancyOverview(
  site: number,
  query: VacancyOverviewQuery = {},
): Promise<ActionResult<VacancyOverviewPayload>> {
  try {
    assertSiteId(site);
    const params = new URLSearchParams();
    appendVacancyOverviewParams(params, query);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    const response = await (await api()).getDetailed<VacancyOverviewPayload>(
      `/v1/sites/${site}/vacancies/overview/${suffix}`,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function exportSiteVacancyOverviewCsv(
  site: number,
  query: VacancyOverviewQuery = {},
): Promise<ActionResult<{ filename: string; content: string }>> {
  try {
    assertSiteId(site);
    const token = (await getAccessToken()) ?? undefined;
    const baseUrl = process.env.API_BASE_URL ?? "http://backend:8000/api";
    const params = new URLSearchParams();
    appendVacancyOverviewParams(params, query);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    const response = await serverApiFetch(
      `${baseUrl}/v1/sites/${site}/vacancies/export/${suffix}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
    );
    if (!response.ok) {
      return {
        ok: false,
        error: serializeApiError(new Error(`Vacancy export failed (${response.status})`)),
      };
    }
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const content = await response.text();
    return {
      ok: true,
      data: { filename: match?.[1] || `site-${site}-vacancies.csv`, content },
    };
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
    assertUuid(vacancyId, "vacancy");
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
    assertUuid(vacancyId, "vacancy");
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
    assertUuid(vacancyId, "vacancy");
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
  action: "publish" | "unpublish" | "close" | "cancel" | "reopen" | "archive" | "restore",
  etag: string,
  reason?: string,
): Promise<ActionResult<{ data: VacancyRecord; etag: string | null }>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    const body = reason?.trim() ? { reason: reason.trim() } : {};
    const response = await (await api()).postDetailed<VacancyRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/${action}/`,
      body,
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
    assertUuid(vacancyId, "vacancy");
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
    assertUuid(vacancyId, "vacancy");
    const response = await (await api()).getDetailed<{ results: VacancyRevisionRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/history/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function listAvailableVacancyDocuments(
  site: number,
  search?: string,
): Promise<ActionResult<AvailableVacancyDocumentRecord[]>> {
  try {
    assertSiteId(site);
    const suffix = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    const response = await (await api()).getDetailed<{ results: AvailableVacancyDocumentRecord[] }>(
      `/v1/sites/${site}/vacancies/available-documents/${suffix}`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function listVacancyDocuments(
  site: number,
  vacancyId: string,
): Promise<ActionResult<VacancyDocumentAttachmentRecord[]>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    const response = await (await api()).getDetailed<{ results: VacancyDocumentAttachmentRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/documents/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function attachVacancyDocument(
  site: number,
  vacancyId: string,
  input: {
    document_id: string;
    title?: string;
    document_type?: VacancyDocumentType;
    version_policy?: VacancyDocumentVersionPolicy;
  },
): Promise<ActionResult<VacancyDocumentAttachmentRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(input.document_id, "document");
    const response = await (await api()).postDetailed<VacancyDocumentAttachmentRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/documents/`,
      input,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateVacancyDocument(
  site: number,
  vacancyId: string,
  attachmentId: string,
  input: {
    title?: string;
    document_type?: VacancyDocumentType;
    version_policy?: VacancyDocumentVersionPolicy;
    sync_to_latest?: boolean;
  },
): Promise<ActionResult<VacancyDocumentAttachmentRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(attachmentId, "attachment");
    const response = await (await api()).patch<VacancyDocumentAttachmentRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/documents/${attachmentId}/`,
      input,
    );
    return { ok: true, data: response };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function reorderVacancyDocuments(
  site: number,
  vacancyId: string,
  attachmentIds: string[],
): Promise<ActionResult<VacancyDocumentAttachmentRecord[]>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    for (const id of attachmentIds) assertUuid(id, "attachment");
    const response = await (await api()).postDetailed<{ results: VacancyDocumentAttachmentRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/documents/reorder/`,
      { attachment_ids: attachmentIds },
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function detachVacancyDocument(
  site: number,
  vacancyId: string,
  attachmentId: string,
): Promise<ActionResult<{ detached: boolean }>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(attachmentId, "attachment");
    await (await api()).delete(
      `/v1/sites/${site}/vacancies/${vacancyId}/documents/${attachmentId}/`,
    );
    return { ok: true, data: { detached: true } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function listVacancyNotices(
  site: number,
  vacancyId: string,
): Promise<ActionResult<VacancyNoticeRecord[]>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    const response = await (await api()).getDetailed<{ results: VacancyNoticeRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function createVacancyNotice(
  site: number,
  vacancyId: string,
  input: {
    title: string;
    category: VacancyNoticeCategory;
    body?: string;
    display_order?: number;
    hr_approval_confirmed?: boolean;
    document_ids?: string[];
  },
): Promise<ActionResult<VacancyNoticeRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    for (const id of input.document_ids ?? []) assertUuid(id, "document");
    const response = await (await api()).postDetailed<VacancyNoticeRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/`,
      input,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateVacancyNotice(
  site: number,
  vacancyId: string,
  noticeId: string,
  input: {
    title?: string;
    category?: VacancyNoticeCategory;
    body?: string;
    display_order?: number;
    hr_approval_confirmed?: boolean;
  },
): Promise<ActionResult<VacancyNoticeRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    const response = await (await api()).patch<VacancyNoticeRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/`,
      input,
    );
    return { ok: true, data: response };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function publishVacancyNotice(
  site: number,
  vacancyId: string,
  noticeId: string,
  hrApprovalConfirmed: boolean,
): Promise<ActionResult<VacancyNoticeRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    const response = await (await api()).postDetailed<VacancyNoticeRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/publish/`,
      { hr_approval_confirmed: hrApprovalConfirmed },
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function withdrawVacancyNotice(
  site: number,
  vacancyId: string,
  noticeId: string,
  reason?: string,
): Promise<ActionResult<VacancyNoticeRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    const response = await (await api()).postDetailed<VacancyNoticeRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/withdraw/`,
      reason?.trim() ? { reason: reason.trim() } : {},
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function reorderVacancyNotices(
  site: number,
  vacancyId: string,
  noticeIds: string[],
): Promise<ActionResult<VacancyNoticeRecord[]>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    for (const id of noticeIds) assertUuid(id, "notice");
    const response = await (await api()).postDetailed<{ results: VacancyNoticeRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/reorder/`,
      { notice_ids: noticeIds },
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getVacancyNoticeHistory(
  site: number,
  vacancyId: string,
  noticeId: string,
): Promise<ActionResult<VacancyNoticeRevisionRecord[]>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    const response = await (await api()).getDetailed<{ results: VacancyNoticeRevisionRecord[] }>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/history/`,
    );
    return { ok: true, data: response.data.results ?? [] };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function attachVacancyNoticeDocument(
  site: number,
  vacancyId: string,
  noticeId: string,
  input: {
    document_id: string;
    title?: string;
    version_policy?: VacancyDocumentVersionPolicy;
  },
): Promise<ActionResult<VacancyNoticeDocumentRecord>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    assertUuid(input.document_id, "document");
    const response = await (await api()).postDetailed<VacancyNoticeDocumentRecord>(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/documents/`,
      input,
    );
    return { ok: true, data: response.data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function detachVacancyNoticeDocument(
  site: number,
  vacancyId: string,
  noticeId: string,
  attachmentId: string,
): Promise<ActionResult<{ detached: boolean }>> {
  try {
    assertSiteId(site);
    assertUuid(vacancyId, "vacancy");
    assertUuid(noticeId, "notice");
    assertUuid(attachmentId, "attachment");
    await (await api()).delete(
      `/v1/sites/${site}/vacancies/${vacancyId}/notices/${noticeId}/documents/${attachmentId}/`,
    );
    return { ok: true, data: { detached: true } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}
