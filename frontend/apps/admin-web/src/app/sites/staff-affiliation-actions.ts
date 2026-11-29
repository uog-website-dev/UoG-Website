"use server";
import {createApiClient} from "@uog/api-client";
import type {StaffAffiliation, StaffAffiliationInput} from "@uog/types";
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

function base(site: number, profileId: string) {
  return `/v1/sites/${site}/staff-profiles/${profileId}/affiliations/`;
}

export async function listStaffAffiliations(
  site: number,
  profileId: string,
): Promise<ActionResult<{results: StaffAffiliation[]}>> {
  try {
    const data = await (await api()).get<{results: StaffAffiliation[]}>(base(site, profileId));
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createStaffAffiliation(
  site: number,
  profileId: string,
  payload: StaffAffiliationInput,
): Promise<ActionResult<{data: StaffAffiliation; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<StaffAffiliation>(base(site, profileId), payload);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateStaffAffiliation(
  site: number,
  profileId: string,
  affiliationId: string,
  etag: string,
  payload: StaffAffiliationInput,
): Promise<ActionResult<{data: StaffAffiliation; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<StaffAffiliation>(
      `${base(site, profileId)}${affiliationId}/`,
      payload,
      {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteStaffAffiliation(
  site: number,
  profileId: string,
  affiliationId: string,
  etag: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delDetailed(`${base(site, profileId)}${affiliationId}/`, {ifMatch: etag});
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
