"use client";

import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ToggleOnOutlinedIcon from "@mui/icons-material/ToggleOnOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import { ConfirmDialog, DataTable, SelectFilter, TextFilter, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { RowActions, RowMoreMenu, StatusChip, TitleCell } from "@/admin/list-table";
import { normalizeApiError } from "@/organizations/contract";
import {
  createPayCategory, createPayMethod, createPayService, deletePayCategory, deletePayMethod, deletePayService,
  listPayCategories, listPayMethods, listPayProviders, listPayServices, updatePayCategory, updatePayMethod, updatePayService,
  type PayCategory, type PayCategoryInput, type PayFlow, type PayMethod, type PayMethodInput, type PayProvider, type PayProviderOption,
  type PayService, type PayServiceInput,
} from "@/app/sites/pay-actions";
import { useSiteQuery } from "@/data/query-cache";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayNav, fieldsFrom, money, unwrap, usePayAccess } from "@/sites/site-pay-common";


function useSaving() {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  async function save<T>(work: () => Promise<{ ok: true; data: T } | { ok: false; error: { message: string; details: unknown } }>): Promise<T | null> {
    setBusy(true);
    setErrors({});
    setMessage("");
    const result = await work();
    setBusy(false);
    if (!result.ok) {
      const fields = fieldsFrom(result.error.details);
      setErrors(fields);
      setMessage(Object.keys(fields).length ? "Check the highlighted fields." : result.error.message);
      return null;
    }
    return result.data;
  }
  return { busy, errors, message, save, reset: () => { setErrors({}); setMessage(""); } };
}

function ActiveChip({ active }: { active: boolean }) {
  return <StatusChip label={active ? "Active" : "Inactive"} tone={active ? "success" : "default"} />;
}

/* ------------------------------------------------------------------ categories */

export function SitePayCategories() {
  const { site } = useSiteAdmin();
  const access = usePayAccess();
  const toast = useToast();
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<PayCategory | "new" | null>(null);
  const [removing, setRemoving] = useState<PayCategory | null>(null);
  const [removeError, setRemoveError] = useState("");
  const listed = useSiteQuery(site.id, "pay-categories", { refresh }, async () => unwrap(await listPayCategories(site.id)));
  const rows = listed.data ?? [];

  const columns: TableColumn<PayCategory>[] = [
    { field: "name", header: "Category", wrap: true, minWidth: 240, render: (row) => <TitleCell title={row.name} secondary={row.description || `/${row.slug}`} /> },
    { field: "service_count", header: "Services", align: "right", render: (row) => row.service_count },
    { field: "sort_order", header: "Order", align: "right", render: (row) => row.sort_order },
    { field: "is_active", header: "Status", render: (row) => <ActiveChip active={row.is_active} /> },
  ];

  async function toggle(row: PayCategory) {
    const result = await updatePayCategory(site.id, row.id, { is_active: !row.is_active });
    if (!result.ok) { toast.error(result.error.message); return; }
    toast.success(row.is_active ? "Category hidden from the portal." : "Category shown on the portal.");
    setRefresh((value) => value + 1);
  }

  return (
    <Stack spacing={3}>
      <SitePayNav title="Categories" description="Group services so customers can find them quickly."
        actions={access.manage ? <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>Add category</Button> : undefined} />
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <DataTable<PayCategory>
          caption="UoGPay categories" columns={columns} rows={rows} getRowKey={(row) => row.id}
          loading={listed.loading} error={listed.error ? normalizeApiError(listed.error) : null} onRetry={() => setRefresh((value) => value + 1)}
          renderActions={access.manage ? (row) => (
            <RowActions title={row.name}
              primary={<Button size="small" variant="outlined" onClick={() => setEditing(row)} aria-label={`Edit ${row.name}`}>Edit</Button>}
              secondary={<RowMoreMenu title={row.name} actions={[
                { key: "toggle", icon: <ToggleOnOutlinedIcon fontSize="small" />, label: row.is_active ? "Deactivate" : "Activate", onClick: () => void toggle(row) },
                { key: "delete", icon: <DeleteOutlineIcon fontSize="small" />, label: "Delete", color: "error", disabled: row.service_count > 0, onClick: () => { setRemoveError(""); setRemoving(row); } },
              ]} />} />
          ) : undefined}
          emptyState={<Box sx={{ p: 3 }}><Typography color="text.secondary">No categories yet. Add one, for example Admissions or Registrar.</Typography></Box>}
        />
      </Paper>
      {editing ? <CategoryDialog category={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setRefresh((value) => value + 1); }} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete this category?" description="Only empty categories can be deleted." confirmLabel="Delete" confirmColor="error"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const result = await deletePayCategory(site.id, removing.id);
          if (!result.ok) { setRemoveError(Object.values(fieldsFrom(result.error.details))[0] ?? result.error.message); return; }
          toast.success("Category deleted.");
          setRemoving(null);
          setRefresh((value) => value + 1);
        }}>
        {removeError ? <Alert severity="error">{removeError}</Alert> : removing ? <Typography variant="body2"><strong>{removing.name}</strong></Typography> : null}
      </ConfirmDialog>
    </Stack>
  );
}

