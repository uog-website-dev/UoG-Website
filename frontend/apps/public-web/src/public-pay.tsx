"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Pagination from "@mui/material/Pagination";
import Skeleton from "@mui/material/Skeleton";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Stepper from "@mui/material/Stepper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePublicSiteBranding } from "@uog/ui";
import {
  PayPage, apiFieldErrors, apiMessage, cardSx, formatMoney, lines, payFetch, randomToken, rememberPayment, visuallyHidden,
  type PayCategory, type PayMethod, type PayService, type PayTransaction,
} from "@/public-pay-shared";
import { PublicPayHero, payHeroSlides } from "@/public-pay-hero";
import { PayCategories, PayMethodsAndHelp, PayPopular, PayWorkflow } from "@/public-pay-home-sections";
import { MOTION } from "@/public-motion";

const PAGE_SIZE = 12;
const SORTS = [
  { value: "category", label: "Category" },
  { value: "name", label: "Name (A–Z)" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

function Unavailable() {
  return (
    <PayPage title="UoGPay" intro="Online payment is not available on this site.">
      <Alert severity="info">UoGPay is not enabled for this site. Contact the university office for payment options.</Alert>
    </PayPage>
  );
}

export function ServiceCard({ service }: { service: PayService }) {
  return (
    <Box component="article" sx={{
      ...cardSx, p: 0, position: "relative", display: "flex", flexDirection: "column", overflow: "hidden", transition: "box-shadow .2s ease, transform .2s ease",
      "&:hover, &:focus-within": { boxShadow: "0 10px 28px rgba(10,30,60,.12)", transform: "translateY(-2px)" },
      "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover, &:focus-within": { transform: "none" } },
    }}>
      <Box sx={{ p: 2.5, display: "grid", gap: 1, flex: 1 }}>
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "primary.main" }}>
          {service.category.name}
        </Typography>
        <Typography component="h3" sx={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25 }}>
          <Link href={`/uogpay/services/${service.slug}`} style={{ color: "inherit", textDecoration: "none" }}>
            {service.name}
            <Box component="span" sx={{ position: "absolute", inset: 0 }} aria-hidden />
          </Link>
        </Typography>
        {service.summary ? <Typography variant="body2" color="text.secondary">{service.summary}</Typography> : null}
      </Box>
      <Box sx={{ px: 2.5, py: 1.75, borderTop: 1, borderColor: "divider", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, bgcolor: "#fafbfc", position: "relative", zIndex: 1 }}>
        <Typography sx={{ fontWeight: 800, fontSize: 18 }}>{formatMoney(service.amount, service.currency)}</Typography>
        <Button component={Link} href={`/uogpay/services/${service.slug}`} variant="contained" size="small" aria-label={`Pay for ${service.name}`}>Pay now</Button>
      </Box>
    </Box>
  );
}

function CardGrid({ children }: { children: React.ReactNode }) {
  return <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2, minmax(0,1fr))", lg: "repeat(3, minmax(0,1fr))" } }}>{children}</Box>;
}

function SearchBox({ initial = "", onSearch, autoFocus = false }: { initial?: string; onSearch: (value: string) => void; autoFocus?: boolean }) {
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial]);
  return (
    <Box component="form" role="search" onSubmit={(event: FormEvent) => { event.preventDefault(); onSearch(value.trim()); }}
      sx={{ display: "flex", gap: 1, bgcolor: "background.paper", borderRadius: 2.5, p: .75, boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxWidth: 640 }}>
      <TextField value={value} onChange={(event) => setValue(event.target.value)} placeholder="Search services, e.g. application fee or transcript"
        inputProps={{ "aria-label": "Search payment services" }} size="small" fullWidth autoFocus={autoFocus}
        sx={{ "& fieldset": { border: 0 } }}
        InputProps={{ startAdornment: <InputAdornment position="start"><Box component="span" aria-hidden sx={{ fontSize: 18 }}>⌕</Box></InputAdornment> }} />
      <Button type="submit" variant="contained" color="secondary" sx={{ px: 3, fontWeight: 800 }}>Search</Button>
    </Box>
  );
}

