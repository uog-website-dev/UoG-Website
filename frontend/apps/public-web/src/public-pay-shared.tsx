"use client";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import type { ReactNode } from "react";
import { publicFetchInit } from "@uog/ui";

export interface PayCategory { id: string; name: string; slug: string; description: string; service_count?: number }
/** ``provider`` is any gateway installed on the server (UOGPAY_GATEWAYS) or an offline provider. */
export interface PayMethod { id: string; provider: "TELEBIRR" | "CHAPA" | "SANTIMPAY" | "CBE" | "BANK" | (string & {}); provider_label: string; flow: "ONLINE" | "OFFLINE"; display_name: string; description: string }
export interface PayService {
  id: string; name: string; slug: string; code: string; summary: string; amount: string; currency: string; office: string;
  category: { id: string; name: string; slug: string };
  reference_label: string; reference_hint: string; reference_required: boolean; is_featured: boolean;
  description?: string; requirements?: string; instructions?: string; methods?: PayMethod[];
}
export type PayStatus = "PENDING" | "AWAITING_VERIFICATION" | "PAID" | "FAILED" | "EXPIRED" | "CANCELLED";
export interface PayTransaction {
  merchant_reference: string; status: PayStatus; status_label: string; service_name: string; category_name: string; service_slug: string;
  amount: string; currency: string; customer_name: string; customer_reference: string; reference_label: string;
  method: PayMethod | null; flow: "ONLINE" | "OFFLINE" | ""; offline: { instructions: string; account_name: string; account_number: string } | null;
  submitted_reference: string; receipt_number: string; paid_at: string | null; expires_at: string; created_at: string; failure_reason: string;
  access_key?: string | null;
  /** Created while UoGPay ran in test mode: no money moved. */
  is_test?: boolean;
  /** False once an online checkout has been opened with the provider. */
  can_cancel?: boolean;
  awaiting_provider?: boolean;
  /** Present when another system started the payment and the student should return there. */
  return_url?: string;
  /** Payment methods to choose when the payment was started without one. */
  methods?: PayMethod[];
}
export interface PayReceipt {
  receipt_number: string; status: PayStatus; status_label: string; issuer: string; customer_name: string; customer_reference: string;
  reference_label: string; category_name: string; service_name: string; amount: string; currency: string; method: string;
  provider_reference: string; merchant_reference: string; paid_at: string | null; verify_url: string; qr_svg: string;
  /** Short code printed under the QR code, e.g. 7KQ4-M2XR-9PDA. */
  verify_code: string;
  is_test?: boolean;
}

export const PAY_API = "/api/v1/site-context/pay";
const KEY_STORE = "uogpay.payments";

