import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getPaymentCallbacks = vi.fn();
const retryPaymentCallback = vi.fn();
const getUoGPayConnectedApps = vi.fn();
const createUoGPayConnectedApp = vi.fn();
const updateUoGPayConnectedApp = vi.fn();
const rotateUoGPayConnectedAppKey = vi.fn();
const deleteUoGPayConnectedApp = vi.fn();

vi.mock("@/app/modules/actions", () => ({
  getPaymentCallbacks: (...args: unknown[]) => getPaymentCallbacks(...args),
  retryPaymentCallback: (...args: unknown[]) => retryPaymentCallback(...args),
  getUoGPayConnectedApps: (...args: unknown[]) => getUoGPayConnectedApps(...args),
  createUoGPayConnectedApp: (...args: unknown[]) => createUoGPayConnectedApp(...args),
  updateUoGPayConnectedApp: (...args: unknown[]) => updateUoGPayConnectedApp(...args),
  rotateUoGPayConnectedAppKey: (...args: unknown[]) => rotateUoGPayConnectedAppKey(...args),
  deleteUoGPayConnectedApp: (...args: unknown[]) => deleteUoGPayConnectedApp(...args),
}));

import { UoGPayConnectedApps } from "./uogpay-connected-apps";

const app = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Student Information System",
  code: "student-information-system",
  site: 1,
  sandbox: false,
  service_ids: null,
  key_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  metrics: { volume: 12, failed: 2, paid: 10, delivered: 11, outstanding: 1 },
  site_code: "UOG",
  site_name: "University of Gondar",
  api_key_prefix: "uogpay_abcd",
  callback_url: "https://sis.example.edu/uogpay/callback",
  return_url: "https://sis.example.edu/apply/return",
  callback_secret_set: true,
  is_active: true,
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
  endpoints: {
    services: "/api/v1/uogpay/integrations/services/",
    create_payment: "/api/v1/uogpay/integrations/payments/",
    payment_status: "/api/v1/uogpay/integrations/payments/{merchant_reference}/",
  },
};

beforeEach(() => {
  getUoGPayConnectedApps.mockReset();
  createUoGPayConnectedApp.mockReset();
  updateUoGPayConnectedApp.mockReset();
  rotateUoGPayConnectedAppKey.mockReset();
  deleteUoGPayConnectedApp.mockReset();
  getUoGPayConnectedApps.mockResolvedValue({
    ok: true,
    data: { results: [app], sandbox: false, services: [{ id: "svc", name: "Tuition", site_id: 1, slug: "tuition" }], sites: [{ id: 1, code: "UOG", name: "University of Gondar" }] },
  });
});

