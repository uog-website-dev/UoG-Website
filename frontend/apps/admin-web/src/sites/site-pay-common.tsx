"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { PageHeader } from "@/page-header";
import { normalizeAdminPathname } from "@/navigation";
import { StatusChip } from "@/admin/list-table";
import type { StatusTone } from "@/admin/list-table";
import type { PayStatus } from "@/app/sites/pay-actions";
import { PAY_NAV_ITEMS, payAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";

export function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

/** What the signed-in user may do in UoGPay on this Site. */
export function usePayAccess() {
  const { permissions } = useSiteAdmin();
  const admin = permissions.includes("sites.update");
  const manage = admin || permissions.includes("payments.manage");
  return { manage, verify: manage || permissions.includes("payments.verify") };
}

export function SitePayNav({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  const { site } = useSiteAdmin();
  const path = normalizeAdminPathname(usePathname());
  return (
    <PageHeader title={title} description={description} actions={actions}>
      <Box component="nav" aria-label="UoGPay" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {PAY_NAV_ITEMS.map((item) => {
          const href = payAdminHref(site.id, item.suffix);
          const active = item.suffix ? path === href || path.startsWith(`${href}/`) : path === href || path === `${href}/`;
          return (
            <Button key={item.key} component={Link} href={href} size="small" variant={active ? "contained" : "outlined"} aria-current={active ? "page" : undefined}>
              {item.label}
            </Button>
          );
        })}
      </Box>
    </PageHeader>
  );
}

export const PAY_STATUS: Record<PayStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: "Awaiting payment", tone: "warning" },
  AWAITING_VERIFICATION: { label: "Needs verification", tone: "info" },
  PAID: { label: "Paid", tone: "success" },
  FAILED: { label: "Failed", tone: "error" },
  EXPIRED: { label: "Expired", tone: "default" },
  CANCELLED: { label: "Cancelled", tone: "default" },
};

export function PayStatusChip({ status }: { status: PayStatus }) {
  const text = PAY_STATUS[status] ?? { label: status, tone: "default" as const };
  return <StatusChip label={text.label} tone={text.tone} />;
}

export function money(amount: string | number, currency = "ETB"): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) return `${currency} ${amount}`;
  return `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function when(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Addis_Ababa", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(date)} EAT`;
}

export function fieldsFrom(details: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (details && typeof details === "object") {
    for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
      const first = Array.isArray(value) ? value[0] : value;
      if (typeof first === "string") out[key] = first;
    }
  }
  return out;
}
