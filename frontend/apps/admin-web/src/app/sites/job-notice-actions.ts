"use server";

import { createApiClient } from "@uog/api-client";
import type { JobNoticeScope, SiteJobNoticeSettings } from "@uog/types";
import { getAccessToken } from "@/access-token";
import { serverApiFetch } from "@/performance/server-fetch";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";

export interface SiteJobNoticeSettingsEnvelope {
  site: number;
  version: number;
  settings: SiteJobNoticeSettings;
  scope: JobNoticeScope;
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

export async function getSiteJobNoticeSettings(
  site: number,
): Promise<ActionResult<{ data: SiteJobNoticeSettingsEnvelope; etag: string | null }>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).getDetailed<SiteJobNoticeSettingsEnvelope>(
      `/v1/sites/${site}/job-notice-settings/`,
    );
    if (response.data.site !== site) throw new Error("Job Notice Board settings belong to another Site.");
    return { ok: true, data: { data: response.data, etag: response.etag } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateSiteJobNoticeSettings(
  site: number,
  etag: string,
  settings: Partial<SiteJobNoticeSettings>,
): Promise<ActionResult<{ data: SiteJobNoticeSettingsEnvelope; etag: string | null }>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).patchDetailed<SiteJobNoticeSettingsEnvelope>(
      `/v1/sites/${site}/job-notice-settings/`,
      settings,
      { ifMatch: etag },
    );
    if (response.data.site !== site) throw new Error("Job Notice Board settings belong to another Site.");
    return { ok: true, data: { data: response.data, etag: response.etag } };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}
