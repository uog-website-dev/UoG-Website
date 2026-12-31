"use client";

/**
 * Platform settings: email, Microsoft 365, sign-in security, and UoGPay.
 * Secrets are never returned. A blank secret field keeps the saved value.
 */
import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Switch from "@mui/material/Switch";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  getPlatformSettings,
  savePlatformSettings,
  sendPlatformTestEmail,
  type PlatformSettings,
  type PlatformSettingsInput,
} from "@/app/settings/actions";
import { UoGPayPlatformSettingsPanel } from "@/modules/uogpay-platform-settings";

const SECTIONS = [
  { value: "overview", label: "Overview" },
  { value: "email", label: "Email" },
  { value: "microsoft", label: "Microsoft 365" },
  { value: "security", label: "Sign-in and security" },
  { value: "uogpay", label: "UoGPay" },
] as const;

type Section = (typeof SECTIONS)[number]["value"];

interface Form {
  mail_transport: "SMTP" | "MICROSOFT365";
  mail_from_name: string;
  mail_from_address: string;
  mail_reply_to: string;
  smtp_host: string;
  smtp_port: string;
  smtp_username: string;
  smtp_password: string;
  clear_smtp_password: boolean;
  smtp_use_tls: boolean;
  smtp_use_ssl: boolean;
  microsoft_tenant_id: string;
  microsoft_client_id: string;
  microsoft_client_secret: string;
  clear_microsoft_client_secret: boolean;
  microsoft_sender: string;
  microsoft_login_enabled: boolean;
  microsoft_allowed_domain: string;
  require_tfa: boolean;
  password_reset_enabled: boolean;
  login_max_attempts: string;
  login_lockout_minutes: string;
  session_idle_minutes: string;
}

function formFrom(settings: PlatformSettings): Form {
  return {
    mail_transport: settings.mail_transport,
    mail_from_name: settings.mail_from_name,
    mail_from_address: settings.mail_from_address,
    mail_reply_to: settings.mail_reply_to,
    smtp_host: settings.smtp_host,
    smtp_port: String(settings.smtp_port),
    smtp_username: settings.smtp_username,
    smtp_password: "",
    clear_smtp_password: false,
    smtp_use_tls: settings.smtp_use_tls,
    smtp_use_ssl: settings.smtp_use_ssl,
    microsoft_tenant_id: settings.microsoft_tenant_id,
    microsoft_client_id: settings.microsoft_client_id,
    microsoft_client_secret: "",
    clear_microsoft_client_secret: false,
    microsoft_sender: settings.microsoft_sender,
    microsoft_login_enabled: settings.microsoft_login_enabled,
    microsoft_allowed_domain: settings.microsoft_allowed_domain,
    require_tfa: settings.require_tfa,
    password_reset_enabled: settings.password_reset_enabled,
    login_max_attempts: String(settings.login_max_attempts),
    login_lockout_minutes: String(settings.login_lockout_minutes),
    session_idle_minutes: String(settings.session_idle_minutes),
  };
}

function sectionFromLocation(): Section {
  if (typeof window === "undefined") return "overview";
  const value = new URLSearchParams(window.location.search).get("section");
  return SECTIONS.some((item) => item.value === value) ? (value as Section) : "overview";
}

function fieldMessage(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  for (const value of Object.values(details as Record<string, unknown>)) {
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    if (typeof value === "string") return value;
  }
  return "";
}

