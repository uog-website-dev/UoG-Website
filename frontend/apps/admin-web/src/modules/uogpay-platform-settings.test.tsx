import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UoGPayPlatformSettings } from "@/app/modules/actions";

const getUoGPayPlatformSettings = vi.fn();
const saveUoGPayPlatformSettings = vi.fn();
const testUoGPayPlatformConnection = vi.fn();

vi.mock("@/app/modules/actions", () => ({
  getUoGPayPlatformSettings: (...args: unknown[]) => getUoGPayPlatformSettings(...args),
  saveUoGPayPlatformSettings: (...args: unknown[]) => saveUoGPayPlatformSettings(...args),
  testUoGPayPlatformConnection: (...args: unknown[]) => testUoGPayPlatformConnection(...args),
  getUoGPayConnectedApps: async () => ({ ok: true, data: { results: [], sites: [] } }),
  createUoGPayConnectedApp: async () => ({ ok: false, error: { message: "unused" } }),
  updateUoGPayConnectedApp: async () => ({ ok: false, error: { message: "unused" } }),
  rotateUoGPayConnectedAppKey: async () => ({ ok: false, error: { message: "unused" } }),
  deleteUoGPayConnectedApp: async () => ({ ok: false, error: { message: "unused" } }),
}));

import { UoGPayPlatformSettingsPanel } from "./uogpay-platform-settings";

function settings(partial: Partial<UoGPayPlatformSettings> = {}): UoGPayPlatformSettings {
  return {
    mode: null, source: "none", ready: false,
    telebirr: { base_url: "", web_checkout_url: "", fabric_app_id: "", merchant_app_id: "", short_code: "", public_key: "" },
    app_secret_set: false, private_key_set: false, sign_padding: "PSS", callback_origin: "",
    chapa_private_key_set: false, chapa_webhook_secret_set: false, chapa_environment: "TEST", chapa_webhook_url: "/api/v1/uogpay/callbacks/chapa/",
    missing: ["API base URL"], updated_at: null, updated_by: "", sites_enabled: 0, test_payments: 0, gateways: [],
    ...partial,
  };
}

beforeEach(() => {
  getUoGPayPlatformSettings.mockReset();
  saveUoGPayPlatformSettings.mockReset();
  testUoGPayPlatformConnection.mockReset();
});

