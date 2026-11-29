"use server";
import {createApiClient} from "@uog/api-client";
import type {
  StaffPublicationAssociation,
  StaffPublicationInput,
  StaffResearchKeywordLink,
} from "@uog/types";
import {getAccessToken} from "@/access-token";
import {serverApiFetch} from "@/performance/server-fetch";
import {serializeApiError} from "@/organizations/contract";
import type {ActionResult} from "@/organizations/contract";

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

export async function replaceStaffResearchKeywords(
  site: number,
  profileId: string,
  keywords: string[],
): Promise<ActionResult<{results: StaffResearchKeywordLink[]}>> {
  try {
    const data = await (await api()).put<{results: StaffResearchKeywordLink[]}>(
      `/v1/sites/${site}/staff-profiles/${profileId}/research-keywords/`,
      {keywords},
    );
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function listStaffProfilePublications(
  site: number,
  profileId: string,
): Promise<ActionResult<{results: StaffPublicationAssociation[]}>> {
  try {
    const data = await (await api()).get<{results: StaffPublicationAssociation[]}>(
      `/v1/sites/${site}/staff-profiles/${profileId}/publications/`,
    );
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createStaffProfilePublication(
  site: number,
  profileId: string,
  payload: StaffPublicationInput,
): Promise<ActionResult<{data: StaffPublicationAssociation; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<StaffPublicationAssociation>(
      `/v1/sites/${site}/staff-profiles/${profileId}/publications/`,
      payload,
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteStaffProfilePublication(
  site: number,
  profileId: string,
  associationId: string,
  etag: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delDetailed(
      `/v1/sites/${site}/staff-profiles/${profileId}/publications/${associationId}/`,
      {ifMatch: etag},
    );
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function reorderStaffProfilePublications(
  site: number,
  profileId: string,
  order: string[],
): Promise<ActionResult<{results: StaffPublicationAssociation[]}>> {
  try {
    const data = await (await api()).post<{results: StaffPublicationAssociation[]}>(
      `/v1/sites/${site}/staff-profiles/${profileId}/publications/reorder/`,
      {order},
    );
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
