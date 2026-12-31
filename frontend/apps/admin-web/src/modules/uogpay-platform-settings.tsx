"use client";

/**
 * UoGPay platform settings: how UoGPay runs on every Site (live payments,
 * test mode or bank transfers only) and the payment-gateway credentials.
 * Telebirr and Chapa have their own sections; every other installed gateway
 * is rendered from the field list the server describes.
 * Sites cannot turn UoGPay on until these are saved. Secret values are never
 * sent back from the server; the form only shows whether each one is set.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import { ConfirmDialog } from "@uog/ui";

import {
  getUoGPayPlatformSettings, saveUoGPayPlatformSettings, testUoGPayPlatformConnection,
  type UoGPayGateway, type UoGPayMode, type UoGPayPlatformSettings, type UoGPayPlatformSettingsInput,
} from "@/app/modules/actions";
import { StatusChip } from "@/admin/list-table";
import { UoGPayConnectedApps } from "@/modules/uogpay-connected-apps";

const MODES: { value: UoGPayMode; title: string; text: string; chip: string; tone: "success" | "warning" | "info" }[] = [
  { value: "LIVE", title: "Live", chip: "Live", tone: "success",
    text: "Real online payments through the gateways set up below. Bank transfer methods also work." },
  { value: "MOCK", title: "Test mode", chip: "Test mode", tone: "warning",
    text: "Online checkout is simulated so Sites can be tried end to end. Test payments and receipts are clearly marked TEST, no money moves, and they never count in reports." },
  { value: "OFFLINE", title: "Bank transfers only", chip: "Bank transfers only", tone: "info",
    text: "Online checkout is switched off. Sites accept bank transfers that their finance office checks." },
];

type Plain = "base_url" | "web_checkout_url" | "fabric_app_id" | "merchant_app_id" | "short_code" | "public_key";

const FIELDS: { key: Plain | "app_secret" | "private_key"; label: string; help: string; secret?: boolean; multiline?: boolean; placeholder?: string }[] = [
  { key: "base_url", label: "API base URL", help: "Telebirr payment API address. Use https.", placeholder: "https://…/apiaccess/payment/gateway" },
  { key: "web_checkout_url", label: "Web checkout URL", help: "Address customers open to pay with Telebirr. Use https.", placeholder: "https://…/payment/web/paygate" },
  { key: "fabric_app_id", label: "Fabric app ID", help: "Application ID issued by Ethio Telecom." },
  { key: "app_secret", label: "App secret", help: "Stored encrypted. The saved value is never shown again.", secret: true },
  { key: "merchant_app_id", label: "Merchant app ID", help: "Merchant application ID issued by Ethio Telecom." },
  { key: "short_code", label: "Short code", help: "Merchant short code issued by Ethio Telecom." },
  { key: "private_key", label: "Merchant private key", help: "Stored encrypted. Paste the full key, including the BEGIN and END lines.", secret: true, multiline: true, placeholder: "-----BEGIN PRIVATE KEY-----" },
  { key: "public_key", label: "Telebirr public key", help: "Public key Ethio Telecom provides for verifying Telebirr responses.", multiline: true, placeholder: "-----BEGIN PUBLIC KEY-----" },
];

const TELEBIRR_ERROR_KEYS = new Set([
  "base_url", "web_checkout_url", "fabric_app_id", "app_secret", "merchant_app_id", "short_code",
  "private_key", "public_key", "sign_padding", "callback_origin",
  "chapa_private_key", "chapa_webhook_secret", "chapa_environment",
]);

type Section = "mode" | "gateways" | "systems";

interface Form {
  mode: UoGPayMode;
  base_url: string; web_checkout_url: string; fabric_app_id: string; merchant_app_id: string; short_code: string; public_key: string;
  app_secret: string; private_key: string; clear_app_secret: boolean; clear_private_key: boolean;
  sign_padding: "PSS" | "PKCS1"; callback_origin: string;
  chapa_private_key: string; chapa_webhook_secret: string; clear_chapa_private_key: boolean; clear_chapa_webhook_secret: boolean;
  chapa_environment: "TEST" | "LIVE";
  /** Generic gateways: values by gateway code and field key. Secrets start blank. */
  gateways: Record<string, Record<string, string>>;
  gatewayClears: Record<string, Record<string, boolean>>;
}

