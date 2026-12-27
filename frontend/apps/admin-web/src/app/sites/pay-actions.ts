"use server";

import { createApiClient } from "@uog/api-client";
import { getAccessToken } from "@/access-token";
import { serverApiFetch } from "@/performance/server-fetch";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";

/** Provider code. Online gateways are installed on the server (UOGPAY_GATEWAYS), so the list comes from listPayProviders. */
export type PayProvider = "TELEBIRR" | "CHAPA" | "SANTIMPAY" | "CBE" | "BANK" | (string & {});
export interface PayProviderOption { code: PayProvider; label: string; online: boolean; ready: boolean; missing: string[] }
export type PayFlow = "ONLINE" | "OFFLINE";
export type PayStatus = "PENDING" | "AWAITING_VERIFICATION" | "PAID" | "FAILED" | "EXPIRED" | "CANCELLED";

export interface PayCategory { id: string; name: string; slug: string; description: string; is_active: boolean; sort_order: number; service_count: number; updated_at: string }
export interface PayCategoryInput { name: string; slug?: string; description?: string; is_active?: boolean; sort_order?: number }

export interface PayService {
  id: string; name: string; slug: string; code: string; summary: string; description: string; requirements: string; instructions: string;
  office: string; amount: string; currency: string; category: { id: string; name: string; slug: string };
  reference_label: string; reference_hint: string; reference_required: boolean; is_active: boolean; is_featured: boolean; sort_order: number; updated_at: string;
}
export interface PayServiceInput {
  category: string; name: string; slug?: string; code?: string; summary?: string; description?: string; requirements?: string; instructions?: string;
  office?: string; amount: string; reference_label?: string; reference_hint?: string; reference_required?: boolean; is_active?: boolean; is_featured?: boolean; sort_order?: number;
}

export interface PayMethod {
  id: string; provider: PayProvider; provider_label: string; flow: PayFlow; display_name: string; description: string; instructions: string;
  account_name: string; account_number: string; is_active: boolean; sort_order: number; ready: boolean; missing_settings: string[];
}
export interface PayMethodInput {
  provider: PayProvider; flow: PayFlow; display_name: string; description?: string; instructions?: string; account_name?: string; account_number?: string; is_active?: boolean; sort_order?: number;
}

export interface PayEvent { kind: string; message: string; from_status: string; to_status: string; actor: string; created_at: string }
export interface PayReceipt {
  receipt_number: string; status: PayStatus; status_label: string; issuer: string; customer_name: string; customer_reference: string; reference_label: string;
  category_name: string; service_name: string; amount: string; currency: string; method: string; provider_reference: string; merchant_reference: string;
  paid_at: string | null; verify_url: string; qr_svg: string; verify_code: string;
}
export interface PayTransaction {
  id: string; merchant_reference: string; status: PayStatus; status_label: string; service_name: string; category_name: string; service_slug: string;
  amount: string; currency: string; customer_name: string; customer_reference: string; reference_label: string;
  customer_phone: string; customer_email: string; method: { display_name: string; provider_label: string; flow: PayFlow } | null; flow: PayFlow | "";
  provider: PayProvider | ""; provider_label: string; provider_reference: string; provider_status: string; submitted_reference: string;
  receipt_number: string; paid_at: string | null; expires_at: string; created_at: string; failure_reason: string; verification_method: string;
  verified_by: string; verified_at: string | null; duplicate_of: string; admin_notes?: string; events?: PayEvent[]; receipt?: PayReceipt;
  /** Made while UoGPay ran in test mode: no money moved, excluded from reports. */
  is_test?: boolean;
}
export interface PayTransactionPage { count: number; page: number; page_size: number; results: PayTransaction[] }
export interface PayTransactionQuery { q?: string; status?: string; provider?: string; service?: string; category?: string; date_from?: string; date_to?: string; page?: number; page_size?: number }

