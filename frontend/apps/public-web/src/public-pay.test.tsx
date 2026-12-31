import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { PublicPayHome, PublicPayService } from "./public-pay";
import { PublicPayPayment, PublicPayTestCheckout, PublicPayVerify, PublicPayVerifyForm, receiptSvgDocument, verifyTarget } from "./public-pay-payment";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/uogpay" }));

const site = { ...EMPTY_SITE, id: 102, name: "University of Gondar", displayName: "University of Gondar", modules: { ...EMPTY_SITE.modules, pay: true } };
const wrap = (node: React.ReactNode) => render(<PublicSiteBrandingProvider site={site}>{node}</PublicSiteBrandingProvider>);

const service = {
  id: "s1", name: "Application Fee", slug: "application-fee", code: "ADM-APP", summary: "Undergraduate application fee.", amount: "250.00",
  currency: "ETB", office: "Admissions", category: { id: "c1", name: "Admissions", slug: "admissions" }, reference_label: "Application ID",
  reference_hint: "", reference_required: true, is_featured: true, description: "One application.", requirements: "Completed application\nApplication ID",
  instructions: "", methods: [{ id: "m1", provider: "CBE", provider_label: "CBE", flow: "OFFLINE", display_name: "CBE Birr", description: "" }],
};

function reply(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body };
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("UoGPay portal", () => {
  it("shows categories, popular services and payment methods", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({
      categories: [{ id: "c1", name: "Admissions", slug: "admissions", description: "Application fees", service_count: 2 }],
      featured: [service], methods: service.methods, service_count: 2,
    })));
    wrap(<PublicPayHome />);
    expect(await screen.findByRole("link", { name: "Admissions: 2 services" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Application Fee" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pay for Application Fee" }).getAttribute("href")).toBe("/uogpay/services/application-fee");
    expect(screen.getAllByText("CBE Birr").length).toBeGreaterThan(0);
  });

  it("walks through the payment workflow step by step", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ categories: [], featured: [], methods: service.methods, service_count: 0 })));
    wrap(<PublicPayHome />);
    const steps = within(screen.getByRole("list", { name: "Payment steps" })).getAllByRole("button");
    expect(steps.map((button) => button.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Choose a service")]));
    expect(steps[0]!.getAttribute("aria-current")).toBe("step");
    fireEvent.click(steps[2]!);
    expect(steps[2]!.getAttribute("aria-current")).toBe("step");
    const detail = document.getElementById("pay-how-detail")!;
    expect(await within(detail).findByText(/Pay with CBE Birr/)).toBeTruthy();
    expect(within(detail).getByRole("link", { name: /My payments/ }).getAttribute("href")).toBe("/uogpay/payments");
    fireEvent.click(steps[3]!);
    expect(within(detail).getByRole("link", { name: /Verify a receipt/ }).getAttribute("href")).toBe("/uogpay/verify");
    expect(screen.getByText("No services yet")).toBeTruthy();
  });

  it("shows a banner slider built from the catalogue", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ categories: [{ ...service.category, description: "", service_count: 2 }], featured: [service], methods: service.methods, service_count: 2 })));
    wrap(<PublicPayHome />);
    const carousel = screen.getByRole("region", { name: "UoGPay highlights" });
    expect(within(carousel).getByRole("heading", { level: 1, name: "Pay university fees online" })).toBeTruthy();
    expect(within(carousel).getByRole("search")).toBeTruthy();
    await screen.findByRole("button", { name: "Show Application Fee" });
    const dots = within(carousel).getAllByRole("button", { name: /^Show / }).map((button) => button.getAttribute("aria-label"));
    expect(dots).toEqual(["Show Pay university fees online", "Show Application Fee", "Show Pay the way that suits you", "Show Every receipt can be checked"]);
    fireEvent.click(within(carousel).getByRole("button", { name: "Show Application Fee" }));
    const slide = within(carousel).getByRole("group", { name: /2 of 4: Application Fee/ });
    expect(slide.getAttribute("aria-hidden")).toBe("false");
      expect(within(slide).getByRole("heading", { level: 1 })).toBeTruthy();
    expect(within(slide).getByRole("link", { name: /Pay now/ }).getAttribute("href")).toBe("/uogpay/services/application-fee");
    fireEvent.click(within(carousel).getByRole("button", { name: "Next slide" }));
    expect(within(carousel).getByRole("group", { name: /3 of 4/ }).getAttribute("aria-hidden")).toBe("false");
  });

  it("explains when UoGPay is not enabled", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ error: {} }, 404)));
    wrap(<PublicPayHome />);
    expect(await screen.findByText(/UoGPay is not enabled for this site/)).toBeTruthy();
  });

  it("validates details and starts one payment with a browser-held key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      if (String(input).endsWith("/checkout/")) return reply({ merchant_reference: "UGP261226ABCDEFGH", status: "PENDING" }, 201);
      return reply(service);
    });
    vi.stubGlobal("fetch", fetchMock);
    wrap(<PublicPayService slug="application-fee" />);
    await screen.findByRole("heading", { name: "Pay for this service" });
    expect(screen.getByText("Completed application")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Enter your full name (first and last name).")).toBeTruthy();
    expect(screen.getByText("Enter your Application ID.")).toBeTruthy();

    fireEvent.change(screen.getByRole("textbox", { name: /Full name/ }), { target: { value: "Abebe Kebede" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Application ID/ }), { target: { value: "APP-1001" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("How would you like to pay?");
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View transfer instructions" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/uogpay\/payments\/UGP261226ABCDEFGH#k=[0-9a-f]{48}$/)));
    const checkout = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/checkout/"))!;
    const body = JSON.parse(String(checkout[1]!.body));
    expect(body).toMatchObject({ service: "application-fee", method: "m1", customer_name: "Abebe Kebede", customer_reference: "APP-1001" });
    expect(body.idempotency_key).toMatch(/^[0-9a-f]{32}$/);
    expect(body.access_key).toMatch(/^[0-9a-f]{48}$/);
    const stored = JSON.parse(window.localStorage.getItem("uogpay.payments")!);
    expect(stored[0]).toMatchObject({ reference: "UGP261226ABCDEFGH", key: body.access_key });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/start/"))).toBe(false);
  });

  it("opens the gateway from the method screen without a separate confirmation", async () => {
    const online = { ...service, methods: [{ id: "m2", provider: "CHAPA", provider_label: "Chapa", flow: "ONLINE", display_name: "Chapa", description: "" }] };
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      if (String(input).endsWith("/checkout/")) return reply({ merchant_reference: "UGP261226ABCDEFGH", status: "PENDING" }, 201);
      if (String(input).endsWith("/start/")) return reply({ checkout_url: "https://checkout.chapa.global/CHTEST1" });
      return reply(online);
    });
    vi.stubGlobal("fetch", fetchMock);
    wrap(<PublicPayService slug="application-fee" />);
    await screen.findByRole("heading", { name: "Pay for this service" });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByRole("textbox", { name: /Full name/ }), { target: { value: "Abebe Kebede" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Application ID/ }), { target: { value: "APP-1001" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("How would you like to pay?");
    expect(screen.queryByText("Review and confirm")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pay ETB 250.00 with Chapa" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.chapa.global/CHTEST1"));
    expect(push).not.toHaveBeenCalled();
    const start = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/start/"))!;
    expect((start[1]!.headers as Record<string, string>)["X-UoGPay-Key"]).toMatch(/^[0-9a-f]{48}$/);
  });
});

