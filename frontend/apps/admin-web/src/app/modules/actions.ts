"use server";

import {serverApiFetch} from "@/performance/server-fetch";

/**
 * Central module management reads and the confirmed bulk operation.
 *
 * The access token stays server-side. Django enforces the platform-admin
 * permission, eligibility and the stale-preview
 * check; their answers are returned verbatim as clone-safe results.
 */
import { createApiClient } from "@uog/api-client";
import type { PaginatedResponse, PlatformModule } from "@uog/types";

import { getAccessToken } from "@/access-token";
import type {
  ApplyRequest,
  ApplyResult,
  ModuleActivationSummary,
  ModuleOperation,
  ModuleOperationDetail,
  OperationListQuery,
  OperationPreview,
  PreviewRequest,
  SiteActivationRow,
  SiteFilters,
} from "@/modules/bulk-contract";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";

const APPLY_TIMEOUT_MS = 60_000;

export async function setPlatformModuleAvailability(
  id: number, isEnabled: boolean, expectedUpdatedAt: string,
): Promise<ActionResult<PlatformModule>> {
  return attempt(async () => {
    const api = await client();
    const path = `/v1/modules/${encodeURIComponent(id)}/`;
    const current = await api.getDetailed<PlatformModule>(path);
    if (current.data.updated_at !== expectedUpdatedAt) {
      throw new Error("This module changed. Refresh the registry and try again.");
    }
    if (!current.etag) throw new Error("The module version could not be verified. Refresh and try again.");
    return (await api.patchDetailed<PlatformModule>(path, { is_enabled: isEnabled }, { ifMatch: current.etag })).data;
  });
}

function apiBaseUrl(): string {
  return process.env.API_BASE_URL ?? "http://backend:8000/api";
}