function CategoryDialog({ category, onClose, onSaved }: { category: PayCategory | null; onClose: () => void; onSaved: () => void }) {
  const { site } = useSiteAdmin();
  const toast = useToast();
  const saving = useSaving();
  const [form, setForm] = useState<PayCategoryInput>({
    name: category?.name ?? "", slug: category?.slug ?? "", description: category?.description ?? "",
    is_active: category?.is_active ?? true, sort_order: category?.sort_order ?? 0,
  });
  async function submit() {
    const payload = { ...form, slug: form.slug || undefined };
    const saved = await saving.save(() => (category ? updatePayCategory(site.id, category.id, payload) : createPayCategory(site.id, payload)));
    if (saved) { toast.success(category ? "Category saved." : "Category added."); onSaved(); }
  }
  return (
    <Dialog open onClose={saving.busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="pay-category-title">
      <DialogTitle id="pay-category-title">{category ? "Edit category" : "Add category"}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: "8px !important" }}>
        {saving.message ? <Alert severity="error">{saving.message}</Alert> : null}
        <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required error={Boolean(saving.errors.name)} helperText={saving.errors.name} autoFocus />
        <TextField label="URL name" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} error={Boolean(saving.errors.slug)} helperText={saving.errors.slug ?? "Leave blank to generate from the name."} />
        <TextField label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} multiline minRows={2} helperText="Shown on the portal under the category name." />
        <TextField label="Display order" type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) || 0 })} inputProps={{ min: 0 }} helperText="Lower numbers appear first." />
        <FormControlLabel control={<Switch checked={Boolean(form.is_active)} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />} label="Show on the portal" />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving.busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving.busy || !form.name.trim()}>{saving.busy ? "Saving…" : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ services */

export function SitePayServices() {
  const { site } = useSiteAdmin();
  const access = usePayAccess();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<PayService | "new" | null>(null);
  const [removing, setRemoving] = useState<PayService | null>(null);
  const [removeError, setRemoveError] = useState("");
  const applied = useDebouncedValue(search);
  const categories = useSiteQuery(site.id, "pay-categories", { refresh }, async () => unwrap(await listPayCategories(site.id)));
  const listed = useSiteQuery(site.id, "pay-services", { applied, category, refresh }, async () =>
    unwrap(await listPayServices(site.id, { q: applied || undefined, category: category || undefined })));
  const rows = listed.data ?? [];

  const columns: TableColumn<PayService>[] = [
    { field: "name", header: "Service", wrap: true, minWidth: 260, render: (row) => (
      <TitleCell title={row.name} secondary={[row.code, row.category.name, row.reference_required ? `Requires ${row.reference_label}` : ""].filter(Boolean).join(" · ")} />
    ) },
    { field: "amount", header: "Price", align: "right", render: (row) => <strong>{money(row.amount, row.currency)}</strong> },
    { field: "is_featured", header: "Featured", render: (row) => (row.is_featured ? "Yes" : "—") },
    { field: "is_active", header: "Status", render: (row) => <ActiveChip active={row.is_active} /> },
  ];

  async function toggle(row: PayService) {
    const result = await updatePayService(site.id, row.id, { is_active: !row.is_active });
    if (!result.ok) { toast.error(result.error.message); return; }
    toast.success(row.is_active ? "Service closed for payment." : "Service open for payment.");
    setRefresh((value) => value + 1);
  }

  const noCategories = categories.data !== null && (categories.data ?? []).length === 0;
  return (
    <Stack spacing={3}>
      <SitePayNav title="Services" description="Fees customers can pay. Price changes apply to new payments only."
        actions={access.manage ? <Button variant="contained" startIcon={<AddIcon />} disabled={noCategories} onClick={() => setEditing("new")}>Add service</Button> : undefined} />
      {noCategories && access.manage ? <Alert severity="info">Add a category first, then add services to it.</Alert> : null}
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box role="search" aria-label="Service filters" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}>
          <TextFilter label="Search" placeholder="Name, code or category" value={search} onChange={setSearch} />
          <SelectFilter label="Category" allLabel="All categories" value={category} onChange={setCategory}
            options={(categories.data ?? []).map((row) => ({ value: row.id, label: row.name }))} />
        </Box>
        <Box role="region" aria-label="Payment services table" tabIndex={0} sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<PayService>
            caption="UoGPay services" columns={columns} rows={rows} getRowKey={(row) => row.id}
            loading={listed.loading} error={listed.error ? normalizeApiError(listed.error) : null} onRetry={() => setRefresh((value) => value + 1)}
            renderActions={access.manage ? (row) => (
              <RowActions title={row.name}
                primary={<Button size="small" variant="outlined" onClick={() => setEditing(row)} aria-label={`Edit ${row.name}`}>Edit</Button>}
                secondary={<RowMoreMenu title={row.name} actions={[
                  { key: "toggle", icon: <ToggleOnOutlinedIcon fontSize="small" />, label: row.is_active ? "Close for payment" : "Open for payment", onClick: () => void toggle(row) },
                  { key: "delete", icon: <DeleteOutlineIcon fontSize="small" />, label: "Delete", color: "error", onClick: () => { setRemoveError(""); setRemoving(row); } },
                ]} />} />
            ) : undefined}
            emptyState={<Box sx={{ p: 3 }}><Typography color="text.secondary">{applied || category ? "No services match these filters." : "No services yet."}</Typography></Box>}
          />
        </Box>
      </Paper>
      {editing ? <ServiceDialog service={editing === "new" ? null : editing} categories={categories.data ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setRefresh((value) => value + 1); }} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete this service?" description="Services with payments on record cannot be deleted. Close them for payment instead." confirmLabel="Delete" confirmColor="error"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const result = await deletePayService(site.id, removing.id);
          if (!result.ok) { setRemoveError(Object.values(fieldsFrom(result.error.details))[0] ?? result.error.message); return; }
          toast.success("Service deleted.");
          setRemoving(null);
          setRefresh((value) => value + 1);
        }}>
        {removeError ? <Alert severity="error">{removeError}</Alert> : removing ? <Typography variant="body2"><strong>{removing.name}</strong></Typography> : null}
      </ConfirmDialog>
    </Stack>
  );
}

