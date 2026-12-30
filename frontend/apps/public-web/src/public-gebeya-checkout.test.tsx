import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { PublicGebeyaCheckout } from "./public-gebeya";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/gebeya/checkout" }));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Shop payment handoff", () => {
  it.each(["online", "offline", "timeout", "invalid", "recovery"])("handles %s without creating another payment", async scenario => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const flow = scenario === "offline" ? "OFFLINE" : "ONLINE";
    const product = { name: "Book", slug: "book", price: "25.00", kind: "MERCHANDISE", available: 4 };
    const method = { id: "m1", display_name: "Selected provider", flow, is_test: true };
    const payment = { merchant_reference: "UGP123", status: "PENDING", flow };
    const gateway = "https://checkout.chapa.global/checkout-test";
    localStorage.setItem("uoggebeya.cart", JSON.stringify([{ ...product, quantity: 1, image: "" }]));
    if (scenario === "recovery") sessionStorage.setItem("uoggebeya.pending", "a".repeat(64));
    const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/products/book/")) return response(product);
      if (path.endsWith("/checkout/")) return response({
        reference: "GBY123", access_key: "order-key", payment_access_key: "payment-key",
        total: "25.00", currency: "ETB", payment,
      });
      if (path.endsWith("/start/")) {
        if (scenario === "timeout") throw new Error("Network failure");
        return response({ checkout_url: scenario === "invalid" ? "//invalid.example" : gateway });
      }
      return response({ settings: { pickup_enabled: true }, pay_methods: [method] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const site = { ...EMPTY_SITE, id: 102, modules: { ...EMPTY_SITE.modules, gebeya: true, pay: true } };
    render(<PublicSiteBrandingProvider site={site}><PublicGebeyaCheckout /></PublicSiteBrandingProvider>);
    if (scenario === "recovery") {
      fireEvent.click(await screen.findByRole("button", { name: "Check order" }));
    } else {
      await screen.findByText(/Test payment/);
      fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: "Customer" } });
      fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0911000000" } });
      fireEvent.click(screen.getByRole("button", { name: /Place order/ }));
    }
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(assign).toHaveBeenCalledWith(scenario === "online" ? gateway : "/uogpay/payments/UGP123#k=payment-key");
    const starts = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/payments/UGP123/start/"));
    expect(starts).toHaveLength(["offline", "recovery"].includes(scenario) ? 0 : 1);
    if (starts.length) expect(starts[0][1]).toMatchObject({ method: "POST", headers: { "X-UoGPay-Key": "payment-key" } });
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/checkout/"))).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("uogpay.payments")!)[0].key).toBe("payment-key");
  });
});
