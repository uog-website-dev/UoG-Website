"use client";

import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { DataTable, Pagination, SelectFilter, TextFilter, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { RowActions, TitleCell } from "@/admin/list-table";
import { APP_BASE_PATH } from "@/base-path";
import { normalizeApiError } from "@/organizations/contract";
import {
  getPayReport, getPayTransaction, listPayCategories, listPayMethods, listPayProviders, listPayServices, listPayTransactions, payTransactionAction,
  type PayReport, type PayStatus, type PayTransaction,
} from "@/app/sites/pay-actions";
import { useSiteQuery } from "@/data/query-cache";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { payAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { PAY_STATUS, PayStatusChip, SitePayNav, fieldsFrom, money, unwrap, usePayAccess, when } from "@/sites/site-pay-common";

const PAGE_SIZE = 25;

function Tile({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, display: "grid", gap: .5, borderTop: 4, borderTopColor: tone ?? "primary.main" }}>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography sx={{ fontWeight: 800, fontSize: 26, lineHeight: 1.2 }}>{value}</Typography>
      {hint ? <Typography variant="caption" color="text.secondary">{hint}</Typography> : null}
    </Paper>
  );
}

function isoDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(date);
}

/* ------------------------------------------------------------------ overview */

export function SitePayOverview() {
  const { site } = useSiteAdmin();
  const report = useSiteQuery(site.id, "pay-report", { range: "30d" }, async () => unwrap(await getPayReport(site.id)));
  const queue = useSiteQuery(site.id, "pay-transactions", { status: "AWAITING_VERIFICATION", page: 1, size: 5 }, async () =>
    unwrap(await listPayTransactions(site.id, { status: "AWAITING_VERIFICATION", page_size: 5 })));
  const categories = useSiteQuery(site.id, "pay-categories", {}, async () => unwrap(await listPayCategories(site.id)));
  const services = useSiteQuery(site.id, "pay-services", {}, async () => unwrap(await listPayServices(site.id)));
  const methods = useSiteQuery(site.id, "pay-methods", {}, async () => unwrap(await listPayMethods(site.id)));
  const data = report.data;
  const setup = [
    { done: (categories.data ?? []).some((row) => row.is_active), label: "Add a service category", href: "/categories" },
    { done: (services.data ?? []).some((row) => row.is_active), label: "Add a service with its price", href: "/services" },
    { done: (methods.data ?? []).some((row) => row.is_active && row.ready), label: "Turn on at least one payment method", href: "/methods" },
  ];
  const ready = setup.every((step) => step.done);
  const loadingSetup = categories.loading || services.loading || methods.loading;

  return (
    <Stack spacing={3}>
      <SitePayNav title="UoGPay" description="Online payments for university services, with receipts customers can verify." />
      {report.error ? <Alert severity="error">{normalizeApiError(report.error).message}</Alert> : null}
      {!loadingSetup && !ready ? (
        <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
          <Typography component="h2" sx={{ fontWeight: 800, mb: 1 }}>Finish setting up UoGPay</Typography>
          <Box component="ol" sx={{ m: 0, pl: 2.5, display: "grid", gap: .75 }}>
            {setup.map((step) => (
              <li key={step.label}>
                {step.done ? <Typography component="span" sx={{ textDecoration: "line-through", color: "text.secondary" }}>{step.label}</Typography>
                  : <Link href={payAdminHref(site.id, step.href)}>{step.label}</Link>}
              </li>
            ))}
          </Box>
        </Paper>
      ) : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(4, 1fr)" } }}>
        {data ? (
          <>
            <Tile label="Collected (last 30 days)" value={money(data.paid_amount, data.currency)} hint={`${data.paid_count} paid payments`} tone="success.main" />
            <Tile label="Needs verification" value={data.awaiting_verification} hint="Transfers waiting for the finance office" tone="info.main" />
            <Tile label="Possible duplicates" value={data.duplicates} hint="Same reference paid twice — review for refund" tone={data.duplicates ? "warning.main" : "divider"} />
            <Tile label="Payments started" value={data.by_status.reduce((sum, row) => sum + row.count, 0)} hint="All statuses, last 30 days" />
          </>
        ) : [0, 1, 2, 3].map((key) => <Skeleton key={key} variant="rounded" height={118} />)}
      </Box>
      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: "hidden" }}>
        <Box sx={{ p: 2.5, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography component="h2" sx={{ fontWeight: 800 }}>Waiting for verification</Typography>
          <Button component={Link} href={`${payAdminHref(site.id, "/transactions")}?status=AWAITING_VERIFICATION`} size="small">View all</Button>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider" }}>
          <TransactionsTable rows={queue.data?.results ?? []} loading={queue.loading} error={queue.error} empty="Nothing to verify right now." />
        </Box>
      </Paper>
    </Stack>
  );
}

function TransactionsTable({ rows, loading, error, empty, onRetry }: { rows: PayTransaction[]; loading: boolean; error: unknown; empty: string; onRetry?: () => void }) {
  const { site } = useSiteAdmin();
  const href = (row: PayTransaction) => payAdminHref(site.id, `/transactions/${row.id}`);
  const columns: TableColumn<PayTransaction>[] = [
    { field: "customer", header: "Customer", wrap: true, minWidth: 220, render: (row) => (
      <TitleCell title={row.customer_name} href={href(row)} secondary={[row.customer_reference && `${row.reference_label || "Ref"}: ${row.customer_reference}`, row.merchant_reference].filter(Boolean).join(" · ")} />
    ) },
    { field: "service", header: "Service", wrap: true, minWidth: 180, render: (row) => <TitleCell title={row.service_name} secondary={row.category_name} /> },
    { field: "amount", header: "Amount", align: "right", render: (row) => <strong>{money(row.amount, row.currency)}</strong> },
    { field: "method", header: "Method", render: (row) => row.method?.display_name ?? row.provider_label ?? "—" },
    { field: "created_at", header: "Started", render: (row) => <Typography variant="body2">{when(row.created_at)}</Typography> },
    { field: "status", header: "Status", render: (row) => (
      <Box sx={{ display: "grid", gap: .25, justifyItems: "start" }}>
        <PayStatusChip status={row.status} />
        {row.is_test ? <Typography variant="caption" sx={{ fontWeight: 700, color: "warning.dark" }}>Test payment</Typography> : null}
        {row.duplicate_of ? <Typography variant="caption" color="warning.dark">Duplicate of {row.duplicate_of}</Typography> : null}
      </Box>
    ) },
  ];
  return (
    <DataTable<PayTransaction>
      caption="UoGPay transactions" columns={columns} rows={rows} getRowKey={(row) => row.id}
      loading={loading} error={error ? normalizeApiError(error) : null} onRetry={onRetry}
      renderActions={(row) => <RowActions title={row.customer_name} primary={<Button component={Link} href={href(row)} size="small" variant="outlined" aria-label={`Open payment ${row.merchant_reference}`}>Open</Button>} secondary={null} />}
      emptyState={<Box sx={{ p: 3 }}><Typography color="text.secondary">{empty}</Typography></Box>}
    />
  );
}

/* ------------------------------------------------------------------ transactions */

function initialStatus(): string {
  if (typeof window === "undefined") return "";
  const value = new URLSearchParams(window.location.search).get("status") ?? "";
  return value in PAY_STATUS ? value : "";
}

export function SitePayTransactions() {
  const { site } = useSiteAdmin();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [provider, setProvider] = useState("");
  const [service, setService] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const applied = useDebouncedValue(search);
  const services = useSiteQuery(site.id, "pay-services", {}, async () => unwrap(await listPayServices(site.id)));
  const providers = useSiteQuery(site.id, "pay-providers", {}, async () => unwrap(await listPayProviders(site.id)));
  const filters = { q: applied || undefined, status: status || undefined, provider: provider || undefined, service: service || undefined, date_from: from || undefined, date_to: to || undefined };
  const listed = useSiteQuery(site.id, "pay-transactions", { ...filters, page, refresh }, async () =>
    unwrap(await listPayTransactions(site.id, { ...filters, page, page_size: PAGE_SIZE })), { refetchInterval: 60000 });
  const exportQuery = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
  const count = listed.data?.count ?? 0;
  const reset = (fn: (value: string) => void) => (value: string) => { fn(value); setPage(1); };

  return (
    <Stack spacing={3}>
      <SitePayNav title="Transactions" description="Every payment started on the portal, newest first."
        actions={<Button variant="outlined" startIcon={<DownloadOutlinedIcon />} href={`${APP_BASE_PATH}/api/sites/${site.id}/pay/export${exportQuery ? `?${exportQuery}` : ""}`}>Export CSV</Button>} />
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box role="search" aria-label="Transaction filters" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr", xl: "2fr 1fr 1fr 1fr 1fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}>
          <TextFilter label="Search" placeholder="Name, reference, receipt or order" value={search} onChange={reset(setSearch)} />
          <SelectFilter label="Status" allLabel="All statuses" value={status} onChange={reset(setStatus)}
            options={(Object.keys(PAY_STATUS) as PayStatus[]).map((code) => ({ value: code, label: PAY_STATUS[code].label }))} />
          <SelectFilter label="Provider" allLabel="All providers" value={provider} onChange={reset(setProvider)}
            options={(providers.data ?? []).map((row) => ({ value: row.code, label: row.label }))} />
          <SelectFilter label="Service" allLabel="All services" value={service} onChange={reset(setService)}
            options={(services.data ?? []).map((row) => ({ value: row.id, label: row.name }))} />
          <TextField label="From" type="date" size="small" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} InputLabelProps={{ shrink: true }} />
          <TextField label="To" type="date" size="small" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} InputLabelProps={{ shrink: true }} />
        </Box>
        <Box role="region" aria-label="Payments table" tabIndex={0} sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <TransactionsTable rows={listed.data?.results ?? []} loading={listed.loading} error={listed.error} onRetry={() => setRefresh((value) => value + 1)}
            empty={applied || status || provider || service || from || to ? "No payments match these filters." : "No payments yet."} />
        </Box>
        {count > 0 ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: 1 }}>
            <Pagination page={page} count={count} pageSize={PAGE_SIZE} onPageChange={setPage} label="Transaction pagination" disabled={!listed.data} />
          </Box>
        ) : null}
      </Paper>
    </Stack>
  );
}

