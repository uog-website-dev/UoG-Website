"use server";

/**
 * Platform settings reads and writes. The access token stays on the server.
 * Secret values are sent only when the administrator enters a new one.
 */
import { createApiClient } from "@uog/api-client";

import { getAccessToken } from "@/access-token";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";
import { serverApiFetch } from "@/performance/server-fetch";

export interface PlatformSettings {
  mail_transport: "SMTP" | "MICROSOFT365";
  mail_from_name: string;
  mail_from_address: string;
  mail_reply_to: string;
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  smtp_password_set: boolean;
  smtp_use_tls: boolean;
  smtp_use_ssl: boolean;
  microsoft_tenant_id: string;
  microsoft_client_id: string;
  microsoft_client_secret_set: boolean;
  microsoft_sender: string;
  microsoft_login_enabled: boolean;
  microsoft_allowed_domain: string;
  microsoft_redirect_uri: string;
  require_tfa: boolean;
  password_reset_enabled: boolean;
  login_max_attempts: number;
  login_lockout_minutes: number;
  session_idle_minutes: number;
  mail_ready: boolean;
  updated_at: string | null;
  updated_by: string;
}

export interface PlatformSettingsInput {
  mail_transport?: "SMTP" | "MICROSOFT365";
  mail_from_name?: string;
  mail_from_address?: string;
  mail_reply_to?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_username?: string;
  smtp_password?: string;
  clear_smtp_password?: boolean;
  smtp_use_tls?: boolean;
  smtp_use_ssl?: boolean;
  microsoft_tenant_id?: string;
  microsoft_client_id?: string;
  microsoft_client_secret?: string;
  clear_microsoft_client_secret?: boolean;
  microsoft_sender?: string;
  microsoft_login_enabled?: boolean;
  microsoft_allowed_domain?: string;
  require_tfa?: boolean;
  password_reset_enabled?: boolean;
  login_max_attempts?: number;
  login_lockout_minutes?: number;
  session_idle_minutes?: number;
}

function apiBaseUrl(): string {
  return process.env.API_BASE_URL ?? "http://backend:8000/api";
}

async function client(timeoutMs?: number) {
  const accessToken = await getAccessToken();
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: apiBaseUrl(),
    accessToken: accessToken ?? undefined,
    ...(timeoutMs ? { timeoutMs } : {}),
  });
}

async function attempt<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export async function getPlatformSettings(): Promise<ActionResult<PlatformSettings>> {
  return attempt(async () => (await client()).get<PlatformSettings>("/v1/platform/settings/"));
}

export async function savePlatformSettings(input: PlatformSettingsInput): Promise<ActionResult<PlatformSettings>> {
  return attempt(async () => (await client()).put<PlatformSettings>("/v1/platform/settings/", input));
}

export async function sendPlatformTestEmail(): Promise<ActionResult<{ ok: boolean; message: string }>> {
  return attempt(async () => (await client(30_000)).post<{ ok: boolean; message: string }>("/v1/platform/settings/test/", {}));
}