function ServiceDialog({ service, categories, onClose, onSaved }: { service: PayService | null; categories: PayCategory[]; onClose: () => void; onSaved: () => void }) {
  const { site } = useSiteAdmin();
  const toast = useToast();
  const saving = useSaving();
  const [form, setForm] = useState<PayServiceInput>({
    category: service?.category.id ?? categories[0]?.id ?? "", name: service?.name ?? "", slug: service?.slug ?? "", code: service?.code ?? "",
    summary: service?.summary ?? "", description: service?.description ?? "", requirements: service?.requirements ?? "", instructions: service?.instructions ?? "",
    office: service?.office ?? "", amount: service?.amount ?? "", reference_label: service?.reference_label ?? "", reference_hint: service?.reference_hint ?? "",
    reference_required: service?.reference_required ?? false, is_active: service?.is_active ?? true, is_featured: service?.is_featured ?? false, sort_order: service?.sort_order ?? 0,
  });
  const set = <K extends keyof PayServiceInput>(key: K, value: PayServiceInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const err = (key: string) => ({ error: Boolean(saving.errors[key]), helperText: saving.errors[key] });
  async function submit() {
    const payload = { ...form, slug: form.slug || undefined };
    const saved = await saving.save(() => (service ? updatePayService(site.id, service.id, payload) : createPayService(site.id, payload)));
    if (saved) { toast.success(service ? "Service saved." : "Service added."); onSaved(); }
  }
  const amountOk = /^\d{1,10}(\.\d{1,2})?$/.test(String(form.amount)) && Number(form.amount) > 0;
  return (
    <Dialog open onClose={saving.busy ? undefined : onClose} fullWidth maxWidth="md" aria-labelledby="pay-service-title">
      <DialogTitle id="pay-service-title">{service ? "Edit service" : "Add service"}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2.5, pt: "8px !important" }}>
        {saving.message ? <Alert severity="error">{saving.message}</Alert> : null}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "2fr 1fr" } }}>
          <TextField label="Service name" value={form.name} onChange={(e) => set("name", e.target.value)} required autoFocus {...err("name")} />
          <TextField label="Price" value={form.amount} onChange={(e) => set("amount", e.target.value)} required inputProps={{ inputMode: "decimal" }}
            InputProps={{ startAdornment: <InputAdornment position="start">ETB</InputAdornment> }}
            error={Boolean(saving.errors.amount) || (form.amount !== "" && !amountOk)} helperText={saving.errors.amount ?? (form.amount !== "" && !amountOk ? "Enter an amount above 0 with up to 2 decimals." : undefined)} />
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" } }}>
          <TextField select label="Category" value={form.category} onChange={(e) => set("category", e.target.value)} required {...err("category")}>
            {categories.map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
          </TextField>
          <TextField label="Service code" value={form.code} onChange={(e) => set("code", e.target.value)} helperText="Optional, e.g. ADM-APP." />
          <TextField label="Responsible office" value={form.office} onChange={(e) => set("office", e.target.value)} helperText="Shown to customers." />
        </Box>
        <TextField label="Short summary" value={form.summary} onChange={(e) => set("summary", e.target.value)} inputProps={{ maxLength: 300 }} helperText="One sentence shown on service cards." />
        <TextField label="Description" value={form.description} onChange={(e) => set("description", e.target.value)} multiline minRows={3} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
          <TextField label="Requirements" value={form.requirements} onChange={(e) => set("requirements", e.target.value)} multiline minRows={3} helperText="One requirement per line." />
          <TextField label="Payment instructions" value={form.instructions} onChange={(e) => set("instructions", e.target.value)} multiline minRows={3} helperText="One step per line." />
        </Box>
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, display: "grid", gap: 2 }}>
          <Typography sx={{ fontWeight: 700 }}>Customer reference</Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 2fr" } }}>
            <TextField label="Reference name" value={form.reference_label} onChange={(e) => set("reference_label", e.target.value)} placeholder="Application ID" {...err("reference_label")} />
            <TextField label="Hint for customers" value={form.reference_hint} onChange={(e) => set("reference_hint", e.target.value)} placeholder="Found on your application confirmation." />
          </Box>
          <FormControlLabel control={<Switch checked={Boolean(form.reference_required)} onChange={(e) => set("reference_required", e.target.checked)} />}
            label="Customers must enter this reference (one paid payment per reference)" />
        </Paper>
        <Box sx={{ display: "flex", gap: 3, flexWrap: "wrap", alignItems: "center" }}>
          <FormControlLabel control={<Switch checked={Boolean(form.is_active)} onChange={(e) => set("is_active", e.target.checked)} />} label="Open for payment" />
          <FormControlLabel control={<Switch checked={Boolean(form.is_featured)} onChange={(e) => set("is_featured", e.target.checked)} />} label="Show under Popular services" />
          <TextField label="Display order" type="number" size="small" value={form.sort_order} onChange={(e) => set("sort_order", Number(e.target.value) || 0)} inputProps={{ min: 0 }} sx={{ width: 140 }} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving.busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving.busy || !form.name.trim() || !amountOk || !form.category}>{saving.busy ? "Saving…" : "Save service"}</Button>
      </DialogActions>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ payment methods */