export function PublicPayHome() {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const [data, setData] = useState<{ categories: PayCategory[]; featured: PayService[]; methods: PayMethod[]; service_count: number } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");

  useEffect(() => {
    let active = true;
    payFetch<typeof data>("/").then((result) => {
      if (!active) return;
      if (result.status === 404) setState("missing");
      else if (!result.ok || !result.body) setState("error");
      else { setData(result.body); setState("ready"); }
    }).catch(() => active && setState("error"));
    return () => { active = false; };
  }, []);

  const slides = useMemo(() => payHeroSlides(data), [data]);
  if (state === "missing") return <Unavailable />;
  const search = (q: string) => router.push(q ? `/uogpay/services?q=${encodeURIComponent(q)}` : "/uogpay/services");

  return (
    <PayPage title="Pay university fees online"
      banner={<PublicPayHero slides={slides} eyebrow={site.displayName} search={<SearchBox onSearch={search} />} />}>
      {state === "error" ? <Alert severity="error" sx={{ mb: 3 }}>UoGPay could not be loaded. Refresh the page to try again.</Alert> : null}

      <Box sx={MOTION}>
        <PayWorkflow methods={data?.methods ?? []} />
        <PayCategories categories={data?.categories ?? []} total={data?.service_count ?? 0} loading={state === "loading"} />
        <PayPopular services={data?.featured ?? []} />
        <PayMethodsAndHelp methods={data?.methods ?? []} />
      </Box>
    </PayPage>
  );
}

