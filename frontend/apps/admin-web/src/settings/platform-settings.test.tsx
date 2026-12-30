import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PlatformSettings } from "@/app/settings/actions";

const getPlatformSettings = vi.fn();
const savePlatformSettings = vi.fn();
const sendPlatformTestEmail = vi.fn();

vi.mock("@/app/settings/actions", () => ({
  getPlatformSettings: (...args: unknown[]) => getPlatformSettings(...args),
  savePlatformSettings: (...args: unknown[]) => savePlatformSettings(...args),
  sendPlatformTestEmail: (...args: unknown[]) => sendPlatformTestEmail(...args),
}));

vi.mock("@/modules/uogpay-platform-settings", () => ({
  UoGPayPlatformSettingsPanel: () => <p>UoGPay settings</p>,
}));

import { PlatformSettingsWorkspace } from "./platform-settings";

function settings(partial: Partial<PlatformSettings> = {}): PlatformSettings {
  return {
    mail_transport: "SMTP",
    mail_from_name: "University of Gondar",
    mail_from_address: "",
    mail_reply_to: "",
    smtp_host: "",
    smtp_port: 587,
    smtp_username: "",
    smtp_password_set: true,
    smtp_use_tls: true,
    smtp_use_ssl: false,
    microsoft_tenant_id: "",
    microsoft_client_id: "",
    microsoft_client_secret_set: false,
    microsoft_sender: "",
    microsoft_login_enabled: false,
    microsoft_allowed_domain: "uog.edu.et",
    microsoft_redirect_uri: "http://localhost:8080/realms/uog/broker/microsoft/endpoint",
    require_tfa: false,
    password_reset_enabled: false,
    login_max_attempts: 5,
    login_lockout_minutes: 15,
    session_idle_minutes: 30,
    mail_ready: false,
    updated_at: null,
    updated_by: "",
    ...partial,
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/settings");
  getPlatformSettings.mockReset();
  savePlatformSettings.mockReset();
  sendPlatformTestEmail.mockReset();
  getPlatformSettings.mockResolvedValue({ ok: true, data: settings() });
});

describe("platform settings", () => {
  it("shows the overview and keeps a saved SMTP password hidden", async () => {
    render(<PlatformSettingsWorkspace />);
    expect(await screen.findByText("Not configured")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Email" }));
    expect(await screen.findByLabelText("Password")).toHaveProperty("value", "");
    expect(screen.getByText("A password is saved. Leave this blank to keep it.")).toBeTruthy();
  });

  it("saves sign-in security and opens UoGPay from the overview", async () => {
    savePlatformSettings.mockResolvedValue({ ok: true, data: settings({ require_tfa: true, login_max_attempts: 4 }) });
    render(<PlatformSettingsWorkspace />);
    await screen.findByText("Not configured");
    fireEvent.click(screen.getByRole("tab", { name: "Sign-in and security" }));
    fireEvent.click(screen.getByLabelText("Require two-factor authentication"));
    fireEvent.click(screen.getByRole("button", { name: "Save sign-in settings" }));
    await waitFor(() => expect(savePlatformSettings).toHaveBeenCalled());
    expect(savePlatformSettings.mock.calls[0][0].require_tfa).toBe(true);
    expect(await screen.findByText("Platform settings saved.")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Open" })[5]);
    expect(await screen.findByText("UoGPay settings")).toBeTruthy();
  });
});