/** Shown until the server's provider list loads. Online gateways come from the server (UOGPAY_GATEWAYS). */
const FALLBACK_PROVIDERS: PayProviderOption[] = [
  { code: "CBE", label: "CBE (Commercial Bank of Ethiopia)", online: false, ready: false, missing: [] },
  { code: "BANK", label: "Bank transfer", online: false, ready: false, missing: [] },
];

const OFFLINE_METHOD_NAMES: Record<string, string> = { CBE: "CBE Birr / mobile banking", BANK: "Bank transfer" };

function defaultMethodName(provider: PayProvider, providers: PayProviderOption[]): string {
  return OFFLINE_METHOD_NAMES[provider] ?? providers.find((row) => row.code === provider)?.label ?? provider;
}

export function SitePayMethods() {
  const { site } = useSiteAdmin();
  const access = usePayAccess();
  const toast = useToast();
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<PayMethod | "new" | null>(null);
  const [removing, setRemoving] = useState<PayMethod | null>(null);
  const [removeError, setRemoveError] = useState("");
  const listed = useSiteQuery(site.id, "pay-methods", { refresh }, async () => unwrap(await listPayMethods(site.id)));
  const rows = listed.data ?? [];

  async function toggle(row: PayMethod) {
    const result = await updatePayMethod(site.id, row.id, { is_active: !row.is_active });
    if (!result.ok) { toast.error(Object.values(fieldsFrom(result.error.details))[0] ?? result.error.message); return; }
    toast.success(row.is_active ? "Payment method turned off." : "Payment method turned on.");
    setRefresh((value) => value + 1);
  }

  return (
    <Stack spacing={3}>
      <SitePayNav title="Payment methods" description="How customers can pay. Online providers need server credentials before they can be turned on."
        actions={access.manage ? <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>Add method</Button> : undefined} />
      {listed.error ? <Alert severity="error">{normalizeApiError(listed.error).message}</Alert> : null}
      {listed.data && rows.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
          <Typography color="text.secondary">No payment methods yet. Add CBE or a bank account for transfers verified by the finance office, or an online gateway such as Telebirr, Chapa or SantimPay once the platform credentials are configured.</Typography>
        </Paper>
      ) : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
        {rows.map((row) => (
          <Paper key={row.id} variant="outlined" component="section" aria-label={row.display_name} sx={{ p: 2.5, borderRadius: 3, display: "grid", gap: 1.25 }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, alignItems: "flex-start" }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography component="h2" sx={{ fontWeight: 800, fontSize: 18 }}>{row.display_name}</Typography>
                <Typography variant="body2" color="text.secondary">{row.provider_label} · {row.flow === "ONLINE" ? "Online checkout" : "Transfer, verified by finance"}</Typography>
              </Box>
              <ActiveChip active={row.is_active} />
            </Box>
            {row.flow === "OFFLINE" ? (
              <Typography variant="body2">{row.account_name ? `${row.account_name} · ` : ""}{row.account_number || "No account number yet"}</Typography>
            ) : null}
            {row.ready ? (
              <Typography variant="body2" sx={{ color: "success.dark", fontWeight: 600 }}>Ready to accept payments.</Typography>
            ) : (
              <Alert severity="warning" sx={{ py: 0 }}>
                Not ready. The server administrator must set: {row.missing_settings.join(", ")}.
              </Alert>
            )}
            {access.manage ? (
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: .5 }}>
                <Button size="small" variant="outlined" onClick={() => setEditing(row)}>Edit</Button>
                <Button size="small" onClick={() => void toggle(row)} disabled={!row.is_active && !row.ready}>{row.is_active ? "Turn off" : "Turn on"}</Button>
                <Button size="small" color="error" onClick={() => { setRemoveError(""); setRemoving(row); }}>Delete</Button>
              </Box>
            ) : null}
          </Paper>
        ))}
      </Box>
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography component="h2" sx={{ fontWeight: 700, mb: .5 }}>How payments are confirmed</Typography>
        <Typography variant="body2" color="text.secondary">
          Online payments are marked paid only after the provider&apos;s signed notification is confirmed by a server-side status check. Transfers are marked paid only after a finance officer matches the customer&apos;s transaction reference with the bank or provider statement. Returning from a provider page never marks a payment as paid.
        </Typography>
      </Paper>
      {editing ? <MethodDialog method={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setRefresh((value) => value + 1); }} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete this payment method?" description="Methods with payments on record cannot be deleted. Turn them off instead." confirmLabel="Delete" confirmColor="error"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const result = await deletePayMethod(site.id, removing.id);
          if (!result.ok) { setRemoveError(Object.values(fieldsFrom(result.error.details))[0] ?? result.error.message); return; }
          toast.success("Payment method deleted.");
          setRemoving(null);
          setRefresh((value) => value + 1);
        }}>
        {removeError ? <Alert severity="error">{removeError}</Alert> : removing ? <Typography variant="body2"><strong>{removing.display_name}</strong></Typography> : null}
      </ConfirmDialog>
    </Stack>
  );
}

