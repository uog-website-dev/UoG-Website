"use server";

import { createApiClient } from "@uog/api-client";
import { getAccessToken } from "@/access-token";
import { serverApiFetch } from "@/performance/server-fetch";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";

export type WhoProfileStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "PUBLISHED" | "RETURNED" | "REJECTED";
export type WhoWorkflowAction = "submit" | "review" | "approve" | "return" | "reject" | "publish" | "unpublish";

export interface WhoBackgroundRow {
  qualification?: string;
  institution?: string;
  year?: string;
  position?: string;
  organization?: string;
  years?: string;
}

export interface WhoDocument {
  id: string;
  document_type: string;
  document_type_label: string;
  original_filename: string;
  content_type: string;
  file_size: number;
  uploaded_at: string;
}

export interface WhoProfile {
  id: string;
  full_name: string;
  first_name: string;
  middle_name: string;
  last_name: string;
  slug: string;
  professional_title: string;
  gender: string;
  nationality: string;
  date_of_birth: string | null;
  category: string;
  category_label: string;
  affiliation: string;
  organization: string;
  college: string;
  faculty: string;
  department: string;
  former_position: string;
  current_position: string;
  country: string;
  city: string;
  headline: string;
  short_biography: string;
  biography: string;
  achievements: string;
  contributions: string;
  memberships: string;
  personal_statement: string;
  research_interests: string;
  education: WhoBackgroundRow[];
  career: WhoBackgroundRow[];
  publications: WhoBackgroundRow[];
  awards: WhoBackgroundRow[];
  featured: boolean;
  featured_order: number;
  status: WhoProfileStatus;
  status_label: string;
  applicant_email: string;
  applicant_phone: string;
  alternate_phone: string;
  reference_number: string;
  consent_to_publish: boolean;
  review_notes: string;
  reviewed: boolean;
  documents: WhoDocument[];
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  published_at: string | null;
  updated_at: string;
  href: string;
}

export interface WhoProfileInput {
  full_name: string;
  slug?: string;
  professional_title?: string;
  category?: string;
  affiliation?: string;
  headline?: string;
  short_biography?: string;
  biography?: string;
  achievements?: string;
  contributions?: string;
  education?: WhoBackgroundRow[];
  career?: WhoBackgroundRow[];
  applicant_email?: string;
  applicant_phone?: string;
  consent_to_publish?: boolean;
  featured?: boolean;
  featured_order?: number;
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

function base(site: number) {
  return `/v1/sites/${site}/whoswho/`;
}

export async function listWhoProfiles(site: number, query: { q?: string; status?: string } = {}): Promise<ActionResult<WhoProfile[]>> {
  try {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.status) params.set("status", query.status);
    const suffix = params.toString() ? `?${params}` : "";
    const data = await (await api()).get<WhoProfile[]>(`${base(site)}${suffix}`);
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getWhoProfile(site: number, profileId: string): Promise<ActionResult<WhoProfile>> {
  try {
    const data = await (await api()).get<WhoProfile>(`${base(site)}${profileId}/`);
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function createWhoProfile(site: number, payload: WhoProfileInput): Promise<ActionResult<WhoProfile>> {
  try {
    const data = await (await api()).post<WhoProfile>(base(site), payload);
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function updateWhoProfile(site: number, profileId: string, payload: Partial<WhoProfileInput>): Promise<ActionResult<WhoProfile>> {
  try {
    const data = await (await api()).patch<WhoProfile>(`${base(site)}${profileId}/`, payload);
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function transitionWhoProfile(
  site: number,
  profileId: string,
  action: WhoWorkflowAction,
  notes = "",
): Promise<ActionResult<WhoProfile>> {
  try {
    const data = await (await api()).post<WhoProfile>(`${base(site)}${profileId}/${action}/`, notes ? { notes } : {});
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function deleteWhoProfile(site: number, profileId: string): Promise<ActionResult<null>> {
  try {
    await (await api()).delete(`${base(site)}${profileId}/`);
    return { ok: true, data: null };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}