describe("UoGPay connected systems", () => {
  it("lists a connected system without showing the saved key", async () => {
    render(<UoGPayConnectedApps />);
    expect(await screen.findByText(/Authorise an external system to start a UoGPay payment/)).toBeTruthy();
    expect(screen.queryByText(/Let another system/)).toBeNull();
    expect(screen.getByText("Student Information System")).toBeTruthy();
    expect(screen.getByText(/key uogpay_abcd/)).toBeTruthy();
    expect(screen.queryByText(/API key:/)).toBeNull();
    expect(screen.getByText("https://sis.example.edu/uogpay/callback", { exact: false })).toBeTruthy();
  });

  it("shows the new API key and callback secret only after the system is added", async () => {
    createUoGPayConnectedApp.mockResolvedValue({
      ok: true,
      data: { ...app, api_key: "uogpay_once", callback_secret: "callback-once" },
    });
    render(<UoGPayConnectedApps />);
    await screen.findByLabelText("Application name");
    fireEvent.change(screen.getByLabelText("Application name"), { target: { value: "Student Information System" } });
    fireEvent.mouseDown(screen.getByLabelText("UoGPay site"));
    fireEvent.click(await screen.findByRole("option", { name: "University of Gondar" }));
    fireEvent.click(await screen.findByLabelText("Tuition (tuition)"));
    fireEvent.change(screen.getByLabelText("Callback URL"), { target: { value: "https://sis.example.edu/uogpay/callback" } });
    fireEvent.change(screen.getByLabelText("Return URL"), { target: { value: "https://sis.example.edu/apply/return" } });
    fireEvent.click(screen.getByRole("button", { name: "Add connected system" }));
    await waitFor(() => expect(createUoGPayConnectedApp).toHaveBeenCalledWith({
      name: "Student Information System",
      site: 1, sandbox: false, service_ids: ["svc"],
      callback_url: "https://sis.example.edu/uogpay/callback",
      return_url: "https://sis.example.edu/apply/return",
    }));
    expect(await screen.findByText(/API key: uogpay_once/)).toBeTruthy();
    expect(screen.getByText(/Callback secret: callback-once/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy API key" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy callback secret" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(screen.getByRole("button", { name: "Copy integration details" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const instructions = String(writeText.mock.calls[0]?.[0]);
    expect(instructions).toContain(app.endpoints.create_payment);
    expect(instructions).not.toContain("uogpay_once");
    expect(instructions).not.toContain("callback-once");
    fireEvent.click(screen.getByRole("button", { name: "Copy API key" }));
    expect(writeText).toHaveBeenCalledWith("uogpay_once");
    fireEvent.click(screen.getByRole("button", { name: "Copy callback secret" }));
    expect(writeText).toHaveBeenCalledWith("callback-once");
    expect(await screen.findByText("Callback secret copied.")).toBeTruthy();
  });

  it("saves an edited name and callback URL", async () => {
    updateUoGPayConnectedApp.mockResolvedValue({ ok: true, data: { ...app, name: "Admissions portal" } });
    render(<UoGPayConnectedApps />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Edit application name for Student Information System"), { target: { value: "Admissions portal" } });
    fireEvent.change(screen.getByLabelText("Edit callback URL for Student Information System"), { target: { value: "https://admissions.example.edu/uogpay" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateUoGPayConnectedApp).toHaveBeenCalledWith(app.id, {
      name: "Admissions portal",
      site: 1, service_ids: null,
      callback_url: "https://admissions.example.edu/uogpay",
      return_url: app.return_url,
    }));
  });

  it.each([["API key", "api_key"], ["callback secret", "callback_secret"]])("confirms rotation and dismisses the new %s", async (label, credential) => {
    rotateUoGPayConnectedAppKey.mockResolvedValue({ ok: true, data: { ...app, [credential]: "replacement-credential" } });
    render(<UoGPayConnectedApps />);
    fireEvent.click(await screen.findByRole("button", { name: "Rotate " + label }));
    expect(rotateUoGPayConnectedAppKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Replace credential" }));
    expect(await screen.findByText(/replacement-credential/)).toBeTruthy();
    expect(rotateUoGPayConnectedAppKey).toHaveBeenCalledWith(app.id, credential);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(screen.queryByText(/replacement-credential/)).toBeNull();
  });

  it("shows renewal and failure alerts and queues a failed callback", async () => {
    getPaymentCallbacks.mockResolvedValue({ ok: true, data: { has_more: false, results: [
      { merchant_reference: "UGP123", status: "PAID", callback_state: "FAILED", callback_attempts: 2, events: [] },
      { merchant_reference: "UGP456", status: "PAID", callback_state: "DELIVERED", callback_attempts: 1, events: [] },
    ] } });
    retryPaymentCallback.mockResolvedValue({ ok: true, data: { queued: true } });
    render(<UoGPayConnectedApps />);
    expect(await screen.findByText(/API key expires in 7 days/)).toBeTruthy();
    expect(screen.getByText(/Unresolved callbacks across all dates: 1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Callback history" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry callback for UGP123" }));
    expect(screen.queryByText("Retry callback for UGP456")).toBeNull();
    expect(await screen.findByText("Callback queued for UGP123")).toBeTruthy();
    expect(retryPaymentCallback).toHaveBeenCalledWith(app.id, "UGP123");
  });

  it("deletes a connected system after confirmation", async () => {
    deleteUoGPayConnectedApp.mockResolvedValue({ ok: true, data: null });
    getUoGPayConnectedApps
      .mockResolvedValueOnce({ ok: true, data: { results: [app], sandbox: false, services: [{ id: "svc", name: "Tuition", site_id: 1, slug: "tuition" }], sites: [{ id: 1, code: "UOG", name: "University of Gondar" }] } })
      .mockResolvedValueOnce({ ok: true, data: { results: [], sites: [{ id: 1, code: "UOG", name: "University of Gondar" }] } });
    render(<UoGPayConnectedApps />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this connected system?" });
    const confirm = within(dialog).getByRole("button", { name: "Delete" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(deleteUoGPayConnectedApp).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText("Student Information System")).toBeNull());
  });
});