export interface PayReport {
  date_from: string; date_to: string; currency: string; paid_amount: string; paid_count: number; awaiting_verification: number; duplicates: number;
  by_status: { status: PayStatus; label: string; count: number }[];
  by_service: { service: string; category: string; count: number; amount: string }[];
  by_method: { provider: string; label: string; count: number; amount: string }[];
  by_day: { date: string; count: number; amount: string }[];
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

function base(site: number) {
  if (!Number.isSafeInteger(site) || site < 1) throw new Error("Invalid site.");
  return `/v1/sites/${site}/pay`;
}

function id(value: string) {
  if (!/^[0-9a-f-]{36}$/i.test(value)) throw new Error("Invalid identifier.");
  return value;
}

async function run<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

function query(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

export async function listPayCategories(site: number) { return run(async () => (await api()).get<PayCategory[]>(`${base(site)}/categories/`)); }
export async function createPayCategory(site: number, payload: PayCategoryInput) { return run(async () => (await api()).post<PayCategory>(`${base(site)}/categories/`, payload)); }
export async function updatePayCategory(site: number, categoryId: string, payload: Partial<PayCategoryInput>) { return run(async () => (await api()).patch<PayCategory>(`${base(site)}/categories/${id(categoryId)}/`, payload)); }
export async function deletePayCategory(site: number, categoryId: string) { return run(async () => { await (await api()).delete(`${base(site)}/categories/${id(categoryId)}/`); return null; }); }

export async function listPayServices(site: number, filters: { q?: string; category?: string } = {}) { return run(async () => (await api()).get<PayService[]>(`${base(site)}/services/${query(filters)}`)); }
export async function getPayService(site: number, serviceId: string) { return run(async () => (await api()).get<PayService>(`${base(site)}/services/${id(serviceId)}/`)); }
export async function createPayService(site: number, payload: PayServiceInput) { return run(async () => (await api()).post<PayService>(`${base(site)}/services/`, payload)); }
export async function updatePayService(site: number, serviceId: string, payload: Partial<PayServiceInput>) { return run(async () => (await api()).patch<PayService>(`${base(site)}/services/${id(serviceId)}/`, payload)); }
export async function deletePayService(site: number, serviceId: string) { return run(async () => { await (await api()).delete(`${base(site)}/services/${id(serviceId)}/`); return null; }); }

export async function listPayProviders(site: number) { return run(async () => (await api()).get<PayProviderOption[]>(`${base(site)}/providers/`)); }
export async function listPayMethods(site: number) { return run(async () => (await api()).get<PayMethod[]>(`${base(site)}/methods/`)); }
export async function createPayMethod(site: number, payload: PayMethodInput) { return run(async () => (await api()).post<PayMethod>(`${base(site)}/methods/`, payload)); }
export async function updatePayMethod(site: number, methodId: string, payload: Partial<PayMethodInput>) { return run(async () => (await api()).patch<PayMethod>(`${base(site)}/methods/${id(methodId)}/`, payload)); }
export async function deletePayMethod(site: number, methodId: string) { return run(async () => { await (await api()).delete(`${base(site)}/methods/${id(methodId)}/`); return null; }); }

export async function listPayTransactions(site: number, filters: PayTransactionQuery = {}) {
  return run(async () => (await api()).get<PayTransactionPage>(`${base(site)}/transactions/${query({ ...filters })}`));
}
export async function getPayTransaction(site: number, transactionId: string) { return run(async () => (await api()).get<PayTransaction>(`${base(site)}/transactions/${id(transactionId)}/`)); }
export async function payTransactionAction(site: number, transactionId: string, action: "verify" | "reject" | "note" | "recheck", payload: { provider_reference?: string; reason?: string; notes?: string } = {}) {
  return run(async () => (await api()).post<PayTransaction>(`${base(site)}/transactions/${id(transactionId)}/${action}/`, payload));
}
export async function getPayReport(site: number, range: { date_from?: string; date_to?: string } = {}) { return run(async () => (await api()).get<PayReport>(`${base(site)}/report/${query(range)}`)); }