export function PlatformSettingsWorkspace() {
  const [section, setSection] = useState<Section>("overview");
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = async () => {
    setLoadError("");
    const result = await getPlatformSettings();
    if (!result.ok) {
      setLoadError(result.error.message);
      return;
    }
    setSettings(result.data);
    setForm(formFrom(result.data));
  };

  useEffect(() => {
    setSection(sectionFromLocation());
    void load();
  }, []);

  const select = (value: Section) => {
    setSection(value);
    const url = new URL(window.location.href);
    if (value === "overview") url.searchParams.delete("section");
    else url.searchParams.set("section", value);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setMessage(null);
    const input: PlatformSettingsInput = {
      mail_transport: form.mail_transport,
      mail_from_name: form.mail_from_name,
      mail_from_address: form.mail_from_address,
      mail_reply_to: form.mail_reply_to,
      smtp_host: form.smtp_host,
      smtp_port: Number(form.smtp_port),
      smtp_username: form.smtp_username,
      smtp_password: form.smtp_password,
      clear_smtp_password: form.clear_smtp_password,
      smtp_use_tls: form.smtp_use_tls,
      smtp_use_ssl: form.smtp_use_ssl,
      microsoft_tenant_id: form.microsoft_tenant_id,
      microsoft_client_id: form.microsoft_client_id,
      microsoft_client_secret: form.microsoft_client_secret,
      clear_microsoft_client_secret: form.clear_microsoft_client_secret,
      microsoft_sender: form.microsoft_sender,
      microsoft_login_enabled: form.microsoft_login_enabled,
      microsoft_allowed_domain: form.microsoft_allowed_domain,
      require_tfa: form.require_tfa,
      password_reset_enabled: form.password_reset_enabled,
      login_max_attempts: Number(form.login_max_attempts),
      login_lockout_minutes: Number(form.login_lockout_minutes),
      session_idle_minutes: Number(form.session_idle_minutes),
    };
    const result = await savePlatformSettings(input);
    setSaving(false);
    if (!result.ok) {
      setMessage({ tone: "error", text: fieldMessage(result.error.details) || result.error.message });
      return;
    }
    setSettings(result.data);
    setForm(formFrom(result.data));
    setMessage({ tone: "success", text: "Platform settings saved." });
  };

  const sendTest = async () => {
    setMessage(null);
    const result = await sendPlatformTestEmail();
    if (!result.ok) {
      setMessage({ tone: "error", text: fieldMessage(result.error.details) || result.error.message });
      return;
    }
    setMessage({ tone: result.data.ok ? "success" : "error", text: result.data.message });
  };

  if (loadError) {
    return <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>Try again</Button>}>Settings could not be loaded. {loadError}</Alert>;
  }
  if (!settings || !form) {
    return <Skeleton variant="rounded" height={280} />;
  }

  const patch = (next: Partial<Form>) => setForm({ ...form, ...next });

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Tabs value={section} onChange={(_, value: Section) => select(value)} aria-label="Settings sections" variant="scrollable" allowScrollButtonsMobile>
          {SECTIONS.map((item) => (
            <Tab key={item.value} value={item.value} label={item.label} id={`settings-tab-${item.value}`} aria-controls={`settings-panel-${item.value}`} />
          ))}
        </Tabs>
      </Box>

      {message ? <Alert severity={message.tone}>{message.text}</Alert> : null}

      {section === "overview" ? (
        <Box role="tabpanel" id="settings-panel-overview" aria-labelledby="settings-tab-overview" sx={{ display: "grid", gap: 2 }}>
          <Typography variant="body2" color="text.secondary">
            These settings apply to every site. Sign-in rules are applied to the identity service when you save. A saved secret is never shown again.
          </Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
            {[
              { label: "Email", value: settings.mail_ready ? "Ready to send" : "Not configured", action: "email" as const },
              { label: "Microsoft 365 sign-in", value: settings.microsoft_login_enabled ? "On for university accounts" : "Off", action: "microsoft" as const },
              { label: "Two-factor authentication", value: settings.require_tfa ? "Required" : "Optional", action: "security" as const },
              { label: "Failed sign-in attempts", value: `${settings.login_max_attempts} attempts, then ${settings.login_lockout_minutes} minutes`, action: "security" as const },
              { label: "Password reset", value: settings.password_reset_enabled ? "Allowed" : "Off", action: "security" as const },
              { label: "UoGPay", value: "Payment mode, gateways, and connected systems", action: "uogpay" as const },
            ].map((item) => (
              <Paper key={item.label} variant="outlined" sx={{ borderRadius: 3, p: 2, display: "flex", justifyContent: "space-between", gap: 2, alignItems: "center" }}>
                <Box>
                  <Typography variant="overline" color="text.secondary">{item.label}</Typography>
                  <Typography sx={{ fontWeight: 600 }}>{item.value}</Typography>
                </Box>
                <Button size="small" onClick={() => select(item.action)}>Open</Button>
              </Paper>
            ))}
          </Box>
          {settings.updated_at ? (
            <Typography variant="body2" color="text.secondary">
              Last saved {new Date(settings.updated_at).toLocaleString()}{settings.updated_by ? ` by ${settings.updated_by}` : ""}.
            </Typography>
          ) : null}
        </Box>
      ) : null}

      {section === "email" ? (
        <Box role="tabpanel" id="settings-panel-email" aria-labelledby="settings-tab-email" sx={{ display: "grid", gap: 2 }}>
          <Typography variant="body2" color="text.secondary">
            Choose how the platform sends mail. SMTP is also used for sign-in messages such as password reset. Microsoft 365 sends through Outlook with an application that has the Mail.Send permission.
          </Typography>
          <TextField select label="Mail delivery" value={form.mail_transport} onChange={(event) => patch({ mail_transport: event.target.value as Form["mail_transport"] })}>
            <MenuItem value="SMTP">SMTP</MenuItem>
            <MenuItem value="MICROSOFT365">Microsoft 365</MenuItem>
          </TextField>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
            <TextField label="Sender name" value={form.mail_from_name} onChange={(event) => patch({ mail_from_name: event.target.value })} />
            <TextField label="Sender address" value={form.mail_from_address} onChange={(event) => patch({ mail_from_address: event.target.value })} helperText="The address recipients see." />
            <TextField label="Reply-to address" value={form.mail_reply_to} onChange={(event) => patch({ mail_reply_to: event.target.value })} />
          </Box>
          <Typography component="h2" variant="h6">SMTP</Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
            <TextField label="SMTP host" value={form.smtp_host} onChange={(event) => patch({ smtp_host: event.target.value })} placeholder="smtp.office365.com" />
            <TextField label="Port" value={form.smtp_port} onChange={(event) => patch({ smtp_port: event.target.value })} helperText="587 with STARTTLS is the usual choice." />
            <TextField label="Username" value={form.smtp_username} onChange={(event) => patch({ smtp_username: event.target.value })} autoComplete="off" />
            <TextField
              label="Password"
              type="password"
              value={form.smtp_password}
              onChange={(event) => patch({ smtp_password: event.target.value, clear_smtp_password: false })}
              autoComplete="new-password"
              helperText={settings.smtp_password_set ? "A password is saved. Leave this blank to keep it." : "Stored encrypted. It is never shown again."}
            />
          </Box>
          <FormControlLabel control={<Switch checked={form.smtp_use_tls} onChange={(event) => patch({ smtp_use_tls: event.target.checked, smtp_use_ssl: event.target.checked ? false : form.smtp_use_ssl })} />} label="Use STARTTLS" />
          <FormControlLabel control={<Switch checked={form.smtp_use_ssl} onChange={(event) => patch({ smtp_use_ssl: event.target.checked, smtp_use_tls: event.target.checked ? false : form.smtp_use_tls })} />} label="Use SSL" />
          {settings.smtp_password_set ? (
            <FormControlLabel control={<Switch checked={form.clear_smtp_password} onChange={(event) => patch({ clear_smtp_password: event.target.checked, smtp_password: "" })} />} label="Remove the saved SMTP password" />
          ) : null}
          <Typography component="h2" variant="h6">Microsoft 365 mailbox</Typography>
          <TextField label="Sender mailbox" value={form.microsoft_sender} onChange={(event) => patch({ microsoft_sender: event.target.value })} helperText="Used when mail delivery is Microsoft 365. The application needs permission to send as this mailbox." />
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button variant="contained" onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save email settings"}</Button>
            <Button variant="outlined" onClick={() => void sendTest()}>Send test message</Button>
          </Box>
        </Box>
      ) : null}

      {section === "microsoft" ? (
        <Box role="tabpanel" id="settings-panel-microsoft" aria-labelledby="settings-tab-microsoft" sx={{ display: "grid", gap: 2 }}>
          <Alert severity="info">
            Register a Microsoft Entra application for the University of Gondar tenant. Add this redirect URI: {settings.microsoft_redirect_uri}. Grant OpenID sign-in. For Outlook mail, also grant the application permission Mail.Send and give admin consent. Do not use the common, organizations, or consumers tenant.
          </Alert>
          <TextField label="Tenant ID or domain" value={form.microsoft_tenant_id} onChange={(event) => patch({ microsoft_tenant_id: event.target.value })} helperText="The university tenant only. Personal Microsoft accounts are refused." />
          <TextField label="Application (client) ID" value={form.microsoft_client_id} onChange={(event) => patch({ microsoft_client_id: event.target.value })} />
          <TextField
            label="Client secret"
            type="password"
            value={form.microsoft_client_secret}
            onChange={(event) => patch({ microsoft_client_secret: event.target.value, clear_microsoft_client_secret: false })}
            autoComplete="new-password"
            helperText={settings.microsoft_client_secret_set ? "A client secret is saved. Leave this blank to keep it." : "Stored encrypted. It is never shown again."}
          />
          {settings.microsoft_client_secret_set ? (
            <FormControlLabel control={<Switch checked={form.clear_microsoft_client_secret} onChange={(event) => patch({ clear_microsoft_client_secret: event.target.checked, microsoft_client_secret: "" })} />} label="Remove the saved client secret" />
          ) : null}
          <TextField label="Allowed email domain" value={form.microsoft_allowed_domain} onChange={(event) => patch({ microsoft_allowed_domain: event.target.value })} helperText="University accounts are expected to use this domain, for example uog.edu.et." />
          <FormControlLabel
            control={<Switch checked={form.microsoft_login_enabled} onChange={(event) => patch({ microsoft_login_enabled: event.target.checked })} />}
            label="Allow sign-in with University of Gondar Microsoft 365 accounts"
          />
          <Typography variant="body2" color="text.secondary">
            Microsoft sign-in links an account that already exists on the platform. It does not create a new account. The person can still sign in with their platform password.
          </Typography>
          <Button variant="contained" onClick={() => void save()} disabled={saving} sx={{ justifySelf: "start" }}>{saving ? "Saving…" : "Save Microsoft 365 settings"}</Button>
        </Box>
      ) : null}

      {section === "security" ? (
        <Box role="tabpanel" id="settings-panel-security" aria-labelledby="settings-tab-security" sx={{ display: "grid", gap: 2 }}>
          <Typography variant="body2" color="text.secondary">
            Failed sign-in protection stays on. After the allowed attempts, the account waits for the lockout period before another try.
          </Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}>
            <TextField label="Failed attempts before lockout" value={form.login_max_attempts} onChange={(event) => patch({ login_max_attempts: event.target.value })} helperText="From 3 to 20." />
            <TextField label="Lockout minutes" value={form.login_lockout_minutes} onChange={(event) => patch({ login_lockout_minutes: event.target.value })} helperText="From 1 to 1440." />
            <TextField label="Idle session minutes" value={form.session_idle_minutes} onChange={(event) => patch({ session_idle_minutes: event.target.value })} helperText="From 15 to 720. An unused session ends after this time." />
          </Box>
          <FormControlLabel
            control={<Switch checked={form.require_tfa} onChange={(event) => patch({ require_tfa: event.target.checked })} />}
            label="Require two-factor authentication"
          />
          <Typography variant="body2" color="text.secondary">
            When this is on, every person must set up an authenticator app at the next sign-in. When it is off, two-factor authentication stays optional for accounts that already set it up.
          </Typography>
          {form.require_tfa ? (
            <Alert severity="warning">Turning this on requires an authenticator app. Keep a recovery path for administrators before you save.</Alert>
          ) : null}
          <FormControlLabel
            control={<Switch checked={form.password_reset_enabled} onChange={(event) => patch({ password_reset_enabled: event.target.checked })} />}
            label="Allow password reset by email"
          />
          <Typography variant="body2" color="text.secondary">
            Password reset sends a message through the saved SMTP server. Save the SMTP host and sender address first.
          </Typography>
          <Button variant="contained" onClick={() => void save()} disabled={saving} sx={{ justifySelf: "start" }}>{saving ? "Saving…" : "Save sign-in settings"}</Button>
        </Box>
      ) : null}

      {section === "uogpay" ? (
        <Box role="tabpanel" id="settings-panel-uogpay" aria-labelledby="settings-tab-uogpay">
          <UoGPayPlatformSettingsPanel />
        </Box>
      ) : null}
    </Box>
  );
}