const pending = {
  merchant_reference: "UGP261226ABCDEFGH", status: "PENDING", status_label: "Awaiting payment", service_name: "Application Fee", category_name: "Admissions",
  service_slug: "application-fee", amount: "250.00", currency: "ETB", customer_name: "Abebe Kebede", customer_reference: "APP-1001", reference_label: "Application ID",
  method: { id: "m1", provider: "CBE", provider_label: "CBE", flow: "OFFLINE", display_name: "CBE Birr", description: "" }, flow: "OFFLINE",
  offline: { instructions: "Keep the SMS.", account_name: "University of Gondar", account_number: "1000123456789" }, submitted_reference: "",
  receipt_number: "", paid_at: null, expires_at: "2026-12-26T12:00:00Z", created_at: "2026-12-26T10:00:00Z", failure_reason: "",
};
const receipt = {
  receipt_number: "UOG-2026-000001", status: "PAID", status_label: "Paid", issuer: "University of Gondar", customer_name: "Abebe Kebede",
  customer_reference: "APP-1001", reference_label: "Application ID", category_name: "Admissions", service_name: "Application Fee", amount: "250.00",
  currency: "ETB", method: "CBE Birr", provider_reference: "FT26360ABC12", merchant_reference: "UGP261226ABCDEFGH", paid_at: "2026-12-26T10:30:00Z",
  verify_url: "https://uog.example/uogpay/verify/tok_abcdefghijklmnop", qr_svg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>", verify_code: "7KQ4-M2XR-9PDA",
};

