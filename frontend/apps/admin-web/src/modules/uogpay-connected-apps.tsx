"use client";

/**
 * External systems authorised to start UoGPay payments.
 * The API key and callback secret are shown only once.
 */
import { useEffect, useRef, useState } from "react";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  createUoGPayConnectedApp, deleteUoGPayConnectedApp, getUoGPayConnectedApps, rotateUoGPayConnectedAppKey, updateUoGPayConnectedApp,
  getPaymentCallbacks, retryPaymentCallback, type PaymentCallbacks,
  type UoGPayConnectedApp, type UoGPayConnectedAppList,
} from "@/app/modules/actions";

function fieldError(details: unknown, field: string): string {
  const value = details && typeof details === "object" ? (details as Record<string, unknown>)[field] : null;
  return Array.isArray(value) && typeof value[0] === "string" ? value[0] : "";
}

function formError(error: { message: string; details: unknown }): string {
  return fieldError(error.details, "service_ids") || fieldError(error.details, "name") || fieldError(error.details, "site")
    || fieldError(error.details, "callback_url") || fieldError(error.details, "return_url")
    || fieldError(error.details, "detail") || error.message;
}

function absoluteEndpoint(path: string): string {
  if (typeof window === "undefined" || path.startsWith("http")) return path;
  return `${window.location.origin}${path.startsWith("/") ? path : `/${path}`}`;
}

function handoffText(app: UoGPayConnectedApp): string {
  const lines = [
    `UoGPay integration for ${app.name}`,
    `Site: ${app.site_name}`,
    `App code: ${app.code}`,
    "",
    `Services: GET ${absoluteEndpoint(app.endpoints.services)}`,
    `Create payment: POST ${absoluteEndpoint(app.endpoints.create_payment)}`,
    `Payment status: GET ${absoluteEndpoint(app.endpoints.payment_status)}`,
    "",
    "Send the API key as Authorization: Bearer <API key>.",
    "Verify callbacks with HMAC-SHA256 of <timestamp>.<raw body> using the callback secret.",
    "The amount is taken from the UoGPay service price.",
    "Obtain credentials separately through a secure channel and store them on the server.",
  ];
  return lines.join("\n");
}

async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

type Scope = string[] | null;

function ServiceScope({ services, site, value, change }: {
  services: UoGPayConnectedAppList["services"]; site: number; value: Scope; change: (next: Scope) => void;
}) {
  const options = services.filter(row => row.site_id === site);
  return (
    <Box component="fieldset" sx={{ gridColumn: "1 / -1", minWidth: 0, border: 1, borderColor: "divider", borderRadius: 2 }}>
      <legend>Service permissions</legend>
      <FormControlLabel label="All eligible services, including future services"
        control={<Checkbox checked={value === null} onChange={(_, checked) => change(checked ? null : [])} />} />
      {value !== null && <>
        <Box sx={{ maxHeight: 220, overflowY: "auto", display: "grid" }}>
          {options.map(row => <FormControlLabel key={row.id} label={row.name + " (" + row.slug + ")"}
            control={<Checkbox checked={value.includes(row.id)} onChange={(_, checked) =>
              change(checked ? [...value, row.id] : value.filter(id => id !== row.id))} />} />)}
        </Box>
        {!value.length && <Typography variant="body2">No services selected. This key cannot create payments.</Typography>}
        {value.some(id => !options.some(row => row.id === id)) &&
          <Button onClick={() => change(value.filter(id => options.some(row => row.id === id)))}>Remove unavailable services</Button>}
      </>}
    </Box>
  );
}

