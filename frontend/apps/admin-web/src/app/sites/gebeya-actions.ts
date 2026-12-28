"use server";

import { createApiClient } from "@uog/api-client";
import { getAccessToken } from "@/access-token";
import { serverApiFetch } from "@/performance/server-fetch";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";

export type GebeyaKind = "APPAREL" | "MERCHANDISE" | "IMAGE" | "VIDEO" | "PUBLICATION" | "OTHER";
export type GebeyaStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type GebeyaOrderStatus = "PENDING" | "AWAITING_VERIFICATION" | "PAID" | "READY" | "FULFILLED" | "CANCELLED" | "REVIEW" | "TEST" | "REFUNDED";

export interface GebeyaOverview { products: number; published: number; open_orders: number; awaiting: number; paid_orders: number; revenue: string; currency: string }
export interface GebeyaSettings {
  store_name: string; tagline: string; currency: string; pickup_enabled: boolean; pickup_instructions: string;
  transfer_enabled: boolean; transfer_account_name: string; transfer_account_number: string; transfer_instructions: string;
  contact_email: string; contact_phone: string;
}
export interface GebeyaCategory { id: string; name: string; slug: string; description: string; is_active: boolean; sort_order: number; product_count: number }
export interface GebeyaVariant { id?: string; name: string; color: string; size: string; image_url: string; sku: string; price: string; price_override?: string | null; stock: number; is_active: boolean; sort_order: number }
export interface GebeyaProduct {
  id: string; name: string; slug: string; kind: GebeyaKind; kind_label: string; summary: string; description: string; price: string;
  preview_image_url: string; preview_video_url: string; gallery: string[]; private_file?: boolean; download_url: string; track_stock: boolean; stock: number;
  status: GebeyaStatus; is_featured: boolean; sort_order: number; category: { id: string; name: string; slug: string }; variants: GebeyaVariant[];
}
export interface GebeyaOrder {
  id: string; reference: string; status: GebeyaOrderStatus; status_label: string; customer_name: string; customer_email: string; customer_phone: string;
  audience: string; fulfillment: string; currency: string; total: string; note: string; submitted_reference: string; pickup_code: string;
  created_at: string; items: { product_name: string; variant_name: string; quantity: number; line_total: string; download_url?: string }[];
  payment?: { merchant_reference: string; status: string; method: string; receipt_number: string; is_test: boolean } | null;
  events?: { kind: string; message: string; actor: string; created_at: string }[];
}
export interface GebeyaReport { currency: string; orders: number; paid_orders: number; revenue: string; by_status: Record<string, number>; products: { name: string; quantity: number; revenue: string }[] }

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

function base(site: number) {
  if (!Number.isSafeInteger(site) || site < 1) throw new Error("Invalid site.");
  return `/v1/sites/${site}/gebeya`;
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

export async function getGebeyaOverview(site: number) { return run(async () => (await api()).get<GebeyaOverview>(`${base(site)}/`)); }
export async function getGebeyaSettings(site: number) { return run(async () => (await api()).get<GebeyaSettings>(`${base(site)}/settings/`)); }
export async function updateGebeyaSettings(site: number, payload: Partial<GebeyaSettings>) { return run(async () => (await api()).patch<GebeyaSettings>(`${base(site)}/settings/`, payload)); }
export async function listGebeyaCategories(site: number) { return run(async () => (await api()).get<GebeyaCategory[]>(`${base(site)}/categories/`)); }
export async function createGebeyaCategory(site: number, payload: { name: string; description?: string; is_active?: boolean }) { return run(async () => (await api()).post<GebeyaCategory>(`${base(site)}/categories/`, payload)); }
export async function updateGebeyaCategory(site: number, categoryId: string, payload: Partial<GebeyaCategory>) { return run(async () => (await api()).patch<GebeyaCategory>(`${base(site)}/categories/${id(categoryId)}/`, payload)); }
export async function deleteGebeyaCategory(site: number, categoryId: string) { return run(async () => { await (await api()).delete(`${base(site)}/categories/${id(categoryId)}/`); return null; }); }
export async function listGebeyaProducts(site: number, filters: { q?: string; status?: string } = {}) { return run(async () => (await api()).get<GebeyaProduct[]>(`${base(site)}/products/${query(filters)}`)); }
export async function createGebeyaProduct(site: number, payload: Record<string, unknown>) { return run(async () => (await api()).post<GebeyaProduct>(`${base(site)}/products/`, payload)); }
export async function updateGebeyaProduct(site: number, productId: string, payload: Record<string, unknown>) { return run(async () => (await api()).patch<GebeyaProduct>(`${base(site)}/products/${id(productId)}/`, payload)); }
export async function deleteGebeyaProduct(site: number, productId: string) { return run(async () => (await api()).delete<GebeyaProduct | null>(`${base(site)}/products/${id(productId)}/`)); }
export async function listGebeyaOrders(site: number, filters: { q?: string; status?: string; page?: number } = {}) { return run(async () => (await api()).get<{ count: number; results: GebeyaOrder[] }>(`${base(site)}/orders/${query({ ...filters, page_size: 25 })}`)); }
export async function getGebeyaOrder(site: number, orderId: string) { return run(async () => (await api()).get<GebeyaOrder>(`${base(site)}/orders/${id(orderId)}/`)); }
export async function gebeyaOrderAction(site: number, orderId: string, action: "verify" | "ready" | "fulfill" | "cancel" | "refund", note = "") { return run(async () => (await api()).post<GebeyaOrder>(`${base(site)}/orders/${id(orderId)}/${action}/`, { note })); }
export async function getGebeyaReport(site: number) { return run(async () => (await api()).get<GebeyaReport>(`${base(site)}/report/`)); }