export function PublicPayServices({ initial }: { initial: { q: string; category: string; sort: string; page: number } }) {
  const [filters, setFilters] = useState(initial);
  const [categories, setCategories] = useState<PayCategory[]>([]);
  const [result, setResult] = useState<{ count: number; results: PayService[] } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const resultsRef = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);

  useEffect(() => {
    payFetch<{ categories: PayCategory[] }>("/").then((reply) => {
      if (reply.status === 404) setState("missing");
      else if (reply.body) setCategories(reply.body.categories);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.category) params.set("category", filters.category);
    if (filters.sort && filters.sort !== "category") params.set("sort", filters.sort);
    if (filters.page > 1) params.set("page", String(filters.page));
    const query = params.toString();
    window.history.replaceState(null, "", `/uogpay/services${query ? `?${query}` : ""}`);
    params.set("page_size", String(PAGE_SIZE));
    if (!params.has("sort")) params.set("sort", filters.sort || "category");
    setState((current) => (current === "missing" ? current : "loading"));
    payFetch<{ count: number; results: PayService[] }>(`/services/?${params}`, { signal: controller.signal }).then((reply) => {
      if (reply.status === 404) { setState("missing"); return; }
      if (!reply.ok || !reply.body) { setState("error"); return; }
      setResult(reply.body);
      setState("ready");
      if (!firstLoad.current) resultsRef.current?.focus({ preventScroll: true });
      firstLoad.current = false;
    }).catch((error: unknown) => { if ((error as Error)?.name !== "AbortError") setState("error"); });
    return () => controller.abort();
  }, [filters]);

  if (state === "missing") return <Unavailable />;
  const pages = result ? Math.max(1, Math.ceil(result.count / PAGE_SIZE)) : 1;
  const activeCategory = categories.find((row) => row.slug === filters.category);
  const from = result && result.count ? (filters.page - 1) * PAGE_SIZE + 1 : 0;
  const to = result ? Math.min(filters.page * PAGE_SIZE, result.count) : 0;

  return (
    <PayPage title={activeCategory ? activeCategory.name : "Payment services"} back={{ href: "/uogpay", label: "UoGPay home" }}
      intro={activeCategory?.description || "Search for the fee you need, then pay online and get a receipt."}>
      <Box sx={{ ...cardSx, mb: 3, display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)" }, alignItems: "start" }}>
        <Box component="form" role="search" onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("q") || "").trim();
          setFilters((current) => ({ ...current, q: value, page: 1 }));
        }} sx={{ display: "flex", gap: 1 }}>
          <TextField name="q" key={filters.q} defaultValue={filters.q} label="Search services" size="small" fullWidth />
          <Button type="submit" variant="contained">Search</Button>
        </Box>
        <TextField select size="small" label="Category" value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value, page: 1 }))}>
          <MenuItem value="">All categories</MenuItem>
          {categories.map((row) => <MenuItem key={row.id} value={row.slug}>{row.name} ({row.service_count})</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Sort by" value={filters.sort || "category"} onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value, page: 1 }))}>
          {SORTS.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
        </TextField>
      </Box>

      <Box ref={resultsRef} tabIndex={-1} sx={{ outline: "none" }}>
        <Box role="status" aria-live="polite" sx={{ mb: 2, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
          <Typography color="text.secondary">
            {state === "loading" ? "Loading services…" : result ? (result.count ? `Showing ${from}–${to} of ${result.count} services` : "No services found") : ""}
            {filters.q ? ` for “${filters.q}”` : ""}
          </Typography>
          {(filters.q || filters.category) ? (
            <Button size="small" onClick={() => setFilters({ q: "", category: "", sort: filters.sort, page: 1 })}>Clear filters</Button>
          ) : null}
        </Box>
        {state === "error" ? <Alert severity="error">Services could not be loaded. Try again.</Alert> : null}
        {state === "loading" && !result ? (
          <CardGrid>{[0, 1, 2, 3, 4, 5].map((key) => <Skeleton key={key} variant="rounded" height={190} />)}</CardGrid>
        ) : result && result.results.length ? (
          <Box sx={{ opacity: state === "loading" ? .55 : 1, transition: "opacity .15s" }}>
            <CardGrid>{result.results.map((service) => <ServiceCard key={service.id} service={service} />)}</CardGrid>
          </Box>
        ) : result ? (
          <Box sx={{ ...cardSx, textAlign: "center", py: 6 }}>
            <Typography sx={{ fontWeight: 800, mb: 1 }}>No services match your search</Typography>
            <Typography color="text.secondary">Try another word, or browse all categories.</Typography>
          </Box>
        ) : null}
        {pages > 1 ? (
          <Box component="nav" aria-label="Service pages" sx={{ display: "flex", justifyContent: "center", mt: 4 }}>
            <Pagination count={pages} page={filters.page} onChange={(_event, page) => setFilters((current) => ({ ...current, page }))} color="primary" shape="rounded" />
          </Box>
        ) : null}
      </Box>
    </PayPage>
  );
}

interface Details { customer_name: string; customer_reference: string; customer_phone: string; customer_email: string }

function SummaryRow({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
      <Typography component="dt" color="text.secondary" sx={{ fontSize: 14 }}>{label}</Typography>
      <Typography component="dd" sx={{ m: 0, fontWeight: strong ? 800 : 600, fontSize: strong ? 18 : 14, textAlign: "right", overflowWrap: "anywhere" }}>{value}</Typography>
    </Box>
  );
}

type CheckoutKeys = { idempotency: string; access: string; fingerprint: string };

function checkoutStore(slug: string) {
  return `uogpay.checkout.${slug}`;
}

function readCheckoutKeys(slug: string): CheckoutKeys | null {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(checkoutStore(slug)) || "null") as CheckoutKeys | null;
    if (parsed && parsed.idempotency && parsed.access && parsed.fingerprint) return parsed;
  } catch { /* storage unavailable: this page view still keeps the key in memory */ }
  return null;
}

function writeCheckoutKeys(slug: string, keys: CheckoutKeys) {
  try { window.sessionStorage.setItem(checkoutStore(slug), JSON.stringify(keys)); } catch { /* the in-memory key still covers a retry on this page */ }
}

function clearCheckoutKeys(slug: string) {
  try { window.sessionStorage.removeItem(checkoutStore(slug)); } catch { /* ignore */ }
}

function Checkout({ service }: { service: PayService }) {
  const router = useRouter();
  const methods = service.methods ?? [];
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState<Details>({ customer_name: "", customer_reference: "", customer_phone: "", customer_email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [methodId, setMethodId] = useState(methods.length === 1 ? methods[0]!.id : "");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  // One checkout attempt = one idempotency key, kept across a refresh so a lost reply cannot start a second payment.
  const keys = useMemo(() => ({ idempotency: "", access: "", fingerprint: "" }), []);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const method = methods.find((row) => row.id === methodId);
  const referenceLabel = service.reference_label || "Reference";

  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [step]);

  function validateDetails(): boolean {
    const next: Record<string, string> = {};
    const name = details.customer_name.trim().replace(/\s+/g, " ");
    if (name.split(" ").length < 2 || name.length < 3) next.customer_name = "Enter your full name (first and last name).";
    if (service.reference_required && !details.customer_reference.trim()) next.customer_reference = `Enter your ${referenceLabel}.`;
    if (details.customer_phone && !/^\+?[0-9 ]{9,16}$/.test(details.customer_phone.trim())) next.customer_phone = "Enter a valid phone number, e.g. 0911 234 567.";
    if (details.customer_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.customer_email.trim())) next.customer_email = "Enter a valid email address.";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function pay() {
    if (!method || busy) return;
    setBusy(true);
    setFailure("");
    const fingerprint = [service.slug, method.id, details.customer_name.trim(), details.customer_reference.trim(), details.customer_phone.trim(), details.customer_email.trim()].join("|");
    const saved = readCheckoutKeys(service.slug);
    if (saved && saved.fingerprint === fingerprint) {
      keys.idempotency = saved.idempotency;
      keys.access = saved.access;
    } else if (!keys.idempotency || keys.fingerprint !== fingerprint) {
      keys.idempotency = randomToken(16);
      keys.access = randomToken(24);
    }
    keys.fingerprint = fingerprint;
    writeCheckoutKeys(service.slug, { idempotency: keys.idempotency, access: keys.access, fingerprint });
    try {
      const reply = await payFetch<PayTransaction>("/checkout/", {
        method: "POST",
        body: JSON.stringify({
          service: service.slug, method: method.id, customer_name: details.customer_name.trim(),
          customer_reference: details.customer_reference.trim(), customer_phone: details.customer_phone.trim(),
          customer_email: details.customer_email.trim(), idempotency_key: keys.idempotency, access_key: keys.access,
        }),
      });
      if (!reply.ok || !reply.body) {
        const fields = apiFieldErrors(reply.body);
        if (fields.customer_name || fields.customer_reference || fields.customer_phone || fields.customer_email) {
          setErrors(fields);
          setStep(0);
        }
        // A validation error created nothing. Keep the key when the reply was lost or the server refused for another reason.
        if (reply.status === 400 && (fields.customer_name || fields.customer_reference || fields.customer_phone || fields.customer_email || fields.service || fields.method)) {
          keys.idempotency = "";
          keys.access = "";
          clearCheckoutKeys(service.slug);
        }
        setFailure(reply.status === 429 ? "Too many attempts. Wait a minute and try again." : apiMessage(reply.body, "The payment could not be started. Try again."));
        return;
      }
      rememberPayment({ reference: reply.body.merchant_reference, key: keys.access, service: service.name, amount: service.amount, currency: service.currency, created: new Date().toISOString() });
      clearCheckoutKeys(service.slug);
      const paymentPage = `/uogpay/payments/${reply.body.merchant_reference}#k=${keys.access}`;
      if (method.flow === "ONLINE") {
        const started = await payFetch<{ checkout_url: string }>(`/payments/${encodeURIComponent(reply.body.merchant_reference)}/start/`, { method: "POST" }, keys.access);
        const url = started.body?.checkout_url ?? "";
        if (started.ok && (/^https:\/\//.test(url) || url.startsWith("/uogpay/test-checkout/"))) {
          window.location.assign(url);
          return;
        }
        // The order exists. The payment page can open the gateway again.
      }
      router.push(paymentPage);
    } catch {
      setFailure("You appear to be offline. Check your connection and press Confirm again — you will not be charged twice.");
    } finally {
      setBusy(false);
    }
  }

  if (!methods.length) {
    return <Alert severity="info">Online payment for this service is not open yet. Contact {service.office || "the responsible office"} for other ways to pay.</Alert>;
  }

  const field = (name: keyof Details, hint?: string) => ({
    name,
    value: details[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setDetails((current) => ({ ...current, [name]: event.target.value })); setErrors((current) => ({ ...current, [name]: "" })); },
    error: Boolean(errors[name]),
    helperText: errors[name] || hint,
    fullWidth: true,
  });

  return (
    <Box>
      <Stepper activeStep={step} alternativeLabel sx={{ mb: 3, "& .MuiStepLabel-label": { fontSize: 13 } }}>
        {["Your details", "Payment method", "Review"].map((label) => <Step key={label}><StepLabel>{label}</StepLabel></Step>)}
      </Stepper>
      <Typography ref={headingRef} tabIndex={-1} component="h3" sx={{ fontWeight: 800, fontSize: 18, mb: 2, outline: "none" }}>
        {["Who is paying?", "How would you like to pay?", "Review and confirm"][step]}
      </Typography>
      {failure ? <Alert severity="error" sx={{ mb: 2 }} role="alert">{failure}</Alert> : null}

      {step === 0 ? (
        <Box component="form" noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); if (validateDetails()) setStep(1); }} sx={{ display: "grid", gap: 2 }}>
          <TextField {...field("customer_name", "As it should appear on the receipt.")} label="Full name" required autoComplete="name" />
          <TextField {...field("customer_reference", service.reference_hint || (service.reference_required ? undefined : "Optional, e.g. student ID or application ID."))} label={referenceLabel} required={service.reference_required} />
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))" } }}>
            <TextField {...field("customer_phone")} label="Phone (optional)" type="tel" autoComplete="tel" inputProps={{ inputMode: "tel" }} />
            <TextField {...field("customer_email")} label="Email (optional)" type="email" autoComplete="email" />
          </Box>
          <Button type="submit" variant="contained" size="large">Continue</Button>
        </Box>
      ) : null}

      {step === 1 ? (
        <Box sx={{ display: "grid", gap: 1.5 }}>
          <Box role="radiogroup" aria-label="Payment method" sx={{ display: "grid", gap: 1.25 }}>
            {methods.map((row) => {
              const selected = row.id === methodId;
              return (
                <Box key={row.id} component="label" sx={{
                  display: "flex", gap: 1.5, alignItems: "flex-start", p: 1.75, borderRadius: 2, cursor: "pointer",
                  border: 2, borderColor: selected ? "primary.main" : "divider", bgcolor: selected ? "rgba(0,60,120,.04)" : "background.paper",
                  "&:focus-within": { outline: "3px solid", outlineColor: "secondary.main", outlineOffset: 2 },
                }}>
                  <input type="radio" name="pay-method" value={row.id} checked={selected} onChange={() => setMethodId(row.id)} style={{ marginTop: 4, accentColor: "currentColor" }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 800 }}>{row.display_name}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {row.description || (row.flow === "ONLINE" ? `Pay instantly in ${row.provider_label}.` : "Transfer the amount, then enter your transaction reference for verification.")}
                    </Typography>
                  </Box>
                </Box>
              );
            })}
          </Box>
          <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
            <Button onClick={() => setStep(0)}>Back</Button>
            <Button variant="contained" size="large" disabled={!method} onClick={() => setStep(2)} sx={{ flex: 1 }}>Continue</Button>
          </Box>
        </Box>
      ) : null}

      {step === 2 && method ? (
        <Box sx={{ display: "grid", gap: 2 }}>
          <Box component="dl" sx={{ m: 0, border: 1, borderColor: "divider", borderRadius: 2, px: 2 }}>
            <SummaryRow label="Service" value={service.name} />
            <SummaryRow label="Category" value={service.category.name} />
            <SummaryRow label="Paid by" value={details.customer_name.trim()} />
            {details.customer_reference.trim() ? <SummaryRow label={referenceLabel} value={details.customer_reference.trim()} /> : null}
            <SummaryRow label="Payment method" value={method.display_name} />
            <SummaryRow label="Amount to pay" value={formatMoney(service.amount, service.currency)} strong />
          </Box>
          <FormControlLabel control={<Checkbox checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />}
            label="I confirm these details are correct. Payments are for the service shown and are subject to the university's refund rules." />
          <Box sx={{ display: "flex", gap: 1 }}>
            <Button onClick={() => setStep(1)} disabled={busy}>Back</Button>
            <Button variant="contained" size="large" disabled={!confirmed || busy} onClick={() => void pay()} sx={{ flex: 1, fontWeight: 800 }}
              startIcon={busy ? <CircularProgress size={18} color="inherit" /> : null}>
              {busy ? (method.flow === "ONLINE" ? `Opening ${method.provider_label}…` : "Starting payment…") : `Confirm and pay ${formatMoney(service.amount, service.currency)}`}
            </Button>
          </Box>
          <Typography variant="caption" color="text.secondary">
            {method.flow === "ONLINE" ? `Next, you will be taken to ${method.provider_label} to approve the payment.` : "Next, you will see the account details and where to enter your transaction reference."}
          </Typography>
        </Box>
      ) : null}
    </Box>
  );
}