function Activity({ app, refresh }: { app: UoGPayConnectedApp; refresh: () => Promise<void> }) {
  const [history, setHistory] = useState<PaymentCallbacks | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const expiry = Date.parse(app.key_expires_at);
  const days = Math.ceil((expiry - Date.now()) / 86400000);
  const metrics = app.metrics;

  async function loadPage(next: number, retry?: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (retry) {
        const result = await retryPaymentCallback(app.id, retry);
        if (!result.ok) { setError(result.error.message); return; }
        setNotice("Callback queued for " + retry);
      }
      const result = await getPaymentCallbacks(app.id, next);
      if (!result.ok) { setError(result.error.message); return; }
      setPage(next);
      setHistory(result.data);
      await refresh();
    } catch {
      setError("Cannot refresh callback status. Check the history before retrying.");
    } finally { setBusy(false); }
  }

  return <>
    <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
      <Chip size="small" label={app.sandbox ? "Sandbox" : "Production"} color={app.sandbox ? "warning" : "default"} />
      <Typography variant="body2">{app.service_ids == null ? "All eligible services" : app.service_ids.length + " services selected"}</Typography>
      {Number.isFinite(expiry) && <Typography variant="body2">Key expires {new Date(expiry).toLocaleString()}</Typography>}
    </Box>
    {days <= 30 && <Alert severity={days <= 0 ? "error" : "warning"}>
      {days <= 0 ? "API key expired." : "API key expires in " + days + " days."} Rotate the key and update the connected server.
    </Alert>}
    {metrics && <Box sx={{ bgcolor: "action.hover", borderRadius: 2, p: 1.5 }}>
      <Typography variant="caption">Payments created in the last 30 days</Typography>
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit,minmax(115px,1fr))" }}>
        {Object.entries({ Payments: metrics.volume, Paid: metrics.paid, Failed: metrics.failed, "Callbacks delivered": metrics.delivered })
          .map(([label, count]) => <Box key={label}><Typography fontWeight={700}>{count}</Typography><Typography variant="body2">{label}</Typography></Box>)}
      </Box>
      {metrics.outstanding > 0 && <Typography color="error" variant="body2">Unresolved callbacks across all dates: {metrics.outstanding}</Typography>}
    </Box>}
    <Box><Button disabled={busy} onClick={() => history ? setHistory(null) : void loadPage(1)}>
      {history ? "Hide callback history" : "Callback history"}
    </Button></Box>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    {history && <>
      {!history.results.length && <Typography>No callback activity yet.</Typography>}
      {history.results.map(row => <Box key={row.merchant_reference} sx={{ borderTop: 1, borderColor: "divider", py: 1, overflowWrap: "anywhere" }}>
        <Typography fontWeight={600}>{row.merchant_reference} / {row.status}</Typography>
        <Typography variant="body2">Callback {row.callback_state} / Attempts this cycle: {row.callback_attempts}</Typography>
        {row.callback_error && <Typography color="error" variant="body2">{row.callback_error}</Typography>}
        <Box component="details"><summary>Delivery timeline</summary>
          {row.events.map((event, index) => <Typography variant="body2" key={index}>{new Date(event.created_at).toLocaleString()} / {event.kind}</Typography>)}
        </Box>
        {row.callback_state === "FAILED" && <Button disabled={busy || !app.is_active || !app.callback_url}
          onClick={() => void loadPage(page, row.merchant_reference)}>Retry callback for {row.merchant_reference}</Button>}
      </Box>)}
      <Box>
        <Button disabled={busy || page === 1} onClick={() => void loadPage(page - 1)}>Previous</Button>
        <Button disabled={busy} onClick={() => void loadPage(page)}>Refresh history</Button>
        <Button disabled={busy || !history.has_more} onClick={() => void loadPage(page + 1)}>Next</Button>
      </Box>
    </>}
  </>;
}