/* ------------------------------------------------------------------ transaction detail */

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "200px 1fr" }, gap: { xs: .25, sm: 2 }, py: 1, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
      <Typography component="dt" variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600, overflowWrap: "anywhere" }}>{value === "" || value == null ? "—" : value}</Typography>
    </Box>
  );
}

export function SitePayTransactionDetail({ transactionId }: { transactionId: string }) {
  const { site } = useSiteAdmin();
  const access = usePayAccess();
  const toast = useToast();
  const [refresh, setRefresh] = useState(0);
  const [dialog, setDialog] = useState<"verify" | "reject" | "note" | null>(null);
  const [form, setForm] = useState({ provider_reference: "", reason: "", notes: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const loaded = useSiteQuery(site.id, "pay-transaction", { transactionId, refresh }, async () => unwrap(await getPayTransaction(site.id, transactionId)));
  const txn = loaded.data;
  const open = txn ? txn.status === "PENDING" || txn.status === "AWAITING_VERIFICATION" || (txn.flow === "OFFLINE" && txn.status === "EXPIRED") : false;
  const transfer = txn?.flow === "OFFLINE";

  async function act(action: "verify" | "reject" | "note" | "recheck") {
    setBusy(true);
    setErrors({});
    const payload = action === "verify" ? { provider_reference: form.provider_reference, notes: form.notes } : action === "reject" ? { reason: form.reason } : action === "note" ? { notes: form.notes } : {};
    const result = await payTransactionAction(site.id, transactionId, action, payload);
    setBusy(false);
    if (!result.ok) {
      const fields = fieldsFrom(result.error.details);
      if (dialog && Object.keys(fields).length) { setErrors(fields); return; }
      toast.error(Object.values(fields)[0] ?? result.error.message);
      return;
    }
    toast.success({ verify: `Payment verified. Receipt ${result.data.receipt_number} issued.`, reject: "Payment marked as not verified.", note: "Note saved.", recheck: `Status checked: ${PAY_STATUS[result.data.status].label}.` }[action]);
    setDialog(null);
    setRefresh((value) => value + 1);
  }

  if (loaded.error) return <Stack spacing={3}><SitePayNav title="Payment" /><Alert severity="error">{normalizeApiError(loaded.error).message}</Alert></Stack>;
  if (!txn) return <Stack spacing={3}><SitePayNav title="Payment" /><Skeleton variant="rounded" height={360} /></Stack>;

  return (
    <Stack spacing={3}>
      <SitePayNav title={`Payment ${txn.merchant_reference}`} description={`${txn.service_name} · ${money(txn.amount, txn.currency)}`}
        actions={<Button component={Link} href={payAdminHref(site.id, "/transactions")}>Back to transactions</Button>} />
      {txn.duplicate_of ? <Alert severity="warning">The same {txn.reference_label || "reference"} was already paid under receipt {txn.duplicate_of}. Review this payment for a refund.</Alert> : null}
      {txn.status === "AWAITING_VERIFICATION" ? (
        <Alert severity="info">The customer reported transfer reference <strong>{txn.submitted_reference}</strong>. Check it against the {txn.provider_label || "bank"} statement for {money(txn.amount, txn.currency)} before verifying.</Alert>
      ) : null}
      {access.verify ? (
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          {open && transfer ? <Button variant="contained" onClick={() => { setForm({ provider_reference: txn.submitted_reference, reason: "", notes: "" }); setErrors({}); setDialog("verify"); }}>Verify payment</Button> : null}
          {open && transfer ? <Button variant="outlined" color="error" onClick={() => { setForm((f) => ({ ...f, reason: "" })); setErrors({}); setDialog("reject"); }}>Mark not verified</Button> : null}
          {txn.flow === "ONLINE" && txn.status !== "PAID" ? <Button variant="outlined" disabled={busy} onClick={() => void act("recheck")}>Check status with provider</Button> : null}
          <Button onClick={() => { setForm((f) => ({ ...f, notes: txn.admin_notes ?? "" })); setErrors({}); setDialog("note"); }}>Internal note</Button>
        </Box>
      ) : null}
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 380px" }, alignItems: "start" }}>
        <Stack spacing={3} sx={{ minWidth: 0 }}>
          <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
              <Typography component="h2" sx={{ fontWeight: 800 }}>Details</Typography>
              <PayStatusChip status={txn.status} />
            </Box>
            {txn.is_test ? (
              <Alert severity="warning" sx={{ mb: 1.5 }}>Test payment made while UoGPay was in test mode. No money moved, and it is left out of reports.</Alert>
            ) : null}
            <Box component="dl" sx={{ m: 0 }}>
              <Field label="Customer" value={txn.customer_name} />
              <Field label={txn.reference_label || "Customer reference"} value={txn.customer_reference} />
              <Field label="Phone" value={txn.customer_phone} />
              <Field label="Email" value={txn.customer_email} />
              <Field label="Service" value={`${txn.service_name} (${txn.category_name})`} />
              <Field label="Amount" value={money(txn.amount, txn.currency)} />
              <Field label="Payment method" value={txn.method ? `${txn.method.display_name} · ${txn.method.flow === "ONLINE" ? "online" : "transfer"}` : txn.provider_label} />
              <Field label="Customer's transfer reference" value={txn.submitted_reference} />
              <Field label="Provider reference" value={txn.provider_reference} />
              <Field label="Provider status" value={txn.provider_status} />
              <Field label="Receipt" value={txn.receipt_number} />
              <Field label="Started" value={when(txn.created_at)} />
              <Field label="Pay before" value={when(txn.expires_at)} />
              <Field label="Paid" value={txn.paid_at ? when(txn.paid_at) : ""} />
              <Field label="Confirmed by" value={txn.verification_method ? `${{ CALLBACK: "Provider notification", QUERY: "Provider status check", MANUAL: "Finance officer" }[txn.verification_method] ?? txn.verification_method}${txn.verified_by ? ` · ${txn.verified_by}` : ""}` : ""} />
              <Field label="Reason" value={txn.failure_reason} />
              <Field label="Internal note" value={txn.admin_notes} />
            </Box>
          </Paper>
          {txn.receipt ? (
            <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
                <Typography component="h2" sx={{ fontWeight: 800 }}>Receipt {txn.receipt.receipt_number}</Typography>
                <Box sx={{ display: "flex", gap: 1 }}>
                  <Button size="small" variant="outlined" component="a" href={txn.receipt.verify_url} target="_blank" rel="noopener noreferrer">Open verification page</Button>
                  <Button size="small" variant="outlined" onClick={() => window.print()}>Print</Button>
                </Box>
              </Box>
              <Box sx={{ display: "flex", gap: 2.5, alignItems: "center", flexWrap: "wrap" }}>
                <Box component="img" alt={`Verification QR code for receipt ${txn.receipt.receipt_number}`} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(txn.receipt.qr_svg)}`} sx={{ width: 128, height: 128 }} />
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 200, overflowWrap: "anywhere" }}>
                  Customers can print or download this receipt from their payment page. The QR code opens {txn.receipt.verify_url}
                  {txn.receipt.verify_code ? <> Anyone can also type the verification code <Box component="strong" sx={{ fontFamily: "monospace", letterSpacing: ".08em", color: "text.primary" }}>{txn.receipt.verify_code}</Box> on the verify page.</> : null}
                </Typography>
              </Box>
            </Paper>
          ) : null}
        </Stack>
        <Paper variant="outlined" component="section" aria-labelledby="pay-history" sx={{ p: 2.5, borderRadius: 3 }}>
          <Typography id="pay-history" component="h2" sx={{ fontWeight: 800, mb: 1.5 }}>History</Typography>
          <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
            {(txn.events ?? []).slice().reverse().map((event, index) => (
              <Box component="li" key={`${event.created_at}-${index}`} sx={{ pl: 2, borderLeft: 3, borderColor: event.kind === "PAID" ? "success.main" : event.kind === "DUPLICATE" || event.kind.includes("MISMATCH") ? "warning.main" : "divider" }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{event.message || event.kind}</Typography>
                <Typography variant="caption" color="text.secondary">{when(event.created_at)}{event.actor ? ` · ${event.actor}` : ""}</Typography>
              </Box>
            ))}
          </Box>
        </Paper>
      </Box>

      <Dialog open={dialog !== null} onClose={busy ? undefined : () => setDialog(null)} fullWidth maxWidth="sm" aria-labelledby="pay-action-title">
        <DialogTitle id="pay-action-title">{dialog === "verify" ? "Verify this payment" : dialog === "reject" ? "Mark as not verified" : "Internal note"}</DialogTitle>
        <DialogContent sx={{ display: "grid", gap: 2, pt: "8px !important" }}>
          {dialog === "verify" ? (
            <>
              <Typography variant="body2">Confirm that {money(txn.amount, txn.currency)} from {txn.customer_name} appears on the {txn.provider_label || "bank"} statement. A receipt is issued immediately and cannot be withdrawn.</Typography>
              <TextField label="Bank or provider transaction reference" value={form.provider_reference} onChange={(e) => setForm({ ...form, provider_reference: e.target.value })} required autoFocus
                error={Boolean(errors.provider_reference)} helperText={errors.provider_reference ?? "The reference you matched on the statement."} />
              <TextField label="Note (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} multiline minRows={2} />
            </>
          ) : null}
          {dialog === "reject" ? (
            <TextField label="Reason shown to the customer" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required autoFocus multiline minRows={2}
              error={Boolean(errors.reason)} helperText={errors.reason ?? "For example: No matching transfer found for this reference."} />
          ) : null}
          {dialog === "note" ? (
            <TextField label="Note for finance staff" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} multiline minRows={3} autoFocus helperText="Not shown to the customer." />
          ) : null}
          {errors.status ? <Alert severity="error">{errors.status}</Alert> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
          <Button variant="contained" color={dialog === "reject" ? "error" : "primary"} disabled={busy} onClick={() => { if (dialog) void act(dialog); }}>
            {busy ? "Saving…" : dialog === "verify" ? "Verify and issue receipt" : dialog === "reject" ? "Mark not verified" : "Save note"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/* ------------------------------------------------------------------ reports */

function SimpleTable({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", "& th, & td": { textAlign: "left", py: 1, px: 1.5, borderBottom: 1, borderColor: "divider", fontSize: 14 }, "& th": { color: "text.secondary", fontWeight: 700 }, "& td:not(:first-of-type), & th:not(:first-of-type)": { textAlign: "right" } }}>
      <caption style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{caption}</caption>
      <thead><tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>) : <tr><td colSpan={head.length} style={{ textAlign: "left" }}>No paid payments in this period.</td></tr>}</tbody>
    </Box>
  );
}

export function SitePayReports() {
  const { site } = useSiteAdmin();
  const [range, setRange] = useState({ date_from: isoDate(-29), date_to: isoDate(0) });
  const [applied, setApplied] = useState(range);
  const report = useSiteQuery(site.id, "pay-report", applied, async () => unwrap(await getPayReport(site.id, applied)));
  const data: PayReport | null = report.data;
  const maxDay = Math.max(1, ...(data?.by_day ?? []).map((row) => Number(row.amount)));
  const exportQuery = new URLSearchParams({ status: "PAID", date_from: applied.date_from, date_to: applied.date_to }).toString();

  return (
    <Stack spacing={3}>
      <SitePayNav title="Reports" description="Money collected by service, method and day."
        actions={<Button variant="outlined" startIcon={<DownloadOutlinedIcon />} href={`${APP_BASE_PATH}/api/sites/${site.id}/pay/export?${exportQuery}`}>Export paid payments</Button>} />
      <Paper variant="outlined" component="form" onSubmit={(event: React.FormEvent) => { event.preventDefault(); setApplied(range); }}
        sx={{ p: 2, borderRadius: 3, display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
        <TextField label="From" type="date" size="small" value={range.date_from} onChange={(e) => setRange({ ...range, date_from: e.target.value })} InputLabelProps={{ shrink: true }} />
        <TextField label="To" type="date" size="small" value={range.date_to} onChange={(e) => setRange({ ...range, date_to: e.target.value })} InputLabelProps={{ shrink: true }} />
        <Button type="submit" variant="contained">Show report</Button>
      </Paper>
      {report.error ? <Alert severity="error">{normalizeApiError(report.error).message}</Alert> : null}
      {!data ? <Skeleton variant="rounded" height={300} /> : (
        <>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" } }}>
            <Tile label="Total collected" value={money(data.paid_amount, data.currency)} tone="success.main" />
            <Tile label="Paid payments" value={data.paid_count} />
            <Tile label="Possible duplicates" value={data.duplicates} tone={data.duplicates ? "warning.main" : "divider"} />
          </Box>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "repeat(2, minmax(0, 1fr))" } }}>
            <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, overflowX: "auto" }}>
              <Typography component="h2" sx={{ fontWeight: 800, mb: 1 }}>By service</Typography>
              <SimpleTable caption="Collected by service" head={["Service", "Payments", "Amount"]}
                rows={data.by_service.map((row) => [<TitleCell key="s" title={row.service} secondary={row.category} />, row.count, money(row.amount, data.currency)])} />
            </Paper>
            <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, overflowX: "auto" }}>
              <Typography component="h2" sx={{ fontWeight: 800, mb: 1 }}>By payment method</Typography>
              <SimpleTable caption="Collected by payment method" head={["Method", "Payments", "Amount"]}
                rows={data.by_method.map((row) => [row.label || row.provider, row.count, money(row.amount, data.currency)])} />
              <Typography component="h2" sx={{ fontWeight: 800, mt: 3, mb: 1 }}>All payments by status</Typography>
              <SimpleTable caption="Payments by status" head={["Status", "Payments"]} rows={data.by_status.map((row) => [PAY_STATUS[row.status]?.label ?? row.label, row.count])} />
            </Paper>
          </Box>
          <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
            <Typography component="h2" sx={{ fontWeight: 800, mb: 1.5 }}>Collected per day</Typography>
            {data.by_day.length ? (
              <Box component="ul" aria-label="Collected per day" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: .75 }}>
                {data.by_day.map((row) => (
                  <Box component="li" key={row.date} sx={{ display: "grid", gridTemplateColumns: "110px 1fr 140px", gap: 1.5, alignItems: "center", fontSize: 14 }}>
                    <span>{row.date}</span>
                    <Box aria-hidden sx={{ height: 12, borderRadius: 6, bgcolor: "primary.main", width: `${Math.max(2, (Number(row.amount) / maxDay) * 100)}%` }} />
                    <Box component="span" sx={{ textAlign: "right", fontWeight: 600 }}>{money(row.amount, data.currency)} · {row.count}</Box>
                  </Box>
                ))}
              </Box>
            ) : <Typography color="text.secondary">No paid payments in this period.</Typography>}
          </Paper>
        </>
      )}
    </Stack>
  );
}