describe("UoGPay payment page", () => {
  it.each(["ONLINE", "OFFLINE"])("hands off a connected app payment directly for %s", async flow => {
    const reference = pending.merchant_reference;
    const key = "k".repeat(48);
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference, key }]));
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, hash: "" });
    const method = { ...pending.method, flow, display_name: flow === "ONLINE" ? "Chapa" : "Bank" };
    const mock = vi.fn(async (url: RequestInfo, init?: RequestInit) => {
      if (String(url).endsWith("/method/")) return reply({ ...pending, method, flow });
      if (String(url).endsWith("/start/")) return reply({ checkout_url: "https://checkout.chapa.global/example" });
      return reply({ ...pending, method: null, flow: "", methods: [method] });
    });
    vi.stubGlobal("fetch", mock);
    wrap(<PublicPayPayment reference={reference} />);
    fireEvent.click(await screen.findByRole("button", { name: flow === "ONLINE" ? "Pay with Chapa" : "View Bank instructions" }));
    if (flow === "ONLINE") {
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.chapa.global/example"));
    } else {
      expect(await screen.findByText("1000123456789")).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
    }
    expect(mock.mock.calls.filter(([url]) => String(url).endsWith("/method/"))).toHaveLength(1);
    expect(mock.mock.calls.filter(([url]) => String(url).endsWith("/start/"))).toHaveLength(flow === "ONLINE" ? 1 : 0);
  });

  it("does not restart checkout when an unpaid transaction is reopened", async () => {
    const reference = pending.merchant_reference;
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference, key: "k".repeat(48) }]));
    const mock = vi.fn(async (_url: RequestInfo, _init?: RequestInit) =>
      reply({ ...pending, flow: "ONLINE", can_cancel: true, method: { ...pending.method, provider_label: "Chapa", flow: "ONLINE" } }));
    vi.stubGlobal("fetch", mock);
    wrap(<PublicPayPayment reference={reference} />);
    expect(await screen.findByRole("button", { name: "Resume with Chapa" })).toBeTruthy();
    expect(mock.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });

  it("needs the access key held on this device", async () => {
    vi.stubGlobal("fetch", vi.fn());
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    expect(await screen.findByText(/could not open this payment on this device/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows transfer details and submits the customer's transaction reference with the key header", async () => {
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference: "UGP261226ABCDEFGH", key: "k".repeat(48), service: "Application Fee", amount: "250.00", currency: "ETB", created: "" }]));
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      if (String(input).endsWith("/reference/")) return reply({ ...pending, status: "AWAITING_VERIFICATION", status_label: "Awaiting verification", submitted_reference: "FT26360ABC12" });
      return reply(pending);
    });
    vi.stubGlobal("fetch", fetchMock);
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    expect(await screen.findByText("1000123456789")).toBeTruthy();
    expect((fetchMock.mock.calls[0]![1]!.headers as Record<string, string>)["X-UoGPay-Key"]).toBe("k".repeat(48));
    fireEvent.change(screen.getByRole("textbox", { name: /Transaction reference/ }), { target: { value: "FT26360ABC12" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText(/The finance office will check it/)).toBeTruthy();
  });

  it("does not offer a second checkout after an uncertain start", async () => {
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference: "UGP261226ABCDEFGH", key: "k".repeat(48) }]));
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ...pending, flow: "ONLINE", awaiting_provider: true, can_cancel: false })));
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    expect(await screen.findByText("Checking with the payment provider")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Resume with|Cancel payment/ })).toBeNull();
  });

  it("opens the receipt from the gateway return link", async () => {
    const token = "r".repeat(43);
    window.history.replaceState(null, "", `/uogpay/payments/UGP261226ABCDEFGH#r=${token}`);
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => String(input).endsWith("/receipt/") ? reply(receipt)
      : reply({ ...pending, status: "PAID", status_label: "Paid", receipt_number: "UOG-2026-000001", paid_at: receipt.paid_at }));
    vi.stubGlobal("fetch", fetchMock);
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    expect(await screen.findByRole("article", { name: "UOG-2026-000001" })).toBeTruthy();
    expect((fetchMock.mock.calls[0]![1]!.headers as Record<string, string>)["X-UoGPay-Return"]).toBe(token);
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    expect(window.localStorage.getItem("uogpay.payments") || "").not.toContain(token);
    window.sessionStorage.removeItem("uogpay.return.UGP261226ABCDEFGH");
  });

  it("shows the receipt with QR verification once paid", async () => {
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference: "UGP261226ABCDEFGH", key: "k".repeat(48), service: "", amount: "", currency: "ETB", created: "" }]));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => String(input).endsWith("/receipt/") ? reply(receipt)
      : reply({ ...pending, status: "PAID", status_label: "Paid", receipt_number: "UOG-2026-000001", paid_at: receipt.paid_at })));
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    const article = await screen.findByRole("article", { name: "UOG-2026-000001" });
    expect(within(article).getByText("FT26360ABC12")).toBeTruthy();
    expect(within(article).getByText("Service category")).toBeTruthy();
    expect(within(article).getAllByText("Admissions").length).toBeGreaterThan(0);
    expect(within(article).getByText("Service name")).toBeTruthy();
    expect(within(article).getAllByText("Application Fee").length).toBeGreaterThan(0);
    expect(within(article).getByRole("img", { name: /QR code to verify receipt/ })).toBeTruthy();
    expect(receiptSvgDocument(receipt, "#003a70")).toContain("Service category");
    expect(receiptSvgDocument(receipt, "#003a70")).toContain("Service name");
    expect(within(article).getByText("7KQ4-M2XR-9PDA")).toBeTruthy();
    expect(within(article).getByText(/enter the verification code at uog\.example\/uogpay\/verify/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print or save as PDF" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download image" })).toBeTruthy();
  });

  it("escapes customer text in the downloadable receipt image", () => {
    const svg = receiptSvgDocument({ ...receipt, customer_name: "<script>x</script>" }, "#003a70");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("7KQ4-M2XR-9PDA");
  });
});

