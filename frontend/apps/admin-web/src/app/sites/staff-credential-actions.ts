"use server";
import {createApiClient} from "@uog/api-client";
import type {StaffExperience, StaffExperienceInput, StaffQualification, StaffQualificationInput} from "@uog/types";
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

function qualBase(site: number, profileId: string) {
  return `/v1/sites/${site}/staff-profiles/${profileId}/qualifications/`;
}

function expBase(site: number, profileId: string) {
  return `/v1/sites/${site}/staff-profiles/${profileId}/experiences/`;
}

export async function listStaffQualifications(site: number, profileId: string): Promise<ActionResult<{results: StaffQualification[]}>> {
  try {
    return {ok: true, data: await (await api()).get(qualBase(site, profileId))};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createStaffQualification(
  site: number, profileId: string, payload: StaffQualificationInput,
): Promise<ActionResult<{data: StaffQualification; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<StaffQualification>(qualBase(site, profileId), payload);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateStaffQualification(
  site: number, profileId: string, id: string, etag: string, payload: StaffQualificationInput,
): Promise<ActionResult<{data: StaffQualification; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<StaffQualification>(
      `${qualBase(site, profileId)}${id}/`, payload, {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteStaffQualification(
  site: number, profileId: string, id: string, etag: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delDetailed(`${qualBase(site, profileId)}${id}/`, {ifMatch: etag});
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function reorderStaffQualifications(
  site: number, profileId: string, order: string[],
): Promise<ActionResult<{results: StaffQualification[]}>> {
  try {
    return {ok: true, data: await (await api()).post(`${qualBase(site, profileId)}reorder/`, {order})};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function listStaffExperiences(site: number, profileId: string): Promise<ActionResult<{results: StaffExperience[]}>> {
  try {
    return {ok: true, data: await (await api()).get(expBase(site, profileId))};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createStaffExperience(
  site: number, profileId: string, payload: StaffExperienceInput,
): Promise<ActionResult<{data: StaffExperience; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<StaffExperience>(expBase(site, profileId), payload);
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateStaffExperience(
  site: number, profileId: string, id: string, etag: string, payload: StaffExperienceInput,
): Promise<ActionResult<{data: StaffExperience; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<StaffExperience>(
      `${expBase(site, profileId)}${id}/`, payload, {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteStaffExperience(
  site: number, profileId: string, id: string, etag: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delDetailed(`${expBase(site, profileId)}${id}/`, {ifMatch: etag});
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function reorderStaffExperiences(
  site: number, profileId: string, order: string[],
): Promise<ActionResult<{results: StaffExperience[]}>> {
  try {
    return {ok: true, data: await (await api()).post(`${expBase(site, profileId)}reorder/`, {order})};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