function MethodDialog({ method, onClose, onSaved }: { method: PayMethod | null; onClose: () => void; onSaved: () => void }) {
  const { site } = useSiteAdmin();
  const toast = useToast();
  const saving = useSaving();
  const listed = useSiteQuery(site.id, "pay-providers", {}, async () => unwrap(await listPayProviders(site.id)));
  const providers = listed.data ?? FALLBACK_PROVIDERS;
  const [form, setForm] = useState<PayMethodInput>({
    provider: method?.provider ?? "CBE", flow: method?.flow ?? "OFFLINE", display_name: method?.display_name ?? "CBE Birr / mobile banking",
    description: method?.description ?? "", instructions: method?.instructions ?? "", account_name: method?.account_name ?? "",
    account_number: method?.account_number ?? "", is_active: method?.is_active ?? false, sort_order: method?.sort_order ?? 0,
  });
  const set = <K extends keyof PayMethodInput>(key: K, value: PayMethodInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const err = (key: string) => ({ error: Boolean(saving.errors[key]), helperText: saving.errors[key] });
  async function submit() {
    const saved = await saving.save(() => (method ? updatePayMethod(site.id, method.id, form) : createPayMethod(site.id, form)));
    if (saved) { toast.success(method ? "Payment method saved." : "Payment method added."); onSaved(); }
  }
  const offline = form.flow === "OFFLINE";
  return (
    <Dialog open onClose={saving.busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="pay-method-title">
      <DialogTitle id="pay-method-title">{method ? "Edit payment method" : "Add payment method"}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: "8px !important" }}>
        {saving.message ? <Alert severity="error">{saving.message}</Alert> : null}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
          <TextField select label="Provider" value={form.provider} onChange={(e) => {
            const provider = e.target.value as PayProvider;
            setForm((current) => ({
              ...current, provider, flow: providers.find((row) => row.code === provider)?.online ? "ONLINE" : "OFFLINE",
              display_name: current.display_name === defaultMethodName(current.provider, providers) ? defaultMethodName(provider, providers) : current.display_name,
            }));
          }} {...err("provider")}>
            {providers.some((row) => row.code === form.provider) ? null : <MenuItem value={form.provider}>{form.provider}</MenuItem>}
            {providers.map((row) => <MenuItem key={row.code} value={row.code}>{row.label}</MenuItem>)}
          </TextField>
          <TextField select label="How it works" value={form.flow} onChange={(e) => set("flow", e.target.value as PayFlow)} {...err("flow")}>
            <MenuItem value="ONLINE" disabled={!providers.find((row) => row.code === form.provider)?.online}>Online checkout (provider API)</MenuItem>
            <MenuItem value="OFFLINE">Transfer, verified by finance</MenuItem>
          </TextField>
        </Box>
        <TextField label="Name shown to customers" value={form.display_name} onChange={(e) => set("display_name", e.target.value)} required {...err("display_name")} />
        <TextField label="Short description" value={form.description} onChange={(e) => set("description", e.target.value)} helperText="Optional, e.g. Pay from the Telebirr app in seconds." />
        {offline ? (
          <>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
              <TextField label="Account name" value={form.account_name} onChange={(e) => set("account_name", e.target.value)} {...err("account_name")} />
              <TextField label="Account or merchant number" value={form.account_number} onChange={(e) => set("account_number", e.target.value)} {...err("account_number")} />
            </Box>
            <TextField label="Payment instructions" value={form.instructions} onChange={(e) => set("instructions", e.target.value)} multiline minRows={3} {...err("instructions")}
              placeholder="Pay from CBE Birr or CBE mobile banking. Keep the SMS with the transaction ID." />
          </>
        ) : (
          <Alert severity="info">
            {providers.find((row) => row.code === form.provider)?.label ?? form.provider} credentials are saved by a platform administrator in Settings → UoGPay. They are never stored on this method.
            {" "}The method can be turned on once those settings are complete.
          </Alert>
        )}
        <FormControlLabel control={<Switch checked={Boolean(form.is_active)} onChange={(e) => set("is_active", e.target.checked)} />} label="Offer this method to customers" />
        {saving.errors.is_active ? <Typography variant="body2" color="error">{saving.errors.is_active}</Typography> : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving.busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving.busy || !form.display_name.trim()}>{saving.busy ? "Saving…" : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}

