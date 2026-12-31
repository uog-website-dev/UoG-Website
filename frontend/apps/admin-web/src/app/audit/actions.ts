"use server";

/**
 * Activity history reads and export. The access token stays on the server.
 */
import { createApiClient } from "@uog/api-client";

import { getAccessToken } from "@/access-token";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";
import { serverApiFetch } from "@/performance/server-fetch";

export interface AuditEventRecord {
  id: number;
  timestamp: string;
  actor_kind: string;
  actor_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  site_id: number | null;
  site_name: string | null;
  request_id: string | null;
  ip: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  changed_fields: string[];
  prev_hash: string;
  entry_hash: string;
}

export interface AuditAccessRecord {
  id: number;
  timestamp: string;
  actor_id: string;
  action: string;
  outcome: string;
  permission_code: string;
  subject_user_id: string;
  role_code: string;
  scope: string;
  site_id: string;
  site_name: string | null;
  resource_type: string;
  resource_id: string;
  request_id: string | null;
  details: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
}

export interface AuditPage<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface AuditIntegrity {
  monitor?: {
    daily: { checked_at: string; ok: boolean; archive: string } | null;
    access: { checked_at: string; ok: boolean; flagged?: number; notification?: string } | null;
  };
  ok: boolean;
  changes: { ok: boolean; checked: number; broken_id: number | null; detail: string };
  access: { ok: boolean; checked: number; broken_id: number | null; detail: string };
}

export interface AuditQuery {
  request_id?: string;
  kind?: "access" | "changes";
  q?: string;
  action?: string;
  entity_type?: string;
  actor?: string;
  module?: string;
  outcome?: string;
  from?: string;
  to?: string;
  page?: number;
}

function apiBaseUrl(): string {
  return process.env.API_BASE_URL ?? "http://backend:8000/api";
}

async function client() {
  const accessToken = await getAccessToken();
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: apiBaseUrl(),
    accessToken: accessToken ?? undefined,
  });
}

async function attempt<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

function queryString(query: AuditQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

function basePath(siteId?: number): string {
  return siteId ? `/v1/sites/${siteId}/audit` : "/v1/audit";
}

export async function loadAuditEvents(query: AuditQuery = {}, siteId?: number): Promise<ActionResult<AuditPage<AuditEventRecord>>> {
  return attempt(async () => (await client()).get<AuditPage<AuditEventRecord>>(`${basePath(siteId)}/events/${queryString(query)}`));
}

export async function loadAuditAccess(query: AuditQuery = {}, siteId?: number): Promise<ActionResult<AuditPage<AuditAccessRecord>>> {
  return attempt(async () => (await client()).get<AuditPage<AuditAccessRecord>>(`${basePath(siteId)}/access/${queryString(query)}`));
}

export async function loadAuditIntegrity(): Promise<ActionResult<AuditIntegrity>> {
  return attempt(async () => (await client()).get<AuditIntegrity>("/v1/audit/integrity/"));
}

export async function exportAuditHistory(query: AuditQuery = {}, siteId?: number): Promise<ActionResult<string>> {
  return attempt(async () => {
    const token = await getAccessToken();
    const response = await serverApiFetch(`${apiBaseUrl()}${basePath(siteId)}/export/${queryString(query)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(response.status === 403 ? "You do not have permission to export the activity history." : "The activity history could not be exported.");
    }
    return response.text();
  });
}
