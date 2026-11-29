"use server";
import {createApiClient} from "@uog/api-client";
import type {StaffLeadershipAssignment, StaffLeadershipInput} from "@uog/types";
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
  return `/v1/sites/${site}/staff-profiles/${profileId}/leadership/`;
}

export async function listStaffLeadership(
  site: number,
  profileId: string,
): Promise<ActionResult<{results: StaffLeadershipAssignment[]}>> {
  try {
    const data = await (await api()).get<{results: StaffLeadershipAssignment[]}>(base(site, profileId));
    return {ok: true, data};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createStaffLeadership(
  site: number,
  profileId: string,
  payload: StaffLeadershipInput,
): Promise<ActionResult<{data: StaffLeadershipAssignment; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<StaffLeadershipAssignment>(base(site, profileId), payload);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateStaffLeadership(
  site: number,
  profileId: string,
  assignmentId: string,
  etag: string,
  payload: StaffLeadershipInput,
): Promise<ActionResult<{data: StaffLeadershipAssignment; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<StaffLeadershipAssignment>(
      `${base(site, profileId)}${assignmentId}/`,
      payload,
      {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteStaffLeadership(
  site: number,
  profileId: string,
  assignmentId: string,
  etag: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delDetailed(`${base(site, profileId)}${assignmentId}/`, {ifMatch: etag});
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