export function formatMoney(amount: string | number, currency = "ETB"): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) return `${currency} ${amount}`;
  return `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Addis_Ababa", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
  return `${text} EAT`;
}

/** Field errors from the API's `{error:{details:{field:[msg]}}}` shape. */
export function apiFieldErrors(body: unknown): Record<string, string> {
  const details = (body as { error?: { details?: Record<string, unknown> } } | null)?.error?.details;
  const out: Record<string, string> = {};
  if (details && typeof details === "object") {
    for (const [key, value] of Object.entries(details)) {
      const message = Array.isArray(value) ? value[0] : value;
      if (typeof message === "string") out[key] = message;
    }
  }
  return out;
}

export function apiMessage(body: unknown, fallback: string): string {
  const fields = apiFieldErrors(body);
  const first = Object.values(fields)[0];
  if (first) return first;
  const message = (body as { error?: { message?: string } } | null)?.error?.message;
  return typeof message === "string" && message ? message : fallback;
}

export async function payFetch<T>(path: string, init: RequestInit = {}, key?: string, returnToken?: string): Promise<{ ok: boolean; status: number; body: T | null }> {
  const base = publicFetchInit();
  const headers: Record<string, string> = { ...(base.headers as Record<string, string>), ...(init.headers as Record<string, string> | undefined) };
  if (init.body) headers["Content-Type"] = "application/json";
  if (key) headers["X-UoGPay-Key"] = key;
  else if (returnToken) headers["X-UoGPay-Return"] = returnToken;
  const response = await fetch(`${PAY_API}${path}`, { ...base, ...init, headers, cache: "no-store" });
  const body = (await response.json().catch(() => null)) as T | null;
  return { ok: response.ok, status: response.status, body };
}

/** Start an already-created payment. On failure the caller can resume that same reference. */
export async function openPaymentGateway(reference: string, key: string): Promise<boolean> {
  try {
    const reply = await payFetch<{ checkout_url: string }>(
      `/payments/${encodeURIComponent(reference)}/start/`, { method: "POST" }, key,
    );
    const url = reply.body?.checkout_url;
    if (!reply.ok || typeof url !== "string" ||
        !(url.startsWith("https://") || url.startsWith("/uogpay/test-checkout/"))) return false;
    window.location.assign(url);
    return true;
  } catch {
    return false;
  }
}

export interface StoredPayment { reference: string; key: string; service: string; amount: string; currency: string; created: string }

export function storedPayments(): StoredPayment[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY_STORE) || "[]");
    return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row.reference === "string" && typeof row.key === "string" && row.key) : [];
  } catch {
    return [];
  }
}

export function rememberPayment(row: StoredPayment) {
  try {
    const previous = storedPayments().find((item) => item.reference === row.reference);
    const saved = {
      ...row,
      key: row.key || previous?.key || "",
      returnToken: undefined,
    };
    const rows = [saved, ...storedPayments().filter((item) => item.reference !== row.reference)].slice(0, 20);
    window.localStorage.setItem(KEY_STORE, JSON.stringify(rows));
  } catch { /* storage unavailable: the payment link still works */ }
}

export function storedKey(reference: string): string | null {
  const key = storedPayments().find((row) => row.reference === reference)?.key;
  return key || null;
}

export function storedReturnToken(reference: string): string | null {
  try {
    return window.sessionStorage.getItem("uogpay.return." + reference);
  } catch {
    return null;
  }
}

/** Unpredictable URL-safe token from the browser's cryptographic RNG. */
export function randomToken(bytes = 24): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (value) => value.toString(16).padStart(2, "0")).join("");
}

export const STATUS_TONE: Record<PayStatus, { color: string; bg: string }> = {
  PENDING: { color: "#7a4b00", bg: "#fff4dc" },
  AWAITING_VERIFICATION: { color: "#0b4a8b", bg: "#e6f0fb" },
  PAID: { color: "#13612e", bg: "#e5f5ea" },
  FAILED: { color: "#9b1c1c", bg: "#fde8e8" },
  EXPIRED: { color: "#4b5563", bg: "#eef0f3" },
  CANCELLED: { color: "#4b5563", bg: "#eef0f3" },
};

export function StatusPill({ status, label }: { status: PayStatus; label: string }) {
  const tone = STATUS_TONE[status] ?? STATUS_TONE.PENDING;
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: .75, px: 1.25, py: .35, borderRadius: 99, fontSize: 13, fontWeight: 700, color: tone.color, bgcolor: tone.bg }}>
      <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: tone.color }} />
      {label}
    </Box>
  );
}

/** Page shell used by every UoGPay page: optional hero band, then content. */
export function PayPage({ title, intro, eyebrow, back, children, hero = false, banner }: {
  title: string; intro?: ReactNode; eyebrow?: string; back?: { href: string; label: string }; children: ReactNode; hero?: boolean;
  /** Replaces the standard band, e.g. the home page slider. */
  banner?: ReactNode;
}) {
  return (
    <Box data-page-bleed="true" sx={{ bgcolor: "#f5f7fa", minHeight: "60vh" }}>
      {banner ?? <Box sx={{
        bgcolor: "primary.main", color: "primary.contrastText",
        backgroundImage: "radial-gradient(1200px 400px at 85% -10%, rgba(255,206,84,.22), transparent 60%), linear-gradient(135deg, rgba(255,255,255,.06), transparent 50%)",
      }}>
        <Box sx={{ maxWidth: 1200, mx: "auto", px: { xs: 2, sm: 4 }, py: hero ? { xs: 5, md: 8 } : { xs: 3.5, md: 5 } }}>
          {back ? (
            <Link href={back.href} style={{ color: "inherit", fontWeight: 700, fontSize: 14, textUnderlineOffset: 4 }}>← {back.label}</Link>
          ) : null}
          {eyebrow ? (
            <Typography component="p" sx={{ mt: back ? 2 : 0, fontSize: 12, fontWeight: 800, letterSpacing: ".16em", textTransform: "uppercase", opacity: .9 }}>{eyebrow}</Typography>
          ) : null}
          <Typography variant="h1" sx={{ mt: .5, fontSize: hero ? { xs: "2.1rem", md: "3.2rem" } : { xs: "1.7rem", md: "2.3rem" }, fontWeight: 800, lineHeight: 1.1, letterSpacing: "-.02em", overflowWrap: "anywhere" }}>
            {title}
          </Typography>
          {intro ? <Box sx={{ mt: 1.5, maxWidth: 720, fontSize: { xs: 15, md: 17 }, opacity: .92 }}>{intro}</Box> : null}
        </Box>
      </Box>}
      <Box sx={{ maxWidth: 1200, mx: "auto", px: { xs: 2, sm: 4 }, py: { xs: 3, md: 5 } }}>{children}</Box>
    </Box>
  );
}

export const cardSx = { bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: 3, p: { xs: 2, sm: 3 } } as const;

export const visuallyHidden = { position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0 } as const;

export function lines(text: string | undefined): string[] {
  return (text || "").split(/\r?\n/).map((line) => line.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);
}