describe("UoGPay platform settings", () => {
  it("warns that Sites are blocked until settings are saved, then saves test mode", async () => {
    getUoGPayPlatformSettings.mockResolvedValue({ ok: true, data: settings() });
    saveUoGPayPlatformSettings.mockResolvedValue({ ok: true, data: settings({ mode: "MOCK", ready: true, source: "platform", missing: [], updated_at: "2026-12-27T10:00:00Z" }) });
    render(<UoGPayPlatformSettingsPanel />);
    expect(await screen.findByText(/UoGPay is not set up/)).toBeTruthy();
    expect(screen.getByText("Not set up")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /Test mode/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(saveUoGPayPlatformSettings).toHaveBeenCalled());
    const input = saveUoGPayPlatformSettings.mock.calls[0]![0];
    expect(input.mode).toBe("MOCK");
    expect(input).not.toHaveProperty("app_secret");
    expect(input).not.toHaveProperty("private_key");
    expect(await screen.findByText("UoGPay settings saved.")).toBeTruthy();
    expect(screen.getAllByText("Test mode").length).toBeGreaterThan(0);
  });

  it("never shows saved secrets and only sends a secret that was typed", async () => {
    getUoGPayPlatformSettings.mockResolvedValue({ ok: true, data: settings({
      mode: "LIVE", source: "platform", ready: true, missing: [], app_secret_set: true, private_key_set: true, updated_at: "2026-12-27T10:00:00Z",
      telebirr: { base_url: "https://telebirr.test", web_checkout_url: "https://telebirr.test/checkout", fabric_app_id: "fabric", merchant_app_id: "m", short_code: "123", public_key: "PUB" },
    }) });
    saveUoGPayPlatformSettings.mockResolvedValue({ ok: false, error: { status: 400, code: "validation_error", message: "Invalid", details: { short_code: ["Required for live payments."] }, requestId: null } });
    render(<UoGPayPlatformSettingsPanel />);
    fireEvent.click(await screen.findByRole("tab", { name: "Gateways" }));
    const secret = await screen.findByLabelText("App secret");
    expect((secret as HTMLInputElement).value).toBe("");
    expect((secret as HTMLInputElement).type).toBe("password");
    expect(screen.getAllByText("Saved").length).toBe(2);

    fireEvent.change(secret, { target: { value: "new-secret" } });
    fireEvent.change(screen.getByLabelText("Short code"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(saveUoGPayPlatformSettings).toHaveBeenCalled());
    const input = saveUoGPayPlatformSettings.mock.calls[0]![0];
    expect(input.app_secret).toBe("new-secret");
    expect(input).not.toHaveProperty("private_key");
    expect(input.expected_updated_at).toBe("2026-12-27T10:00:00Z");
    expect(await screen.findByText("Required for live payments.")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Gateways" }).getAttribute("aria-selected")).toBe("true");
  });

  it("asks before changing the mode while Sites use UoGPay, and tests the live connection", async () => {
    getUoGPayPlatformSettings.mockResolvedValue({ ok: true, data: settings({ mode: "LIVE", source: "platform", ready: true, missing: [], sites_enabled: 2, updated_at: "2026-12-27T10:00:00Z" }) });
    testUoGPayPlatformConnection.mockResolvedValue({ ok: true, data: { ok: true, message: "Connected. Telebirr issued an access token with these settings." } });
    render(<UoGPayPlatformSettingsPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Test connection" }));
    expect(await screen.findByText(/Connected\. Telebirr issued/)).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /Bank transfers only/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByRole("dialog", { name: "Change the payment mode?" })).toBeTruthy();
    expect(saveUoGPayPlatformSettings).not.toHaveBeenCalled();
  });

  it("renders a gateway from its server-described fields and sends only typed secrets", async () => {
    const gateway = {
      code: "SANTIMPAY", label: "SantimPay", dedicated: false, supports_refund: false, ready: true, missing: [], test_environment: true,
      webhook_url: "https://www.uog.edu.et/api/v1/uogpay/callbacks/santimpay/",
      fields: [
        { key: "environment", label: "Environment", secret: false, required: true, kind: "choice" as const, default: "SANDBOX", help: "", max_length: 500,
          choices: [{ value: "SANDBOX", label: "Sandbox (test payments)" }, { value: "LIVE", label: "Live" }], value: "SANDBOX", set: true },
        { key: "merchant_id", label: "Merchant ID", secret: false, required: true, kind: "text" as const, choices: [], default: "", help: "", max_length: 100, value: "MER-1", set: true },
        { key: "private_key", label: "Merchant private key", secret: true, required: true, kind: "textarea" as const, choices: [], default: "", help: "", max_length: 4000, value: "", set: true },
      ],
    };
    getUoGPayPlatformSettings.mockResolvedValue({ ok: true, data: settings({ mode: "LIVE", source: "platform", ready: true, missing: [], updated_at: "2026-12-27T10:00:00Z", gateways: [gateway] }) });
    saveUoGPayPlatformSettings.mockResolvedValue({ ok: false, error: { status: 400, code: "validation_error", message: "Invalid",
      details: { gateways: { SANTIMPAY: { merchant_id: ["Enter the merchant ID exactly as SantimPay shows it."] } } }, requestId: null } });
    render(<UoGPayPlatformSettingsPanel />);
    fireEvent.click(await screen.findByRole("tab", { name: "Gateways" }));
    expect(await screen.findByRole("heading", { name: "SantimPay" })).toBeTruthy();
    expect(screen.getByText(/using its test environment/)).toBeTruthy();
    const merchant = screen.getByLabelText("SantimPay Merchant ID") as HTMLInputElement;
    expect(merchant.value).toBe("MER-1");
    expect((screen.getByLabelText("SantimPay Merchant private key") as HTMLTextAreaElement).value).toBe("");
    expect((screen.getByLabelText("SantimPay notification URL") as HTMLInputElement).value).toContain("/callbacks/santimpay/");

    fireEvent.change(merchant, { target: { value: "MER 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(saveUoGPayPlatformSettings).toHaveBeenCalled());
    const input = saveUoGPayPlatformSettings.mock.calls[0]![0];
    expect(input.gateways).toEqual({ SANTIMPAY: { environment: "SANDBOX", merchant_id: "MER 2" } });
    expect(await screen.findByText("Enter the merchant ID exactly as SantimPay shows it.")).toBeTruthy();
  });
});
