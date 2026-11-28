"use server";

import {createApiClient} from "@uog/api-client";
import {getAccessToken} from "@/access-token";
import {serverApiFetch} from "@/performance/server-fetch";
import {serializeApiError} from "@/organizations/contract";
import type {ActionResult} from "@/organizations/contract";

export interface CourseCatalogSettings {
  page_size: number;
  directory_default: "PROGRAMS" | "COURSES";
  public_visibility: "PUBLIC" | "PRIVATE";
  public_list_path: string;
  public_detail_path: string;
  permitted_academic_levels: string[];
  main_aggregate_enabled: boolean;
  public_aggregation_eligible: boolean;
}

export interface CourseCatalogSettingsEnvelope {
  site: number;
  version: number;
  settings: CourseCatalogSettings;
  scope: {
    organization_unit_id: number | null;
    organization_ids: number[];
    mode: string;
    aggregation_site_ids: number[];
  };
  updated_at: string | null;
  modules: string[];
  aggregation_write_access: boolean;
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

export async function getCourseCatalogSettings(
  site: number,
): Promise<ActionResult<{data: CourseCatalogSettingsEnvelope; etag: string | null}>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).getDetailed<CourseCatalogSettingsEnvelope>(
      `/v1/sites/${site}/course-catalog-settings/`,
    );
    if (response.data.site !== site) throw new Error("Course Catalog settings belong to another Site.");
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogSettings(
  site: number,
  etag: string,
  settings: Partial<CourseCatalogSettings>,
): Promise<ActionResult<{data: CourseCatalogSettingsEnvelope; etag: string | null}>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).patchDetailed<CourseCatalogSettingsEnvelope>(
      `/v1/sites/${site}/course-catalog-settings/`,
      settings,
      {ifMatch: etag},
    );
    if (response.data.site !== site) throw new Error("Course Catalog settings belong to another Site.");
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
