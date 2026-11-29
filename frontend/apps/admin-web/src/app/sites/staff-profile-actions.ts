"use server";
import {createApiClient} from "@uog/api-client";
import type {SiteStaffProfile, SiteStaffProfileInput} from "@uog/types";
import {getAccessToken} from "@/access-token";
import {serverApiFetch} from "@/performance/server-fetch";
import {serializeApiError} from "@/organizations/contract";
import type {ActionResult} from "@/organizations/contract";

export interface StaffProfileListQuery {
  search?: string;
  status?: string;
  category?: string;
  page?: number;
  page_size?: number;
}

export interface StaffProfileListResult {
  count: number;
  next: string | null;
  previous: string | null;
  results: SiteStaffProfile[];
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

function base(site: number) {
  return `/v1/sites/${site}/staff-profiles/`;
}

export async function listSiteStaffProfiles(
  site: number,
  query: StaffProfileListQuery = {},
): Promise<ActionResult<StaffProfileListResult>> {
  try {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).length > 0) params.set(key, String(value));
    });
    const suffix = params.toString() ? `?${params}` : "";
    const data = await (await api()).get<StaffProfileListResult>(`${base(site)}${suffix}`);
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function getSiteStaffProfile(
  site: number,
  profileId: string,
): Promise<ActionResult<{data: SiteStaffProfile; etag: string | null}>> {
  try {
    const response = await (await api()).getDetailed<SiteStaffProfile>(`${base(site)}${profileId}/`);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createSiteStaffProfile(
  site: number,
  payload: SiteStaffProfileInput,
): Promise<ActionResult<{data: SiteStaffProfile; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<SiteStaffProfile>(base(site), payload);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateSiteStaffProfile(
  site: number,
  profileId: string,
  etag: string,
  payload: SiteStaffProfileInput,
): Promise<ActionResult<{data: SiteStaffProfile; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<SiteStaffProfile>(
      `${base(site)}${profileId}/`,
      payload,
      {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function staffProfileWorkflow(
  site: number,
  profileId: string,
  action: "publish" | "unpublish" | "archive",
  etag: string,
): Promise<ActionResult<{data: SiteStaffProfile; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<SiteStaffProfile>(
      `${base(site)}${profileId}/${action}/`,
      {},
      {headers: {"If-Match": etag}},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function previewSiteStaffProfile(
  site: number,
  profileId: string,
): Promise<ActionResult<SiteStaffProfile>> {
  try {
    const data = await (await api()).get<SiteStaffProfile>(`${base(site)}${profileId}/preview/`);
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