describe("UoGPay receipt verification", () => {
  it("confirms a genuine receipt without personal details", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ valid: true, receipt_number: "UOG-2026-000001", status_label: "Paid", payer: "Abebe K.",
      service_name: "Application Fee", category_name: "Admissions", amount: "250.00", currency: "ETB", paid_at: receipt.paid_at, method: "CBE Birr" })));
    wrap(<PublicPayVerify token="tok_abcdefghijklmnop" />);
    expect(await screen.findByText("Genuine UoGPay receipt")).toBeTruthy();
    expect(screen.getByText("Abebe K.")).toBeTruthy();
    expect(screen.getByText("Service category")).toBeTruthy();
    expect(screen.getByText("Admissions")).toBeTruthy();
    expect(screen.getByText("Service name")).toBeTruthy();
    expect(screen.getByText("Application Fee")).toBeTruthy();
  });

  it("reads a scanned link, a link token or a typed code", () => {
    expect(verifyTarget("https://uog.example/uogpay/verify/tok_abcdefghijklmnop")).toBe("tok_abcdefghijklmnop");
    expect(verifyTarget("https://uog.example/pay/verify/tok_abcdefghijklmnop")).toBe("tok_abcdefghijklmnop");
    expect(verifyTarget(" 7kq4 m2xr 9pda ")).toBe("7KQ4-M2XR-9PDA");
    expect(verifyTarget("7KQ4M2XR9PDA")).toBe("7KQ4-M2XR-9PDA");
    expect(verifyTarget("ABCD-EFGH-OIL0")).toBe("ABCD-EFGH-0110");
    expect(verifyTarget("ABCD-EFGH-UUUU")).toBe("");
    expect(verifyTarget("https://example.com/other")).toBe("");
  });

  it("opens the result for a typed code and rejects anything else", () => {
    wrap(<PublicPayVerifyForm />);
    const field = screen.getByLabelText("Verification code or link");
    fireEvent.change(field, { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByText(/Enter the 12-character code/)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "7kq4-m2xr-9pda" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(push).toHaveBeenCalledWith("/uogpay/verify/7KQ4-M2XR-9PDA");
    // jsdom has no BarcodeDetector, so the page points to the phone's camera app instead of offering in-page scanning.
    expect(screen.queryByRole("button", { name: "Scan with camera" })).toBeNull();
    expect(screen.getByText(/Open your phone's camera app/)).toBeTruthy();
  });

  it("warns when a receipt is not recognised", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ error: {} }, 404)));
    wrap(<PublicPayVerify token="tok_abcdefghijklmnop" />);
    expect(await screen.findByText("Receipt not recognised")).toBeTruthy();
  });
});