async function client(timeoutMs?: number) {
  const accessToken = await getAccessToken();
  return createApiClient({fetchFn:serverApiFetch,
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

function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "" && value !== false) params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export async function listModuleActivationSummary(): Promise<ActionResult<ModuleActivationSummary[]>> {
  return attempt(async () => (await client()).get<ModuleActivationSummary[]>("/v1/modules/activation-summary/"));
}

export async function listSiteModuleActivation(
  query: SiteFilters & { page?: number } = {},
): Promise<ActionResult<PaginatedResponse<SiteActivationRow>>> {
  return attempt(async () => (await client()).get<PaginatedResponse<SiteActivationRow>>(`/v1/site-modules/${queryString(query)}`));
}

export async function previewModuleOperation(request: PreviewRequest): Promise<ActionResult<OperationPreview>> {
  return attempt(async () => (await client()).post<OperationPreview>("/v1/site-modules/bulk-preview/", request));
}

export async function applyModuleOperation(request: ApplyRequest): Promise<ActionResult<ApplyResult>> {
  return attempt(async () =>
    (await client(APPLY_TIMEOUT_MS)).post<ApplyResult>(
      "/v1/site-modules/bulk-apply/",
      { preview_token: request.previewToken, reason: request.reason, confirmation: request.confirmation },
      { headers: { "Idempotency-Key": request.idempotencyKey } },
    ),
  );
}

export async function listModuleOperations(
  query: OperationListQuery = {},
): Promise<ActionResult<PaginatedResponse<ModuleOperation>>> {
  return attempt(async () => (await client()).get<PaginatedResponse<ModuleOperation>>(`/v1/site-modules/operations/${queryString(query)}`));
}

export async function getModuleOperation(id: string): Promise<ActionResult<ModuleOperationDetail>> {
  return attempt(async () => (await client()).get<ModuleOperationDetail>(`/v1/site-modules/operations/${encodeURIComponent(id)}/`));
}

// --------------------------------------------------------------------------- UoGPay platform settings

export type UoGPayMode = "LIVE" | "MOCK" | "OFFLINE";

/** One setting of a generic gateway, described by the server so new gateways need no UI code. */
export interface UoGPayGatewayField {
  key: string; label: string; secret: boolean; required: boolean; kind: "text" | "textarea" | "choice";
  choices: { value: string; label: string }[]; default: string; help: string; max_length: number;
  /** Always "" for secrets; ``set`` says whether one is saved. */
  value: string; set: boolean;
}

export interface UoGPayGateway {
  code: string; label: string;
  /** Telebirr and Chapa have their own form sections; other gateways are rendered from ``fields``. */
  dedicated: boolean;
  supports_refund: boolean; ready: boolean; missing: string[]; test_environment: boolean; webhook_url: string;
  fields: UoGPayGatewayField[];
}

export interface UoGPayPlatformSettings {
  mode: UoGPayMode | null;
  source: "platform" | "environment" | "none";
  ready: boolean;
  telebirr: { base_url: string; web_checkout_url: string; fabric_app_id: string; merchant_app_id: string; short_code: string; public_key: string };
  app_secret_set: boolean;
  private_key_set: boolean;
  sign_padding: "PSS" | "PKCS1";
  callback_origin: string;
  chapa_private_key_set: boolean;
  chapa_webhook_secret_set: boolean;
  chapa_environment: "TEST" | "LIVE";
  chapa_webhook_url: string;
  gateways: UoGPayGateway[];
  missing: string[];
  updated_at: string | null;
  updated_by: string;
  sites_enabled: number;
  test_payments: number;
}

export interface UoGPayPlatformSettingsInput {
  mode: UoGPayMode;
  base_url?: string;
  web_checkout_url?: string;
  fabric_app_id?: string;
  app_secret?: string;
  merchant_app_id?: string;
  short_code?: string;
  private_key?: string;
  public_key?: string;
  sign_padding?: "PSS" | "PKCS1";
  callback_origin?: string;
  chapa_private_key?: string;
  chapa_webhook_secret?: string;
  chapa_environment?: "TEST" | "LIVE";
  clear_app_secret?: boolean;
  clear_private_key?: boolean;
  clear_chapa_private_key?: boolean;
  clear_chapa_webhook_secret?: boolean;
  /** Generic gateways: { SANTIMPAY: { merchant_id: "...", private_key: "...", clear_private_key: true } } */
  gateways?: Record<string, Record<string, string | boolean>>;
  expected_updated_at?: string;
}

export async function getUoGPayPlatformSettings(): Promise<ActionResult<UoGPayPlatformSettings>> {
  return attempt(async () => (await client()).get<UoGPayPlatformSettings>("/v1/uogpay/platform-settings/"));
}

export async function saveUoGPayPlatformSettings(input: UoGPayPlatformSettingsInput): Promise<ActionResult<UoGPayPlatformSettings>> {
  return attempt(async () => (await client()).put<UoGPayPlatformSettings>("/v1/uogpay/platform-settings/", input));
}

export async function testUoGPayPlatformConnection(): Promise<ActionResult<{ ok: boolean; message: string }>> {
  return attempt(async () => (await client(30_000)).post<{ ok: boolean; message: string }>("/v1/uogpay/platform-settings/test/", {}));
}

export interface UoGPayConnectedApp {
  sandbox: boolean;
  service_ids: string[] | null;
  key_expires_at: string;
  metrics?: { volume: number; paid: number; failed: number; delivered: number; outstanding: number };
  id: string;
  name: string;
  code: string;
  site: number;
  site_code: string;
  site_name: string;
  api_key_prefix: string;
  callback_url: string;
  return_url: string;
  callback_secret_set: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  endpoints: { services: string; create_payment: string; payment_status: string };
  /** Returned only when the app is created or its key is rotated. */
  api_key?: string;
  callback_secret?: string;
}

export interface UoGPayConnectedAppList {
  sandbox: boolean;
  services: { id: string; name: string; slug: string; site_id: number }[];
  results: UoGPayConnectedApp[];
  sites: { id: number; code: string; name: string }[];
}

export async function getUoGPayConnectedApps(): Promise<ActionResult<UoGPayConnectedAppList>> {
  return attempt(async () => (await client()).get<UoGPayConnectedAppList>("/v1/uogpay/connected-apps/"));
}

export async function createUoGPayConnectedApp(input: { sandbox?: boolean; service_ids?: string[] | null; name: string; site: number; callback_url: string; return_url: string }): Promise<ActionResult<UoGPayConnectedApp>> {
  return attempt(async () => (await client()).post<UoGPayConnectedApp>("/v1/uogpay/connected-apps/", input));
}

export async function updateUoGPayConnectedApp(id: string, input: Partial<{ service_ids: string[] | null; name: string; site: number; callback_url: string; return_url: string; is_active: boolean }>): Promise<ActionResult<UoGPayConnectedApp>> {
  return attempt(async () => (await client()).patch<UoGPayConnectedApp>(`/v1/uogpay/connected-apps/${encodeURIComponent(id)}/`, input));
}

export async function rotateUoGPayConnectedAppKey(id: string, credential: "api_key" | "callback_secret" = "api_key"): Promise<ActionResult<UoGPayConnectedApp>> {
  return attempt(async () => (await client()).post<UoGPayConnectedApp>(`/v1/uogpay/connected-apps/${encodeURIComponent(id)}/rotate/`, { credential }));
}

export async function deleteUoGPayConnectedApp(id: string): Promise<ActionResult<null>> {
  return attempt(async () => {
    await (await client()).delete(`/v1/uogpay/connected-apps/${encodeURIComponent(id)}/`);
    return null;
  });
}

export interface PaymentCallbacks {
  has_more: boolean;
  results: {
    merchant_reference: string; status: string; callback_state: string; callback_attempts: number;
    callback_error: string; updated_at: string; events: { kind: string; created_at: string }[];
  }[];
}

export async function getPaymentCallbacks(id: string, page: number): Promise<ActionResult<PaymentCallbacks>> {
  return attempt(async () => (await client()).get<PaymentCallbacks>(
    `/v1/uogpay/connected-apps/${encodeURIComponent(id)}/callbacks/?page=${page}`,
  ));
}

export async function retryPaymentCallback(id: string, reference: string): Promise<ActionResult<{ queued: boolean }>> {
  return attempt(async () => (await client()).post<{ queued: boolean }>(
    `/v1/uogpay/connected-apps/${encodeURIComponent(id)}/callbacks/`, { merchant_reference: reference },
  ));
}
