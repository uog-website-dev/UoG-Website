"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { PageHeader } from "@/page-header";
import { normalizeAdminPathname } from "@/navigation";
import { normalizeApiError } from "@/organizations/contract";
import {
  createGebeyaCategory, createGebeyaProduct, deleteGebeyaCategory, deleteGebeyaProduct, gebeyaOrderAction, getGebeyaOrder, getGebeyaOverview,
  getGebeyaReport, getGebeyaSettings, listGebeyaCategories, listGebeyaOrders, listGebeyaProducts, updateGebeyaCategory, updateGebeyaProduct,
  updateGebeyaSettings, type GebeyaCategory, type GebeyaKind, type GebeyaOrder, type GebeyaProduct, type GebeyaSettings, type GebeyaVariant,
} from "@/app/sites/gebeya-actions";
import { GEBEYA_NAV_ITEMS, gebeyaAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";

const KINDS: GebeyaKind[] = ["APPAREL", "MERCHANDISE", "IMAGE", "VIDEO", "PUBLICATION", "OTHER"];

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function useGebeyaAccess() {
  const { permissions } = useSiteAdmin();
  const admin = permissions.includes("sites.update");
  return {
    manage: admin || permissions.includes("gebeya.manage"),
    fulfill: admin || permissions.includes("gebeya.fulfill"),
  };
}

function GebeyaNav({ title, description }: { title: string; description?: string }) {
  const { site } = useSiteAdmin();
  const path = normalizeAdminPathname(usePathname());
  return (
    <PageHeader title={title} description={description}>
      <Box component="nav" aria-label="UoGGebeya" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {GEBEYA_NAV_ITEMS.map((item) => {
          const href = gebeyaAdminHref(site.id, item.suffix);
          const active = item.suffix ? path === href || path.startsWith(`${href}/`) : path === href || path === `${href}/`;
          return <Button key={item.key} component={Link} href={href} size="small" variant={active ? "contained" : "outlined"}>{item.label}</Button>;
        })}
      </Box>
    </PageHeader>
  );
}

function message(error: unknown) {
  return normalizeApiError(error).message;
}

export function SiteGebeyaOverview() {
  const { site } = useSiteAdmin();
  const [data, setData] = useState<Awaited<ReturnType<typeof getGebeyaOverview>> | null>(null);
  useEffect(() => { void getGebeyaOverview(site.id).then(setData); }, [site.id]);
  const overview = data?.ok ? data.data : null;
  return (
    <Stack spacing={3}>
      <GebeyaNav title="UoGGebeya" description="University products for students, staff and the community." />
      {data && !data.ok ? <Alert severity="error">{message(data.error)}</Alert> : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
        {[
          ["Published products", overview?.published ?? "—"],
          ["Open orders", overview?.open_orders ?? "—"],
          ["Awaiting verification", overview?.awaiting ?? "—"],
          ["Paid orders", overview?.paid_orders ?? "—"],
          ["Paid revenue", overview ? `${overview.currency} ${overview.revenue}` : "—"],
          ["Catalogue", overview?.products ?? "—"],
        ].map(([label, value]) => (
          <Paper key={label} variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
            <Typography variant="body2" color="text.secondary">{label}</Typography>
            <Typography sx={{ fontWeight: 800, fontSize: 26 }}>{value}</Typography>
          </Paper>
        ))}
      </Box>
    </Stack>
  );
}

export function SiteGebeyaCategories() {
  const { site } = useSiteAdmin();
  const access = useGebeyaAccess();
  const [rows, setRows] = useState<GebeyaCategory[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  async function reload() {
    const result = await listGebeyaCategories(site.id);
    if (result.ok) setRows(result.data); else setError(message(result.error));
  }
  useEffect(() => { void reload(); }, [site.id]);
  return (
    <Stack spacing={3}>
      <GebeyaNav title="Categories" description="Group shirts, scarves, images, videos and other university products." />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {access.manage ? (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
          <TextField label="Category name" value={name} onChange={(event) => setName(event.target.value)} size="small" />
          <Button variant="contained" onClick={async () => {
            const result = await createGebeyaCategory(site.id, { name });
            if (!result.ok) setError(message(result.error)); else { setName(""); setError(""); void reload(); }
          }}>Add category</Button>
        </Stack>
      ) : <Alert severity="info">You can review categories. Product managers and shop administrators can change them.</Alert>}
      {rows.map((row) => (
        <Paper key={row.id} variant="outlined" sx={{ p: 2, display: "flex", flexWrap: "wrap", overflowWrap: "anywhere", justifyContent: "space-between", gap: 2, alignItems: "center" }}>
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{row.name}</Typography>
            <Typography variant="body2" color="text.secondary">{row.product_count} products · {row.is_active ? "Active" : "Hidden"}</Typography>
          </Box>
          {access.manage ? (
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
              <Button size="small" onClick={async () => { unwrap(await updateGebeyaCategory(site.id, row.id, { is_active: !row.is_active })); void reload(); }}>{row.is_active ? "Hide" : "Show"}</Button>
              <Button size="small" color="error" onClick={async () => {
                const result = await deleteGebeyaCategory(site.id, row.id);
                if (!result.ok) setError(message(result.error)); else void reload();
              }}>Delete</Button>
            </Stack>
          ) : null}
        </Paper>
      ))}
    </Stack>
  );
}

const emptyProduct = {
  category: "", name: "", kind: "MERCHANDISE" as GebeyaKind, summary: "", description: "", price: "", preview_image_url: "", preview_video_url: "",
  download_url: "", gallery: "", stock: "0", status: "DRAFT", track_stock: true, is_featured: false, variants: [] as GebeyaVariant[],
};

export function SiteGebeyaProducts() {
  const { site } = useSiteAdmin();
  const access = useGebeyaAccess();
  const [rows, setRows] = useState<GebeyaProduct[]>([]);
  const [categories, setCategories] = useState<GebeyaCategory[]>([]);
  const [form, setForm] = useState(emptyProduct);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function reload() {
    const [products, cats] = await Promise.all([listGebeyaProducts(site.id), listGebeyaCategories(site.id)]);
    if (products.ok) setRows(products.data); else setError(message(products.error));
    if (cats.ok) setCategories(cats.data);
  }
  useEffect(() => { void reload(); }, [site.id]);
  function edit(row: GebeyaProduct) {
    setEditing(row.id);
    setForm({
      category: row.category.id, name: row.name, kind: row.kind, summary: row.summary, description: row.description, price: row.price,
      preview_image_url: row.preview_image_url, preview_video_url: row.preview_video_url, download_url: row.download_url, gallery: (row.gallery ?? []).join("\n"), stock: String(row.stock),
      status: row.status, track_stock: row.track_stock, is_featured: row.is_featured,
      variants: row.variants.map((item) => ({ ...item, color: item.color ?? "", size: item.size ?? "", image_url: item.image_url ?? "", price: item.price_override ?? "", sku: item.sku ?? "" })),
    });
  }
  async function save() {
    const payload = {
      ...form, stock: Number(form.stock || 0),
      expected_stock: editing ? Object.fromEntries(rows.filter(row => row.id === editing).flatMap(row => [
        ["product", row.stock], ...row.variants.map(v => [v.id, v.stock]),
      ])) : undefined,
      gallery: form.gallery.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
      variants: form.variants.map((item, index) => ({ id: item.id, name: item.name, color: item.color, size: item.size, image_url: item.image_url, sku: item.sku, price: item.price || null, stock: Number(item.stock || 0), is_active: item.is_active, sort_order: index })),
    };
    const result = editing ? await updateGebeyaProduct(site.id, editing, payload) : await createGebeyaProduct(site.id, payload);
    if (!result.ok) setError(message(result.error));
    else { setEditing(null); setForm(emptyProduct); setError(""); void reload(); }
  }
  return (
    <Stack spacing={3}>
      <GebeyaNav title="Products" description="Publish university products with a price, preview image or video, and optional sizes." />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {access.manage ? (
        <Paper variant="outlined" sx={{ p: 2.5, display: "grid", gap: 1.5 }}>
          <Typography sx={{ fontWeight: 800 }}>{editing ? "Edit product" : "Add product"}</Typography>
          <TextField select label="Category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
            {categories.map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
          </TextField>
          <TextField label="Name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <TextField select label="Kind" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as GebeyaKind })}>
            {KINDS.map((kind) => <MenuItem key={kind} value={kind}>{kind}</MenuItem>)}
          </TextField>
          <TextField label="Price" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
          <TextField label="Summary" value={form.summary} onChange={(event) => setForm({ ...form, summary: event.target.value })} />
          <TextField label="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} multiline minRows={3} />
          <TextField label="Preview image URL" value={form.preview_image_url} onChange={(event) => setForm({ ...form, preview_image_url: event.target.value })} />
          <TextField label="Gallery image URLs" value={form.gallery} onChange={(event) => setForm({ ...form, gallery: event.target.value })} multiline minRows={2} helperText="One preview link per line, up to 8." />
          <TextField label="Preview video URL" value={form.preview_video_url} onChange={(event) => setForm({ ...form, preview_video_url: event.target.value })} />
          <TextField label="Download URL after payment" value={form.download_url} onChange={(event) => setForm({ ...form, download_url: event.target.value })} helperText={rows.find(row => row.id === editing)?.private_file
            ? "Private file attached. Leave blank to keep it. A URL replaces it for future orders."
            : "An external URL may be shared. Use a private shop file for paid content."} />
          <TextField label="Stock" value={form.stock} onChange={(event) => setForm({ ...form, stock: event.target.value })} />
          <TextField select label="Status" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            {["DRAFT", "PUBLISHED", "ARCHIVED"].map((status) => <MenuItem key={status} value={status}>{status}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Checkbox checked={form.track_stock} onChange={(event) => setForm({ ...form, track_stock: event.target.checked })} />} label="Track stock" />
          <FormControlLabel control={<Checkbox checked={form.is_featured} onChange={(event) => setForm({ ...form, is_featured: event.target.checked })} />} label="Feature on the shop home" />
          {form.variants.map((variant, index) => (
            <Stack key={index} direction={{ xs: "column", sm: "row" }} spacing={1}>
              <TextField label="Colour" value={variant.color} onChange={(event) => setForm({ ...form, variants: form.variants.map((row, rowIndex) => rowIndex === index ? { ...row, color: event.target.value } : row) })} />
              <TextField label="Size" value={variant.size} onChange={(event) => setForm({ ...form, variants: form.variants.map((row, rowIndex) => rowIndex === index ? { ...row, size: event.target.value } : row) })} />
              <TextField label="Option name" value={variant.name} onChange={(event) => setForm({ ...form, variants: form.variants.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row) })} helperText="Leave blank to use colour and size." />
              <TextField label="Option image URL" value={variant.image_url} onChange={(event) => setForm({ ...form, variants: form.variants.map((row, rowIndex) => rowIndex === index ? { ...row, image_url: event.target.value } : row) })} />
              <FormControlLabel label="Available for sale" control={<Checkbox checked={variant.is_active}
                onChange={event => setForm({ ...form, variants: form.variants.map((v, i) => i === index ? { ...v, is_active: event.target.checked } : v) })} />} />
              <TextField label="Option stock" value={String(variant.stock)} onChange={(event) => setForm({ ...form, variants: form.variants.map((row, rowIndex) => rowIndex === index ? { ...row, stock: Number(event.target.value || 0) } : row) })} />
              <Button onClick={() => setForm({ ...form, variants: form.variants.filter((_, rowIndex) => rowIndex !== index) })}>Remove</Button>
            </Stack>
          ))}
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            <Button onClick={() => setForm({ ...form, variants: [...form.variants, { name: "", color: "", size: "", image_url: "", sku: "", price: "", stock: 0, is_active: true, sort_order: form.variants.length }] })}>Add colour or size</Button>
            <Button variant="contained" onClick={() => void save()}>{editing ? "Save product" : "Create product"}</Button>
            {editing ? <Button onClick={() => { setEditing(null); setForm(emptyProduct); }}>Cancel</Button> : null}
          </Stack>
        </Paper>
      ) : <Alert severity="info">You can review the catalogue. Product managers and shop administrators can publish products.</Alert>}
      {rows.map((row) => (
        <Paper key={row.id} variant="outlined" sx={{ p: 2, display: "flex", flexWrap: "wrap", overflowWrap: "anywhere", justifyContent: "space-between", gap: 2 }}>
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{row.name}</Typography>
            {row.track_stock && (row.variants.length ? row.variants.filter(v => v.is_active) : [row]).map(v =>
              <Typography key={v.id} variant="body2" color={v.stock <= 5 ? "warning.main" : "text.secondary"}>
                {"kind" in v ? "Available" : v.name} ? {v.stock === 0 ? "Sold out" : v.stock <= 5 ? `Only ${v.stock} left` : `${v.stock} in stock`}
              </Typography>)}
            <Typography variant="body2" color="text.secondary">{row.category.name} · {row.kind_label} · {row.price} · {row.status}</Typography>
          </Box>
          {access.manage ? (
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
              <Button size="small" onClick={() => edit(row)}>Edit</Button>
              <Button size="small" color="error" onClick={async () => { if (!window.confirm(`Remove ${row.name} from the shop?`)) return;
                const result = await deleteGebeyaProduct(site.id, row.id);
                if (!result.ok) setError(message(result.error)); else void reload(); }}>Remove</Button>
            </Stack>
          ) : null}
        </Paper>
      ))}
    </Stack>
  );
}

export function SiteGebeyaOrders({ orderId }: { orderId?: string }) {
  const { site } = useSiteAdmin();
  const access = useGebeyaAccess();
  const [rows, setRows] = useState<GebeyaOrder[]>([]);
  const [order, setOrder] = useState<GebeyaOrder | null>(null);
  const [error, setError] = useState("");
  async function reload() {
    if (orderId) {
      const result = await getGebeyaOrder(site.id, orderId);
      if (result.ok) setOrder(result.data); else setError(message(result.error));
      return;
    }
    const result = await listGebeyaOrders(site.id);
    if (result.ok) setRows(result.data.results); else setError(message(result.error));
  }
  useEffect(() => { void reload(); }, [site.id, orderId]);
  const [refund, setRefund] = useState("");
  const [saving, setSaving] = useState(false);
  async function act(action: "verify" | "ready" | "fulfill" | "cancel" | "refund") {
    if (!order) return;
    if (saving) return;
    if (action === "cancel" && !window.confirm("Cancel this order and release its stock?")) return;
    if (action === "refund" && !window.confirm("Confirm the customer was already refunded outside the shop? This does not send funds.")) return;
    setSaving(true);
    const result = await gebeyaOrderAction(site.id, order.id, action, refund.trim()).finally(() => setSaving(false));
    if (!result.ok) setError(message(result.error)); else { setOrder(result.data); setError(""); }
  }
  if (orderId) {
    return (
      <Stack spacing={2}>
        <GebeyaNav title={order ? `Order ${order.reference}` : "Order"} />
        {error ? <Alert severity="error">{error}</Alert> : null}
        {order ? (
          <Paper variant="outlined" sx={{ p: 2.5, display: "grid", gap: 1 }}>
            <Typography>{order.customer_name} · {order.customer_phone || order.customer_email}</Typography>
            <Typography>{order.status_label} · {order.fulfillment} · {order.currency} {order.total}</Typography>
            {order.payment ? <Typography>UoGPay {order.payment.merchant_reference} · {order.payment.status} · {order.payment.method}{order.payment.receipt_number ? ` · ${order.payment.receipt_number}` : ""}</Typography> : null}
            {order.submitted_reference ? <Typography>Transfer reference: {order.submitted_reference}</Typography> : null}
            {order.pickup_code ? <Typography>Pickup code: {order.pickup_code}</Typography> : null}
            {order.items.map((item) => <Typography key={item.product_name + item.variant_name}>{item.product_name} {item.variant_name} × {item.quantity} · {item.line_total}</Typography>)}
            {access.fulfill ? (
              <Stack direction="row" spacing={1} flexWrap="wrap">
                {order.status === "REVIEW" && <Alert severity="warning">Payment requires reconciliation. Check the settlement with Finance before recording a refund.</Alert>}
                {order.payment?.is_test && <Alert severity="info">Test payment ? No goods will be released.</Alert>}
                {["PENDING", "AWAITING_VERIFICATION"].includes(order.status) && <>
                  {!order.payment && (order.fulfillment !== "TRANSFER" || order.submitted_reference) &&
                    <Button disabled={saving} variant="contained" onClick={() => void act("verify")}>Confirm payment</Button>}
                  <Button disabled={saving} color="error" onClick={() => void act("cancel")}>Cancel order</Button>
                </>}
                {!order.payment?.is_test && ["PAID", "READY", "REVIEW"].includes(order.status) && <>
                  {order.status === "PAID" && order.fulfillment !== "DIGITAL" && <Button disabled={saving} onClick={() => void act("ready")}>Ready for collection</Button>}
                  {order.status !== "REVIEW" && <Button variant="contained" disabled={saving} onClick={() => void act("fulfill")}>Complete order</Button>}
                  <Box component="details" sx={{ width: "100%", pt: 2 }}>
                    <summary>Record an external refund</summary>
                    <Stack spacing={1} sx={{ mt: 2 }}>
                      <TextField label="Completed refund reference" value={refund} onChange={e => setRefund(e.target.value)} helperText="Refund the customer through Finance first. This only records the result." />
                      <Button color="error" disabled={saving || refund.trim().length < 4} onClick={() => void act("refund")}>Record refund and release stock</Button>
                    </Stack>
                  </Box>
                </>}
              </Stack>
            ) : <Alert severity="info">Order fulfillment is limited to shop administrators.</Alert>}
          </Paper>
        ) : null}
      </Stack>
    );
  }
  return (
    <Stack spacing={2}>
      <GebeyaNav title="Orders" description="Customer orders, transfer references and fulfillment." />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {rows.map((row) => (
        <Paper key={row.id} variant="outlined" component={Link} href={gebeyaAdminHref(site.id, `/orders/${row.id}`)}
          sx={{ p: 2, display: "block", color: "inherit", textDecoration: "none", overflowWrap: "anywhere",
            "&:hover": { bgcolor: "action.hover" }, "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 } }}>
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{row.reference}</Typography>
            <Typography variant="body2">{row.customer_name} · {row.status_label} · {row.currency} {row.total}</Typography>
          </Box>
        </Paper>
      ))}
    </Stack>
  );
}

export function SiteGebeyaReports() {
  const { site } = useSiteAdmin();
  const [report, setReport] = useState<Awaited<ReturnType<typeof getGebeyaReport>> | null>(null);
  useEffect(() => { void getGebeyaReport(site.id).then(setReport); }, [site.id]);
  const data = report?.ok ? report.data : null;
  return (
    <Stack spacing={2}>
      <GebeyaNav title="Reports" description="Paid shop sales by product. Auditors can review these figures." />
      {report && !report.ok ? <Alert severity="error">{message(report.error)}</Alert> : null}
      <Typography>Orders: {data?.orders ?? "—"} · Paid: {data?.paid_orders ?? "—"} · Revenue: {data ? `${data.currency} ${data.revenue}` : "—"}</Typography>
      {(data?.products ?? []).map((row) => <Typography key={row.name}>{row.name}: {row.quantity} sold · {row.revenue}</Typography>)}
    </Stack>
  );
}

export function SiteGebeyaSettings() {
  const { site } = useSiteAdmin();
  const access = useGebeyaAccess();
  const [form, setForm] = useState<GebeyaSettings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { void getGebeyaSettings(site.id).then((result) => { if (result.ok) setForm(result.data); else setError(message(result.error)); }); }, [site.id]);
  if (!form) return <Stack spacing={2}><GebeyaNav title="Settings" />{error ? <Alert severity="error">{error}</Alert> : null}</Stack>;
  const field = (key: keyof GebeyaSettings, label: string, extra?: ReactNode) => (
    <TextField label={label} value={String(form[key] ?? "")} disabled={!access.manage} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
  );
  return (
    <Stack spacing={2}>
      <GebeyaNav title="Settings" description="Shop name, campus pickup and bank transfer details shown at checkout." />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {saved ? <Alert severity="success">Settings saved.</Alert> : null}
      {field("store_name", "Store name")}
      {field("tagline", "Tagline")}
      <TextField label="Currency" value="Ethiopian birr (ETB)" disabled />
      <FormControlLabel control={<Checkbox checked={form.pickup_enabled} disabled={!access.manage} onChange={(event) => setForm({ ...form, pickup_enabled: event.target.checked })} />} label="Campus pickup" />
      {field("pickup_instructions", "Pickup instructions")}
      <FormControlLabel control={<Checkbox checked={form.transfer_enabled} disabled={!access.manage} onChange={(event) => setForm({ ...form, transfer_enabled: event.target.checked })} />} label="Bank transfer" />
      {field("transfer_account_name", "Account name")}
      {field("transfer_account_number", "Account number")}
      {field("transfer_instructions", "Transfer instructions")}
      {field("contact_email", "Contact email")}
      {field("contact_phone", "Contact phone")}
      {access.manage ? <Button variant="contained" onClick={async () => {
        const result = await updateGebeyaSettings(site.id, { ...form, currency: "ETB" });
        if (!result.ok) setError(message(result.error)); else { setForm(result.data); setSaved(true); setError(""); }
      }}>Save settings</Button> : <Alert severity="info">Settings are read-only for this role.</Alert>}
    </Stack>
  );
}