function genericGateways(settings: UoGPayPlatformSettings): UoGPayGateway[] {
  return (settings.gateways ?? []).filter((gateway) => !gateway.dedicated);
}

function formFrom(settings: UoGPayPlatformSettings): Form {
  return {
    mode: settings.mode ?? "MOCK", ...settings.telebirr, app_secret: "", private_key: "",
    clear_app_secret: false, clear_private_key: false, sign_padding: settings.sign_padding, callback_origin: settings.callback_origin,
    chapa_private_key: "", chapa_webhook_secret: "", clear_chapa_private_key: false, clear_chapa_webhook_secret: false,
    chapa_environment: settings.chapa_environment ?? "TEST",
    gateways: Object.fromEntries(genericGateways(settings).map((gateway) => [gateway.code,
      Object.fromEntries(gateway.fields.map((field) => [field.key, field.secret ? "" : field.value || field.default]))])),
    gatewayClears: Object.fromEntries(genericGateways(settings).map((gateway) => [gateway.code, {}])),
  };
}

function gatewayInput(form: Form, gateways: UoGPayGateway[]): Record<string, Record<string, string | boolean>> {
  return Object.fromEntries(gateways.map((gateway) => {
    const values: Record<string, string | boolean> = {};
    for (const field of gateway.fields) {
      const value = (form.gateways[gateway.code]?.[field.key] ?? "").trim();
      if (!field.secret) values[field.key] = value;
      else if (value) values[field.key] = value;
      else if (form.gatewayClears[gateway.code]?.[field.key]) values[`clear_${field.key}`] = true;
    }
    return [gateway.code, values];
  }));
}

/** Flattens server errors; generic gateway errors become "gateways.CODE.field". */
function fieldErrors(details: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (details && typeof details === "object" && !Array.isArray(details)) {
    for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
      const message = Array.isArray(value) ? value[0] : value;
      if (typeof message === "string") out[`${prefix}${key}`] = message;
      else if (message && typeof message === "object" && (key === "gateways" || prefix)) Object.assign(out, fieldErrors(message, `${prefix}${key}.`));
    }
  }
  return out;
}

function gatewayTone(gateway: UoGPayGateway): { label: string; tone: "success" | "warning" | "default" } {
  if (gateway.ready && gateway.test_environment) return { label: "Test environment", tone: "warning" };
  if (gateway.ready) return { label: "Ready", tone: "success" };
  if (gateway.missing.length) return { label: "Incomplete", tone: "warning" };
  return { label: "Not set up", tone: "default" };
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function Section({ title, description, status, children }: { title: string; description?: ReactNode; status?: ReactNode; children: ReactNode }) {
  return (
    <Paper component="section" variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2, display: "flex", gap: 1.5, alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap" }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 700 }}>{title}</Typography>
          {description ? <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{description}</Typography> : null}
        </Box>
        {status}
      </Box>
      <Divider />
      <Box sx={{ p: { xs: 2, sm: 3 } }}>{children}</Box>
    </Paper>
  );
}

function ReadOnlyUrl({ label, value, help, ariaLabel }: { label: string; value: string; help: string; ariaLabel: string }) {
  const [note, setNote] = useState("");
  return (
    <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1fr) auto" }, alignItems: "start" }}>
      <TextField
        fullWidth
        label={label}
        value={value}
        InputProps={{ readOnly: true }}
        inputProps={{ "aria-label": ariaLabel }}
        helperText={note || help}
      />
      <Button
        variant="outlined"
        sx={{ mt: { sm: 1 } }}
        onClick={() => {
          void copyText(value).then((ok) => setNote(ok ? "Copied." : "Copy failed. Select the address and copy it manually."));
        }}
      >
        Copy
      </Button>
    </Box>
  );
}