describe("UoGPay test mode", () => {
  it("marks test receipts on screen and in the downloaded image", async () => {
    window.localStorage.setItem("uogpay.payments", JSON.stringify([{ reference: "UGP261226ABCDEFGH", key: "k".repeat(48), service: "", amount: "", currency: "ETB", created: "" }]));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => String(input).endsWith("/receipt/") ? reply({ ...receipt, is_test: true, receipt_number: "TEST-UGP261226ABCDEFGH" })
      : reply({ ...pending, status: "PAID", status_label: "Paid", receipt_number: "TEST-UGP261226ABCDEFGH", paid_at: receipt.paid_at, is_test: true })));
    wrap(<PublicPayPayment reference="UGP261226ABCDEFGH" />);
    expect(await screen.findByText(/TEST RECEIPT · NOT A REAL PAYMENT/)).toBeTruthy();
    expect(screen.getByText(/Test payment\. UoGPay is in test mode/)).toBeTruthy();
    expect(receiptSvgDocument({ ...receipt, is_test: true }, "#003a70")).toContain("TEST receipt");
  });

  it("verifies a test receipt as not a real payment", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ valid: true, test: true, receipt_number: "TEST-UGP1", status_label: "Paid", payer: "A.", service_name: "Application Fee",
      category_name: "Admissions", amount: "250.00", currency: "ETB", paid_at: receipt.paid_at, method: "Telebirr" })));
    wrap(<PublicPayVerify token="7KQ4-M2XR-9PDA" />);
    expect(await screen.findByText("Test receipt: not a real payment")).toBeTruthy();
    expect(screen.getByText("Service category")).toBeTruthy();
    expect(screen.getByText("Admissions")).toBeTruthy();
    expect(screen.getByText("Service name")).toBeTruthy();
    expect(screen.getByText("Application Fee")).toBeTruthy();
    expect(screen.queryByText("Genuine UoGPay receipt")).toBeNull();
  });

  it("simulates the provider outcome on the test checkout page", async () => {
    window.history.replaceState(null, "", "/uogpay/test-checkout/UGP1?t=tok123");
    const fetchMock = vi.fn(async (_input: RequestInfo, init?: RequestInit) => init?.method === "POST"
      ? reply({ status: "PAID", return_url: "/uogpay/payments/UGP1" })
      : reply({ merchant_reference: "UGP1", status: "PENDING", status_label: "Pending", service_name: "Application Fee", amount: "250.00", currency: "ETB", method: "Telebirr", return_url: "/uogpay/payments/UGP1" }));
    vi.stubGlobal("fetch", fetchMock);
    wrap(<PublicPayTestCheckout reference="UGP1" />);
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/test-checkout/UGP1/?t=tok123");
    fireEvent.click(await screen.findByRole("button", { name: "Simulate successful payment" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/uogpay/payments/UGP1"));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ t: "tok123", outcome: "PAID" });
    expect(screen.getByText(/Telebirr \(simulated\)/)).toBeTruthy();
  });
});