export function UoGPayConnectedApps() {
  const [data, setData] = useState<UoGPayConnectedAppList | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [sandbox, setSandbox] = useState<boolean | undefined>();
  const [scope, setScope] = useState<Scope>([]);
  const [editScope, setEditScope] = useState<Scope>([]);
  const [site, setSite] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [returnUrl, setReturnUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [revealed, setRevealed] = useState<UoGPayConnectedApp | null>(null);
  const [editing, setEditing] = useState<UoGPayConnectedApp | null>(null);
  const [editName, setEditName] = useState("");
  const [rotation, setRotation] = useState<{ app: UoGPayConnectedApp; credential: "api_key" | "callback_secret" } | null>(null);
  const [editCallback, setEditCallback] = useState("");
  const [editReturn, setEditReturn] = useState("");
  const [removing, setRemoving] = useState<UoGPayConnectedApp | null>(null);
  const [removeError, setRemoveError] = useState("");
  const [removingBusy, setRemovingBusy] = useState(false);
  const removingLock = useRef(false);
  const [handoffNote, setHandoffNote] = useState("");

  const load = async () => {
    const result = await getUoGPayConnectedApps();
    if (!result.ok) { setError(result.error.message); return; }
    setData(result.data);
    setError("");
  };

  useEffect(() => { void load(); }, []);

  const create = async () => {
    setSaving(true);
    const result = await createUoGPayConnectedApp({
      name, sandbox: sandbox ?? data?.sandbox, service_ids: scope, site: Number(site), callback_url: callbackUrl, return_url: returnUrl,
    });
    setSaving(false);
    if (!result.ok) {
      setError(formError(result.error));
      return;
    }
    setHandoffNote("");
    setRevealed(result.data);
    setName(""); setScope([]); setSandbox(undefined); setCallbackUrl(""); setReturnUrl("");
    await load();
  };

  const startEdit = (app: UoGPayConnectedApp) => {
    setEditing(app);
    setEditScope(app.service_ids ?? null);
    setEditName(app.name);
    setEditCallback(app.callback_url);
    setEditReturn(app.return_url);
    setError("");
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    const result = await updateUoGPayConnectedApp(editing.id, {
      name: editName, site: editing.site, service_ids: editScope, callback_url: editCallback, return_url: editReturn,
    });
    setSaving(false);
    if (!result.ok) {
      setError(formError(result.error));
      return;
    }
    setEditing(null);
    await load();
  };

  const toggle = async (app: UoGPayConnectedApp) => {
    const result = await updateUoGPayConnectedApp(app.id, { is_active: !app.is_active });
    if (!result.ok) { setError(result.error.message); return; }
    await load();
  };

  const rotate = async () => {
    if (!rotation || saving) return;
    setSaving(true);
    const result = await rotateUoGPayConnectedAppKey(rotation.app.id, rotation.credential);
    setSaving(false);
    setRotation(null);
    if (!result.ok) { setError(result.error.message); return; }
    setHandoffNote("");
    setRevealed(result.data);
    await load();
  };

  const copyHandoff = async (value: string, note: string) => {
    try {
      await copyText(value);
      setHandoffNote(note);
    } catch {
      setHandoffNote("Copy failed. Select the values and copy them manually.");
    }
  };

  const shareHandoff = async () => {
    if (!revealed) return;
    const text = handoffText(revealed);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `UoGPay integration for ${revealed.name}`, text });
        setHandoffNote("Integration details shared.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copyHandoff(text, "Integration details copied. Paste them to the requesting administrator.");
  };

  const remove = async () => {
    if (!removing || removingLock.current) return;
    removingLock.current = true;
    setRemovingBusy(true);
    const result = await deleteUoGPayConnectedApp(removing.id);
    removingLock.current = false;
    setRemovingBusy(false);
    if (!result.ok) {
      setRemoveError(formError(result.error));
      return;
    }
    if (revealed?.id === removing.id) setRevealed(null);
    if (editing?.id === removing.id) setEditing(null);
    setRemoving(null);
    setRemoveError("");
    await load();
  };

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, p: { xs: 2, sm: 3 }, display: "grid", gap: 2 }}>
      <Box>
        <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 700 }}>Connected systems</Typography>
        <Typography variant="body2" color="text.secondary">
          Authorise an external system to start a UoGPay payment and receive the signed result.
          Customers can still pay directly on UoGPay. The amount is taken from the UoGPay service price.
          The API key and callback secret are shown once and must be stored securely.
        </Typography>
      </Box>
      {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}
      {revealed?.api_key || revealed?.callback_secret ? (
        <Alert severity="warning" onClose={() => { setRevealed(null); setHandoffNote(""); }} sx={{ overflowWrap: "anywhere" }}>
          <strong>{revealed.name} / {revealed.site_name}</strong>
          <Typography variant="body2" sx={{ mt: 0.5 }}>These values are shown once. Save each credential in a secure vault. Copy integration details and Share include setup instructions only.</Typography>
          {revealed.api_key ? (
            <Box sx={{ mt: 1, display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
              <Box sx={{ fontFamily: "monospace", wordBreak: "break-all", flex: "1 1 240px" }}>API key: {revealed.api_key}</Box>
              <Button size="small" onClick={() => void copyHandoff(revealed.api_key || "", "API key copied.")}>Copy API key</Button>
            </Box>
          ) : null}
          {revealed.callback_secret ? (
            <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
              <Box sx={{ fontFamily: "monospace", wordBreak: "break-all", flex: "1 1 240px" }}>Callback secret: {revealed.callback_secret}</Box>
              <Button size="small" onClick={() => void copyHandoff(revealed.callback_secret || "", "Callback secret copied.")}>Copy callback secret</Button>
            </Box>
          ) : null}
          <Box sx={{ mt: 1 }}>App code: {revealed.code}</Box>
          <Box>Create payment: POST {revealed.endpoints.create_payment}</Box>
          <Box>Payment status: GET {revealed.endpoints.payment_status}</Box>
          <Box>Services: GET {revealed.endpoints.services}</Box>
          <Box>Send the API key as Authorization: Bearer, or as the X-UoGPay-App-Key header.</Box>
          <Box sx={{ display: "flex", gap: 1, mt: 1.5, flexWrap: "wrap" }}>
            <Button size="small" variant="outlined" onClick={() => void copyHandoff(handoffText(revealed), "Integration details copied.")}>Copy integration details</Button>
            <Button size="small" variant="contained" onClick={() => void shareHandoff()}>Share</Button>
          </Box>
          {handoffNote ? <Typography role="status" variant="body2" sx={{ mt: 1 }}>{handoffNote}</Typography> : null}
        </Alert>
      ) : null}
      {!data ? <Typography color="text.secondary">Loading connected systems…</Typography> : null}
      {data?.sites.length === 0 ? <Alert severity="info">Create a Site before connecting another system.</Alert> : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" } }}>
        <TextField label="Application name" value={name} onChange={(event) => setName(event.target.value)} />
        <TextField select label="UoGPay site" value={site} onChange={(event) => { setSite(event.target.value); setScope([]); }} helperText="Charges use the services and prices configured for this site.">
          {(data?.sites ?? []).map((row) => <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>)}
        </TextField>
        <TextField select label="Environment" value={(sandbox ?? data?.sandbox) ? "test" : "production"}
          onChange={event => setSandbox(event.target.value === "test")}
          helperText="Fixed at registration. Keys expire after 180 days.">
          <MenuItem value="test">Sandbox</MenuItem>
          <MenuItem value="production">Production</MenuItem>
        </TextField>
        {sandbox !== undefined && sandbox !== data?.sandbox && <Alert severity="info">This key can start payments only when the platform is in the matching mode.</Alert>}
        {site && <ServiceScope site={Number(site)} services={data?.services ?? []} value={scope} change={setScope} />}
        <TextField label="Callback URL" value={callbackUrl} onChange={(event) => setCallbackUrl(event.target.value)}
          placeholder="https://" helperText="UoGPay sends the signed payment result to this address." />
        <TextField label="Return URL" value={returnUrl} onChange={(event) => setReturnUrl(event.target.value)}
          placeholder="https://" helperText="Customers are returned to this address after payment." />
      </Box>
      <Box>
        <Button variant="contained" disabled={saving || !name.trim() || !site || scope?.length === 0} onClick={() => void create()}>
          {saving ? "Saving…" : "Add connected system"}
        </Button>
      </Box>
      {(data?.results ?? []).map((app) => (
        <Box key={app.id} sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 2, display: "grid", gap: 0.5 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Typography sx={{ fontWeight: 700 }}>{app.name}</Typography>
            <Chip size="small" label={app.is_active ? "Active" : "Disabled"} color={app.is_active ? "success" : "default"} />
            <Chip size="small" variant="outlined" label={app.code} />
          </Box>
          <Typography variant="body2" color="text.secondary">{app.site_name} · key {app.api_key_prefix}…</Typography>
          <Activity app={app} refresh={load} />
          <Typography variant="body2">Callback: {app.callback_url || "Not set"}</Typography>
          <Box component="details" sx={{ overflowWrap: "anywhere", "& summary": { cursor: "pointer" } }}>
            <summary>Integration instructions</summary>
            <Typography variant="body2">Use the API key on your server only. Send Authorization: Bearer &lt;API key&gt; with each request.</Typography>
            <Box component="code" display="block">GET {app.endpoints.services}</Box>
            <Box component="code" display="block">POST {app.endpoints.create_payment}</Box>
            <Box component="code" display="block">GET {app.endpoints.payment_status}</Box>
            <Typography variant="body2">Reuse the same idempotency key when retrying a payment. Verify the signed callback or check status before providing the service.</Typography>
          </Box>
          <Typography variant="body2">Return: {app.return_url || "Not set"}</Typography>
          {editing?.id === app.id ? (
            <Box sx={{ display: "grid", gap: 2, mt: 1, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" } }}>
              <TextField label="Application name" value={editName} onChange={(event) => setEditName(event.target.value)} inputProps={{ "aria-label": `Edit application name for ${app.name}` }} />
              <TextField label="UoGPay site" value={app.site_name} disabled helperText="Register a separate system to use another Site." />
              <ServiceScope site={app.site} services={data?.services ?? []} value={editScope} change={setEditScope} />
              <TextField label="Callback URL" value={editCallback} onChange={(event) => setEditCallback(event.target.value)} inputProps={{ "aria-label": `Edit callback URL for ${app.name}` }} />
              <TextField label="Return URL" value={editReturn} onChange={(event) => setEditReturn(event.target.value)} inputProps={{ "aria-label": `Edit return URL for ${app.name}` }} />
              <Box sx={{ display: "flex", gap: 1 }}>
                <Button variant="contained" disabled={saving || !editName.trim()} onClick={() => void saveEdit()}>Save changes</Button>
                <Button onClick={() => setEditing(null)}>Cancel</Button>
              </Box>
            </Box>
          ) : (
            <Box sx={{ display: "flex", gap: 1, mt: 1, flexWrap: "wrap" }}>
              <Button size="small" onClick={() => startEdit(app)}>Edit</Button>
              <Button size="small" onClick={() => void toggle(app)}>{app.is_active ? "Disable" : "Enable"}</Button>
              <Button size="small" disabled={saving} onClick={() => setRotation({ app, credential: "api_key" })}>Rotate API key</Button>
              <Button size="small" disabled={saving} onClick={() => setRotation({ app, credential: "callback_secret" })}>Rotate callback secret</Button>
              <Button size="small" color="error" onClick={() => { setRemoveError(""); setRemoving(app); }}>Delete</Button>
            </Box>
          )}
        </Box>
      ))}
      <Dialog open={Boolean(rotation)} onClose={() => !saving && setRotation(null)} aria-labelledby="pay-rotate">
        <DialogTitle id="pay-rotate">Replace {rotation?.credential === "api_key" ? "API key" : "callback secret"}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {rotation?.app.name} will need the new credential immediately.
            {rotation?.credential === "api_key" ? " The current API key will stop working." : " Future callbacks will use the new signature secret."}
            {" "}Save the replacement when it appears. It will be shown once.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setRotation(null)}>Cancel</Button>
          <Button disabled={saving} variant="contained" onClick={() => void rotate()}>Replace credential</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={removing !== null} onClose={() => { if (!removingBusy) setRemoving(null); }} aria-labelledby="uogpay-connected-delete">
        <DialogTitle id="uogpay-connected-delete">Delete this connected system?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {removing ? `${removing.name} will no longer be able to start payments. A system with payments on record cannot be deleted.` : ""}
          </DialogContentText>
          {removeError ? <Alert severity="error" sx={{ mt: 2 }}>{removeError}</Alert> : null}
        </DialogContent>
        <DialogActions>
          <Button disabled={removingBusy} onClick={() => setRemoving(null)}>Cancel</Button>
          <Button disabled={removingBusy} color="error" variant="contained" onClick={() => void remove()}>{removingBusy ? "Deleting…" : "Delete"}</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