export function PublicPayService({ slug }: { slug: string }) {
  const [service, setService] = useState<PayService | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");

  useEffect(() => {
    let active = true;
    payFetch<PayService>(`/services/${encodeURIComponent(slug)}/`).then((reply) => {
      if (!active) return;
      if (reply.status === 404) setState("missing");
      else if (!reply.ok || !reply.body) setState("error");
      else { setService(reply.body); setState("ready"); document.title = `${reply.body.name} | UoGPay`; }
    }).catch(() => active && setState("error"));
    return () => { active = false; };
  }, [slug]);

  if (state === "loading") {
    return <PayPage title="Loading service…" back={{ href: "/uogpay/services", label: "All services" }}><Skeleton variant="rounded" height={320} /></PayPage>;
  }
  if (state !== "ready" || !service) {
    return (
      <PayPage title={state === "missing" ? "Service not found" : "Service unavailable"} back={{ href: "/uogpay/services", label: "All services" }}>
        <Alert severity={state === "missing" ? "info" : "error"}>
          {state === "missing" ? "This service is not available for online payment. It may have been renamed or closed." : "This service could not be loaded. Try again."}
        </Alert>
      </PayPage>
    );
  }
  const requirements = lines(service.requirements);
  const instructions = lines(service.instructions);
  return (
    <PayPage eyebrow={service.category.name} title={service.name} back={{ href: `/uogpay/services?category=${encodeURIComponent(service.category.slug)}`, label: service.category.name }}
      intro={service.summary}>
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0,1fr)", lg: "minmax(0,1fr) 440px" }, alignItems: "start" }}>
        <Box sx={{ display: "grid", gap: 2.5, minWidth: 0 }}>
          <Box sx={{ ...cardSx, display: "flex", flexWrap: "wrap", gap: 3 }}>
            <Box><Typography variant="body2" color="text.secondary">Fee</Typography><Typography sx={{ fontWeight: 800, fontSize: 28 }}>{formatMoney(service.amount, service.currency)}</Typography></Box>
            {service.code ? <Box><Typography variant="body2" color="text.secondary">Service code</Typography><Typography sx={{ fontWeight: 700, fontSize: 18, mt: .75 }}>{service.code}</Typography></Box> : null}
            {service.office ? <Box><Typography variant="body2" color="text.secondary">Responsible office</Typography><Typography sx={{ fontWeight: 700, fontSize: 18, mt: .75 }}>{service.office}</Typography></Box> : null}
          </Box>
          {service.description ? (
            <Box component="section" aria-labelledby="svc-about" sx={cardSx}>
              <Typography id="svc-about" variant="h2" sx={{ fontSize: 18, fontWeight: 800, mb: 1 }}>About this service</Typography>
              <Typography sx={{ whiteSpace: "pre-line", lineHeight: 1.7 }}>{service.description}</Typography>
            </Box>
          ) : null}
          {requirements.length ? (
            <Box component="section" aria-labelledby="svc-req" sx={cardSx}>
              <Typography id="svc-req" variant="h2" sx={{ fontSize: 18, fontWeight: 800, mb: 1 }}>Requirements</Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: .75 }}>{requirements.map((line) => <li key={line}>{line}</li>)}</Box>
            </Box>
          ) : null}
          {instructions.length ? (
            <Box component="section" aria-labelledby="svc-ins" sx={cardSx}>
              <Typography id="svc-ins" variant="h2" sx={{ fontSize: 18, fontWeight: 800, mb: 1 }}>Payment instructions</Typography>
              <Box component="ol" sx={{ m: 0, pl: 2.5, display: "grid", gap: .75 }}>{instructions.map((line) => <li key={line}>{line}</li>)}</Box>
            </Box>
          ) : null}
        </Box>
        <Box component="section" aria-labelledby="svc-pay" sx={{ ...cardSx, position: { lg: "sticky" }, top: { lg: 100 }, borderTop: 4, borderTopColor: "secondary.main" }}>
          <Typography id="svc-pay" variant="h2" sx={{ fontSize: 20, fontWeight: 800, mb: 2 }}>Pay for this service</Typography>
          <Box component="span" sx={visuallyHidden}>Amount {formatMoney(service.amount, service.currency)}</Box>
          <Checkout service={service} />
        </Box>
      </Box>
    </PayPage>
  );
}