export function UoGPayPlatformSettingsPanel() {
  const [settings, setSettings] = useState<UoGPayPlatformSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [section, setSection] = useState<Section>("mode");

  const load = async () => {
    setLoadError("");
    const result = await getUoGPayPlatformSettings();
    if (!result.ok) { setLoadError(result.error.message); return; }
    setSettings(result.data);
    setForm(formFrom(result.data));
  };
  useEffect(() => { void load(); }, []);

  const baseline = useMemo(() => (settings ? formFrom(settings) : null), [settings]);
  const dirty = Boolean(settings && form && baseline && (settings.mode === null || JSON.stringify(form) !== JSON.stringify(baseline)));

  if (loadError) {
    return <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>Try again</Button>}>UoGPay settings could not be loaded. {loadError}</Alert>;
  }
  if (!settings || !form) return <Skeleton variant="rounded" height={420} />;

  const current = MODES.find((mode) => mode.value === settings.mode);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm({ ...form, [key]: value }); setErrors((prev) => ({ ...prev, [key]: "" })); };
  const changingLiveSites = settings.sites_enabled > 0 && settings.mode !== null && form.mode !== settings.mode;
  const gateways = settings.gateways ?? [];

  const save = async () => {
    setConfirm(false);
    setSaving(true);
    setMessage(null);
    const input: UoGPayPlatformSettingsInput = {
      mode: form.mode, base_url: form.base_url, web_checkout_url: form.web_checkout_url, fabric_app_id: form.fabric_app_id,
      merchant_app_id: form.merchant_app_id, short_code: form.short_code, public_key: form.public_key,
      sign_padding: form.sign_padding, callback_origin: form.callback_origin, chapa_environment: form.chapa_environment,
      ...(form.app_secret.trim() ? { app_secret: form.app_secret.trim() } : {}),
      ...(form.private_key.trim() ? { private_key: form.private_key.trim() } : {}),
      ...(form.chapa_private_key.trim() ? { chapa_private_key: form.chapa_private_key.trim() } : {}),
      ...(form.chapa_webhook_secret.trim() ? { chapa_webhook_secret: form.chapa_webhook_secret.trim() } : {}),
      ...(form.clear_app_secret ? { clear_app_secret: true } : {}),
      ...(form.clear_private_key ? { clear_private_key: true } : {}),
      ...(form.clear_chapa_private_key ? { clear_chapa_private_key: true } : {}),
      ...(form.clear_chapa_webhook_secret ? { clear_chapa_webhook_secret: true } : {}),
      ...(genericGateways(settings).length ? { gateways: gatewayInput(form, genericGateways(settings)) } : {}),
      ...(settings.updated_at ? { expected_updated_at: settings.updated_at } : {}),
    };
    const result = await saveUoGPayPlatformSettings(input);
    setSaving(false);
    if (!result.ok) {
      const fields = fieldErrors(result.error.details);
      setErrors(fields);
      if (Object.keys(fields).some((key) => TELEBIRR_ERROR_KEYS.has(key) || key.startsWith("gateways."))) setSection("gateways");
      else if (fields.mode) setSection("mode");
      setMessage({ tone: "error", text: fields.non_field_errors || (Object.keys(fields).length ? "Check the highlighted fields." : result.error.message) });
      return;
    }
    setSettings(result.data);
    setForm(formFrom(result.data));
    setErrors({});
    setMessage({ tone: "success", text: "UoGPay settings saved." });
  };

  const test = async () => {
    setTesting(true);
    setMessage(null);
    const result = await testUoGPayPlatformConnection();
    setTesting(false);
    if (!result.ok) { setMessage({ tone: "error", text: fieldErrors(result.error.details).non_field_errors || result.error.message }); return; }
    setMessage({ tone: result.data.ok ? "success" : "error", text: result.data.message });
  };

  const setGateway = (code: string, key: string, value: string) => {
    setForm({ ...form, gateways: { ...form.gateways, [code]: { ...form.gateways[code], [key]: value } } });
    setErrors((prev) => ({ ...prev, [`gateways.${code}.${key}`]: "" }));
  };
  const clearGateway = (code: string, key: string, value: boolean) =>
    setForm({ ...form, gatewayClears: { ...form.gatewayClears, [code]: { ...form.gatewayClears[code], [key]: value } } });
  const secretSaved = (key: "app_secret" | "private_key") => (key === "app_secret" ? settings.app_secret_set : settings.private_key_set);
  const liveRequired = form.mode === "LIVE";
  const telebirr = gateways.find((gateway) => gateway.code === "TELEBIRR");
  const chapa = gateways.find((gateway) => gateway.code === "CHAPA");
  const chapaReady = Boolean(settings.chapa_private_key_set && settings.chapa_webhook_secret_set);

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <Box>
        <Typography component="h2" variant="h5" sx={{ fontWeight: 700 }}>UoGPay settings</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Platform-wide payment settings. Sites can turn on UoGPay only after these are saved.
        </Typography>
      </Box>

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" } }}>
        {[
          { label: "Mode", value: current ? <StatusChip label={current.chip} tone={current.tone} /> : <StatusChip label="Not set up" tone="default" /> },
          { label: "Readiness", value: settings.ready ? "Ready" : "Needs setup" },
          { label: "Sites using UoGPay", value: String(settings.sites_enabled) },
          { label: "Last saved", value: settings.updated_at ? new Date(settings.updated_at).toLocaleString() : "Not saved yet" },
        ].map((item) => (
          <Paper key={item.label} variant="outlined" sx={{ borderRadius: 3, px: 2, py: 1.75, minWidth: 0 }}>
            <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 0.7 }}>{item.label}</Typography>
            <Typography component="div" variant="body1" sx={{ mt: 0.5, fontWeight: 600, overflowWrap: "anywhere" }}>{item.value}</Typography>
          </Paper>
        ))}
      </Box>

      {!settings.ready ? (
        <Alert severity="warning">
          {settings.mode === null
            ? "UoGPay is not set up. Choose a mode and save before enabling UoGPay for any Site."
            : `Live mode is missing settings: ${settings.missing.join(", ")}.`}
        </Alert>
      ) : null}
      {settings.source === "environment" ? (
        <Alert severity="info">These values come from the server environment. Saving here stores them in the platform settings, which then take precedence.</Alert>
      ) : null}
      {message ? <Alert severity={message.tone} onClose={() => setMessage(null)}>{message.text}</Alert> : null}

      <Tabs
        value={section}
        onChange={(_, value: Section) => setSection(value)}
        variant="scrollable"
        scrollButtons="auto"
        aria-label="UoGPay settings sections"
      >
        <Tab value="mode" label="Payment mode" />
        <Tab value="gateways" label="Gateways" />
        <Tab value="systems" label="Connected systems" />
      </Tabs>

      {section === "mode" ? (
        <Section title="Payment mode" description="Applies to every Site that uses UoGPay.">
          <Box role="radiogroup" aria-label="Payment mode" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" } }}>
            {MODES.map((mode) => {
              const selected = form.mode === mode.value;
              return (
                <Box key={mode.value} component="button" type="button" role="radio" aria-checked={selected} onClick={() => set("mode", mode.value)}
                  sx={{
                    textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer", p: 2, borderRadius: 2.5, bgcolor: selected ? "action.selected" : "background.paper",
                    border: 2, borderColor: selected ? "primary.main" : "divider", display: "grid", gap: .75, alignContent: "start",
                    "&:hover": { borderColor: selected ? "primary.main" : "text.secondary" },
                    "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 },
                  }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Box aria-hidden sx={{ width: 18, height: 18, borderRadius: "50%", border: 2, borderColor: selected ? "primary.main" : "text.secondary", display: "grid", placeItems: "center" }}>
                      {selected ? <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "primary.main" }} /> : null}
                    </Box>
                    <Typography component="span" sx={{ fontWeight: 700 }}>{mode.title}</Typography>
                  </Box>
                  <Typography component="span" variant="body2" color="text.secondary">{mode.text}</Typography>
                </Box>
              );
            })}
          </Box>
          {form.mode === "MOCK" ? (
            <Alert severity="warning" sx={{ mt: 2 }}>
              Test mode is for trying UoGPay before going live. Customers see a test checkout and TEST receipts. Turn it off before real payments are taken.
              {settings.test_payments ? ` ${settings.test_payments} test ${settings.test_payments === 1 ? "payment has" : "payments have"} been made so far.` : ""}
            </Alert>
          ) : null}
          {form.mode === "LIVE" ? (
            <Alert severity="info" sx={{ mt: 2 }}>
              Live mode takes real payments only through a gateway whose credentials are complete. A gateway left on its test key or sandbox still produces TEST receipts.
            </Alert>
          ) : null}
        </Section>
      ) : null}

      {section === "gateways" ? (
        <Box sx={{ display: "grid", gap: 2.5 }}>
          {gateways.length ? (
            <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: `repeat(${Math.min(gateways.length, 3)}, minmax(0, 1fr))` } }}>
              {gateways.map((gateway) => {
                const status = gatewayTone(gateway);
                return (
                  <Paper key={gateway.code} variant="outlined" sx={{ borderRadius: 3, px: 2, py: 1.75 }}>
                    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, alignItems: "center" }}>
                      <Typography sx={{ fontWeight: 700 }}>{gateway.label}</Typography>
                      <StatusChip label={status.label} tone={status.tone} />
                    </Box>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                      {gateway.ready
                        ? gateway.test_environment
                          ? "Saved credentials are complete and currently use the test environment."
                          : "Saved credentials are complete."
                        : gateway.missing.length
                          ? `Still needed: ${gateway.missing.join(", ")}.`
                          : "No credentials saved yet."}
                    </Typography>
                  </Paper>
                );
              })}
            </Box>
          ) : null}

          <Section
            title="Telebirr"
            description={liveRequired
              ? "Complete at least one gateway. Leave every Telebirr field blank if this platform will not take Telebirr."
              : "Needed only for live mode. Anything saved here is kept when you switch modes."}
            status={telebirr ? <StatusChip {...gatewayTone(telebirr)} /> : null}
          >
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" } }}>
              {FIELDS.map((field) => {
                const saved = field.secret ? secretSaved(field.key as "app_secret" | "private_key") : false;
                const clearKey = field.key === "app_secret" ? "clear_app_secret" : "clear_private_key";
                const value = form[field.key as keyof Form] as string;
                return (
                  <Box key={field.key} sx={{ gridColumn: field.multiline ? { md: "1 / -1" } : undefined }}>
                    <TextField
                      fullWidth label={field.label} value={value} required={false}
                      onChange={(event) => set(field.key as keyof Form, event.target.value as never)}
                      type={field.secret && !field.multiline ? "password" : "text"} autoComplete="off" spellCheck={false}
                      multiline={field.multiline} minRows={field.multiline ? 4 : undefined} maxRows={field.multiline ? 10 : undefined}
                      placeholder={saved ? "Saved. Paste a new value to replace it." : field.placeholder}
                      error={Boolean(errors[field.key])}
                      helperText={errors[field.key] || field.help}
                      inputProps={{ "aria-label": field.label, style: field.multiline ? { fontFamily: "monospace", fontSize: 13, ...(field.secret ? { WebkitTextSecurity: "disc" } as object : {}) } : undefined }}
                      InputProps={saved ? { endAdornment: <Chip size="small" color="success" variant="outlined" label="Saved" sx={{ ml: 1, alignSelf: field.multiline ? "flex-start" : "center" }} /> } : undefined}
                    />
                    {field.secret && saved ? (
                      <FormControlLabel sx={{ mt: .5 }} control={<Checkbox size="small" checked={form[clearKey]} onChange={(event) => set(clearKey, event.target.checked)} />}
                        label={<Typography variant="body2">Remove the saved {field.label.toLowerCase()}</Typography>} />
                    ) : null}
                  </Box>
                );
              })}
              <TextField select label="Signature padding" value={form.sign_padding} onChange={(event) => set("sign_padding", event.target.value as Form["sign_padding"])}
                helperText={errors.sign_padding || "Use RSA-PSS unless Telebirr asked for PKCS#1 v1.5."} error={Boolean(errors.sign_padding)}>
                <MenuItem value="PSS">RSA-PSS (default)</MenuItem>
                <MenuItem value="PKCS1">PKCS#1 v1.5</MenuItem>
              </TextField>
              <TextField label="Public callback origin" value={form.callback_origin} onChange={(event) => set("callback_origin", event.target.value)}
                placeholder="https://www.uog.edu.et" error={Boolean(errors.callback_origin)}
                helperText={errors.callback_origin || "Public https address payment providers can reach. Required before Chapa and SantimPay can send payment notifications."} />
            </Box>
          </Section>

          <Section
            title="Chapa"
            description="Use the private key from the Chapa dashboard API keys, not the B2B transfer page. A Chapa test key marks those receipts as tests even while the platform is live."
            status={<StatusChip label={chapa ? gatewayTone(chapa).label : chapaReady ? (settings.chapa_environment === "TEST" ? "Test environment" : "Ready") : "Incomplete"} tone={chapa ? gatewayTone(chapa).tone : chapaReady ? (settings.chapa_environment === "TEST" ? "warning" : "success") : "warning"} />}
          >
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" } }}>
              <TextField select label="Chapa key environment" value={form.chapa_environment}
                onChange={(event) => set("chapa_environment", event.target.value as Form["chapa_environment"])}
                helperText={errors.chapa_environment || "Keep the test key until a test payment has produced a TEST receipt. Test and live keys cannot be mixed."}
                error={Boolean(errors.chapa_environment)}>
                <MenuItem value="TEST">Test key</MenuItem>
                <MenuItem value="LIVE">Live key</MenuItem>
              </TextField>
              <ReadOnlyUrl
                label="Webhook URL"
                value={settings.chapa_webhook_url}
                ariaLabel="Chapa webhook URL"
                help="In the Chapa dashboard, add this URL as a payment webhook and choose Chapa Signature."
              />
              {([
                ["chapa_private_key", "Chapa private key", settings.chapa_private_key_set, "clear_chapa_private_key"],
                ["chapa_webhook_secret", "Chapa webhook secret", settings.chapa_webhook_secret_set, "clear_chapa_webhook_secret"],
              ] as const).map(([key, label, saved, clearKey]) => (
                <Box key={key}>
                  <TextField fullWidth label={label} value={form[key]} type="password" autoComplete="off" spellCheck={false}
                    onChange={(event) => set(key, event.target.value)}
                    placeholder={saved ? "Saved. Paste a new value to replace it." : ""}
                    error={Boolean(errors[key])} helperText={errors[key] || "Stored encrypted. The saved value is never shown again."}
                    inputProps={{ "aria-label": label }}
                    InputProps={saved ? { endAdornment: <Chip size="small" color="success" variant="outlined" label="Saved" sx={{ ml: 1 }} /> } : undefined} />
                  {saved ? (
                    <FormControlLabel sx={{ mt: .5 }} control={<Checkbox size="small" checked={form[clearKey]} onChange={(event) => set(clearKey, event.target.checked)} />}
                      label={<Typography variant="body2">Remove the saved {label.toLowerCase()}</Typography>} />
                  ) : null}
                </Box>
              ))}
            </Box>
          </Section>

          {genericGateways(settings).map((gateway) => (
            <Section key={gateway.code} title={gateway.label}
              description={gateway.ready ? `${gateway.label} credentials are complete.` : `Leave every ${gateway.label} field blank if this platform will not take ${gateway.label}.`}
              status={<StatusChip {...gatewayTone(gateway)} />}>
              {gateway.test_environment ? (
                <Alert severity="warning" sx={{ mb: 2 }}>
                  {gateway.label} is using its test environment. Those receipts are marked as tests even while the platform is live.
                </Alert>
              ) : null}
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" } }}>
                {gateway.fields.map((field) => {
                  const errorKey = `gateways.${gateway.code}.${field.key}`;
                  const value = form.gateways[gateway.code]?.[field.key] ?? "";
                  const saved = field.secret && field.set;
                  const multiline = field.kind === "textarea";
                  const label = `${field.label}${field.required ? "" : " (optional)"}`;
                  return (
                    <Box key={field.key} sx={{ gridColumn: multiline ? { md: "1 / -1" } : undefined }}>
                      <TextField fullWidth select={field.kind === "choice"} label={label} value={value} autoComplete="off" spellCheck={false}
                        onChange={(event) => setGateway(gateway.code, field.key, event.target.value)}
                        type={field.secret && !multiline ? "password" : "text"}
                        multiline={multiline} minRows={multiline ? 4 : undefined} maxRows={multiline ? 10 : undefined}
                        placeholder={saved ? "Saved. Paste a new value to replace it." : undefined}
                        error={Boolean(errors[errorKey])} helperText={errors[errorKey] || field.help || undefined}
                        inputProps={{ "aria-label": `${gateway.label} ${field.label}`, maxLength: field.max_length,
                          style: multiline ? { fontFamily: "monospace", fontSize: 13, ...(field.secret ? { WebkitTextSecurity: "disc" } as object : {}) } : undefined }}
                        InputProps={saved ? { endAdornment: <Chip size="small" color="success" variant="outlined" label="Saved" sx={{ ml: 1, alignSelf: multiline ? "flex-start" : "center" }} /> } : undefined}>
                        {field.kind === "choice" ? field.choices.map((choice) => <MenuItem key={choice.value} value={choice.value}>{choice.label}</MenuItem>) : null}
                      </TextField>
                      {saved ? (
                        <FormControlLabel sx={{ mt: .5 }}
                          control={<Checkbox size="small" checked={Boolean(form.gatewayClears[gateway.code]?.[field.key])} onChange={(event) => clearGateway(gateway.code, field.key, event.target.checked)} />}
                          label={<Typography variant="body2">Remove the saved {field.label.toLowerCase()}</Typography>} />
                      ) : null}
                    </Box>
                  );
                })}
                <Box sx={{ gridColumn: { md: "1 / -1" } }}>
                  <ReadOnlyUrl
                    label="Notification URL"
                    value={gateway.webhook_url}
                    ariaLabel={`${gateway.label} notification URL`}
                    help={`Give this address to ${gateway.label} as the payment notification URL.`}
                  />
                </Box>
              </Box>
            </Section>
          ))}
        </Box>
      ) : null}

      {section === "systems" ? <UoGPayConnectedApps /> : null}

      {section !== "systems" ? (
        <Paper
          variant="outlined"
          sx={{
            position: "sticky",
            bottom: 0,
            zIndex: 2,
            borderRadius: 3,
            px: { xs: 2, sm: 3 },
            py: 1.5,
            display: "flex",
            gap: 1.5,
            flexWrap: "wrap",
            alignItems: "center",
            bgcolor: "background.paper",
          }}
        >
          <Button variant="contained" disabled={saving || !dirty} onClick={() => (changingLiveSites ? setConfirm(true) : void save())}>
            {saving ? "Saving…" : "Save settings"}
          </Button>
          <Button variant="outlined" disabled={testing || settings.mode !== "LIVE" || !settings.ready} onClick={() => void test()}>
            {testing ? "Testing…" : "Test connection"}
          </Button>
          <Button disabled={!dirty || saving} onClick={() => { setForm(formFrom(settings)); setErrors({}); setMessage(null); }}>
            Discard changes
          </Button>
          <Typography variant="body2" color="text.secondary" sx={{ flex: "1 1 240px" }}>
            {dirty ? "You have unsaved changes. " : ""}
            {settings.updated_at ? `Last saved ${new Date(settings.updated_at).toLocaleString()}${settings.updated_by ? ` by ${settings.updated_by}` : ""}.` : "Not saved yet."}
            {settings.mode === "LIVE" ? " The connection test checks the saved live credentials of each complete gateway and creates no payment." : " Save live settings before testing a gateway connection."}
          </Typography>
        </Paper>
      ) : null}

      <ConfirmDialog
        open={confirm}
        title="Change the payment mode?"
        description={`${settings.sites_enabled} ${settings.sites_enabled === 1 ? "Site uses" : "Sites use"} UoGPay. Switching to ${MODES.find((mode) => mode.value === form.mode)?.title.toLowerCase()} changes how they take online payments straight away. Payments already started in the previous mode can't be completed and customers will need to start again.`}
        confirmLabel="Change mode"
        onConfirm={() => void save()}
        onCancel={() => setConfirm(false)}
      />
    </Box>
  );
}
