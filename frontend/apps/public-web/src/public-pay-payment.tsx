"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Skeleton from "@mui/material/Skeleton";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePublicSiteBranding, SiteBrandingMark } from "@uog/ui";
import { qrImageSrc, wrapLines } from "@/public-event-badge";
import {
  PayPage, openPaymentGateway, apiMessage, cardSx, formatDateTime, formatMoney, payFetch, rememberPayment, storedKey, storedPayments, storedReturnToken,
  StatusPill, type PayReceipt, type PayTransaction, type StoredPayment,
} from "@/public-pay-shared";

const POLL_MS = { PENDING: 5000, AWAITING_VERIFICATION: 30000 } as const;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === "" || value == null) return null;
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "190px minmax(0,1fr)" }, gap: { xs: .25, sm: 2 }, py: 1.1, borderBottom: "1px dashed", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
      <Typography component="dt" sx={{ fontSize: 13, color: "text.secondary", fontWeight: 600 }}>{label}</Typography>
      <Typography component="dd" sx={{ m: 0, fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>{value}</Typography>
    </Box>
  );
}

/** The verify page on the receipt's own site, without the per-receipt token. */
function verifyPageUrl(receipt: PayReceipt): string {
  const match = receipt.verify_url.match(/^(.*\/uogpay\/verify)\//);
  return match ? match[1]!.replace(/^https?:\/\//, "") : "/uogpay/verify";
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[char] as string));
}

/** Standalone receipt image (PNG download). All text is XML-escaped. */
export function receiptSvgDocument(receipt: PayReceipt, accent: string): string {
  const width = 800;
  const height = 1060;
  const out: string[] = [];
  out.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  out.push(`<rect width="${width}" height="150" fill="${escapeXml(accent)}"/>`);
  out.push(`<text x="48" y="70" font-size="30" font-weight="800" fill="#ffffff">${escapeXml(wrapLines(receipt.issuer, 40, 1)[0] ?? "")}</text>`);
  out.push(`<text x="48" y="110" font-size="20" fill="#ffffff" fill-opacity="0.9">${receipt.is_test ? "UoGPay TEST receipt - not a real payment" : "UoGPay official payment receipt"}</text>`);
  if (receipt.is_test) {
    out.push(`<text x="400" y="640" text-anchor="middle" font-size="170" font-weight="900" fill="#b42318" fill-opacity="0.10" transform="rotate(-24 400 640)">TEST</text>`);
  }
  out.push(`<text x="48" y="215" font-size="18" fill="#6b7280">Receipt number</text>`);
  out.push(`<text x="48" y="250" font-size="32" font-weight="800" fill="#111827">${escapeXml(receipt.receipt_number)}</text>`);
  out.push(`<rect x="560" y="200" width="192" height="44" rx="22" fill="#e5f5ea"/>`);
  out.push(`<text x="656" y="229" text-anchor="middle" font-size="20" font-weight="800" fill="#13612e">${escapeXml(receipt.status_label.toUpperCase())}</text>`);
  const rows: [string, string][] = [
    ["Paid by", receipt.customer_name],
    [receipt.reference_label, receipt.customer_reference],
    ["Service category", receipt.category_name],
    ["Service name", receipt.service_name],
    ["Amount paid", formatMoney(receipt.amount, receipt.currency)],
    ["Payment method", receipt.method],
    ["Provider reference", receipt.provider_reference],
    ["Order reference", receipt.merchant_reference],
    ["Date and time", formatDateTime(receipt.paid_at)],
  ];
  let y = 310;
  for (const [label, value] of rows) {
    if (!value) continue;
    out.push(`<text x="48" y="${y}" font-size="18" fill="#6b7280">${escapeXml(label)}</text>`);
    out.push(`<text x="300" y="${y}" font-size="20" font-weight="700" fill="#111827">${escapeXml(wrapLines(value, 38, 1)[0] ?? "")}</text>`);
    out.push(`<line x1="48" y1="${y + 18}" x2="752" y2="${y + 18}" stroke="#e5e7eb" stroke-dasharray="4 4"/>`);
    y += 54;
  }
  const qr = qrImageSrc(receipt.qr_svg);
  if (qr) out.push(`<image href="${escapeXml(qr)}" x="48" y="${y + 20}" width="200" height="200"/>`);
  out.push(`<text x="280" y="${y + 50}" font-size="20" font-weight="800" fill="#111827">Verify this receipt</text>`);
  out.push(`<text x="280" y="${y + 80}" font-size="16" fill="#4b5563">Scan the QR code, or enter this code at ${escapeXml(verifyPageUrl(receipt))}</text>`);
  if (receipt.verify_code) {
    out.push(`<rect x="280" y="${y + 96}" width="330" height="56" rx="10" fill="#f3f4f6" stroke="#d1d5db"/>`);
    out.push(`<text x="445" y="${y + 133}" text-anchor="middle" font-size="26" font-weight="800" letter-spacing="3" font-family="Consolas, 'Courier New', monospace" fill="#111827">${escapeXml(receipt.verify_code)}</text>`);
  }
  wrapLines(receipt.verify_url, 48, 2).forEach((line, index) => {
    out.push(`<text x="280" y="${y + 182 + index * 22}" font-size="14" fill="#0b4a8b">${escapeXml(line)}</text>`);
  });
  out.push(`<text x="400" y="${height - 36}" text-anchor="middle" font-size="15" fill="#6b7280">This receipt was issued after the payment was confirmed by the university.</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif">${out.join("")}</svg>`;
}

async function downloadReceiptPng(receipt: PayReceipt, accent: string) {
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("The receipt image could not be prepared.")); });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(receiptSvgDocument(receipt, accent))}`;
  await loaded;
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 2120;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser can't create the receipt image.");
  context.scale(2, 2);
  context.drawImage(image, 0, 0, 800, 1060);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The receipt image could not be prepared.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `UoGPay-receipt-${receipt.receipt_number}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Unmistakable marking for receipts issued in test mode. */
function TestBand() {
  return (
    <>
      <Box role="note" data-test-receipt="" sx={{
        bgcolor: "#b42318", color: "#fff", px: { xs: 2.5, sm: 4 }, py: 1, fontWeight: 800, letterSpacing: ".08em", textAlign: "center", fontSize: 14,
        WebkitPrintColorAdjust: "exact", printColorAdjust: "exact",
      }}>
        TEST RECEIPT · NOT A REAL PAYMENT · NO MONEY WAS RECEIVED
      </Box>
      <Box aria-hidden sx={{
        position: "absolute", inset: 0, pointerEvents: "none", display: "grid", placeItems: "center", overflow: "hidden", zIndex: 1,
        "& span": { transform: "rotate(-24deg)", fontSize: { xs: 72, sm: 120 }, fontWeight: 900, color: "rgba(180,35,24,.10)", letterSpacing: ".1em" },
      }}><span>TEST</span></Box>
    </>
  );
}

export function ReceiptCard({ receipt }: { receipt: PayReceipt }) {
  const site = usePublicSiteBranding();
  const [error, setError] = useState("");
  const accent = site.colors?.primary || "#003a70";
  const qr = qrImageSrc(receipt.qr_svg);
  return (
    <Box>
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2, "@media print": { display: "none" } }}>
        <Button variant="contained" onClick={() => window.print()}>Print or save as PDF</Button>
        <Button variant="outlined" onClick={() => { setError(""); downloadReceiptPng(receipt, accent).catch((cause: Error) => setError(cause.message)); }}>Download image</Button>
      </Box>
      {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
      <Box component="article" aria-labelledby="receipt-title" data-uogpay-receipt="" sx={{
        bgcolor: "#fff", border: 1, borderColor: "divider", borderRadius: 3, overflow: "hidden", maxWidth: 820,
        "@media print": { border: 0, borderRadius: 0, maxWidth: "none" }, position: "relative",
      }}>
        {receipt.is_test ? <TestBand /> : null}
        <Box sx={{ bgcolor: "primary.main", color: "primary.contrastText", px: { xs: 2.5, sm: 4 }, py: 2.5, display: "flex", alignItems: "center", gap: 2,
          WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
          <Box sx={{ "& [data-site-branding-mark]": { m: 0, height: 56 } }}><SiteBrandingMark site={site} size={56} width={84} /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: { xs: 17, sm: 20 } }}>{receipt.issuer}</Typography>
            <Typography sx={{ opacity: .9, fontSize: 14 }}>{receipt.is_test ? "UoGPay test receipt" : "UoGPay official payment receipt"}</Typography>
          </Box>
        </Box>
        <Box sx={{ px: { xs: 2.5, sm: 4 }, py: 3 }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, flexWrap: "wrap", mb: 2 }}>
            <Box>
              <Typography variant="body2" color="text.secondary">Receipt number</Typography>
              <Typography id="receipt-title" component="h2" sx={{ fontWeight: 800, fontSize: 26, letterSpacing: ".02em" }}>{receipt.receipt_number}</Typography>
              <Typography sx={{ mt: .75, fontWeight: 700 }}>{receipt.service_name}</Typography>
              <Typography variant="body2" color="text.secondary">{receipt.category_name}</Typography>
            </Box>
            <StatusPill status={receipt.status} label={receipt.status_label} />
          </Box>
          <Box component="dl" sx={{ m: 0 }}>
            <Row label="Paid by" value={receipt.customer_name} />
            <Row label={receipt.reference_label} value={receipt.customer_reference} />
            <Row label="Service category" value={receipt.category_name} />
            <Row label="Service name" value={receipt.service_name} />
            <Row label="Amount paid" value={<Box component="span" sx={{ fontSize: 20, fontWeight: 800 }}>{formatMoney(receipt.amount, receipt.currency)}</Box>} />
            <Row label="Payment method" value={receipt.method} />
            <Row label="Provider reference" value={receipt.provider_reference} />
            <Row label="Order reference" value={receipt.merchant_reference} />
            <Row label="Date and time" value={formatDateTime(receipt.paid_at)} />
          </Box>
          <Box sx={{ mt: 3, pt: 2.5, borderTop: 1, borderColor: "divider", display: "flex", gap: 2.5, alignItems: "center", flexWrap: "wrap" }}>
            {qr ? <Box component="img" src={qr} alt={`QR code to verify receipt ${receipt.receipt_number}`} sx={{ width: 160, height: 160, flex: "0 0 auto" }} /> : null}
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontWeight: 800 }}>Verify this receipt</Typography>
              <Typography variant="body2" color="text.secondary">
                Scan the QR code, or enter the verification code at {verifyPageUrl(receipt)}, to confirm this receipt with the university. The check shows no personal details.
              </Typography>
              {receipt.verify_code ? (
                <Box sx={{ mt: 1.25, display: "inline-grid", gap: .25, px: 1.75, py: 1, borderRadius: 2, bgcolor: "#f3f4f6", border: 1, borderColor: "divider" }}>
                  <Typography component="span" sx={{ fontSize: 12, fontWeight: 700, color: "text.secondary", textTransform: "uppercase", letterSpacing: ".08em" }}>Verification code</Typography>
                  <Typography component="span" data-verify-code="" sx={{ fontFamily: "Consolas, 'Courier New', monospace", fontSize: 22, fontWeight: 800, letterSpacing: ".12em" }}>{receipt.verify_code}</Typography>
                </Box>
              ) : null}
              <Typography variant="body2" sx={{ mt: 1, overflowWrap: "anywhere" }}><a href={receipt.verify_url}>{receipt.verify_url}</a></Typography>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

function readAccess(reference: string): { key: string | null; returnToken: string | null } {
  const hash = typeof window !== "undefined" ? new URLSearchParams(window.location.hash.slice(1)).get("k") : null;
  const returned = typeof window !== "undefined" ? new URLSearchParams(window.location.hash.slice(1)).get("r") : null;
  if (hash && /^[A-Za-z0-9_-]{32,128}$/.test(hash)) {
    // Keep the key on this device, then drop it from the address bar.
    if (!storedKey(reference)) rememberPayment({ reference, key: hash, service: "", amount: "", currency: "ETB", created: new Date().toISOString() });
    window.history.replaceState(null, "", window.location.pathname);
    return { key: hash, returnToken: storedReturnToken(reference) };
  }
  if (returned && /^[A-Za-z0-9_-]{32,128}$/.test(returned)) {
    try {
      window.sessionStorage.setItem("uogpay.return." + reference, returned);
    } catch { /* The grant remains available in memory. */ }
    window.history.replaceState(null, "", window.location.pathname);
    return { key: storedKey(reference), returnToken: returned };
  }
  return { key: storedKey(reference), returnToken: storedReturnToken(reference) };
}

export function PublicPayPayment({ reference }: { reference: string }) {
  const router = useRouter();
  const [key, setKey] = useState<string | null | undefined>(undefined);
  const [returnToken, setReturnToken] = useState<string | null>(null);
  const [txn, setTxn] = useState<PayTransaction | null>(null);
  const [receipt, setReceipt] = useState<PayReceipt | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [action, setAction] = useState<"" | "start" | "reference" | "cancel">("");
  const [actionError, setActionError] = useState("");
  const [bankRef, setBankRef] = useState("");
  const choosing = useRef(false);
  const loadSequence = useRef(0);
  const [copied, setCopied] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const previous = useRef<string>("");

  useEffect(() => {
    const access = readAccess(reference);
    setKey(access.key);
    setReturnToken(access.returnToken);
  }, [reference]);

  const load = useCallback(async (accessKey: string | null, grant: string | null) => {
    const sequence = ++loadSequence.current;
    try {
      const reply = await payFetch<PayTransaction>(`/payments/${encodeURIComponent(reference)}/`, {}, accessKey ?? undefined, grant ?? undefined);
      if (sequence !== loadSequence.current) return;
      if (reply.status === 404) { setState("missing"); return; }
      if (!reply.ok || !reply.body) { setState("error"); return; }
      setTxn(reply.body);
      setState("ready");
      if (reply.body.status === "PAID") {
        const paid = await payFetch<PayReceipt>(`/payments/${encodeURIComponent(reference)}/receipt/`, {}, accessKey ?? undefined, grant ?? undefined);
        if (paid.ok && paid.body) setReceipt(paid.body);
        else setReceipt(null);
      }
    } catch {
      if (sequence === loadSequence.current) setState((current) => (current === "ready" ? current : "error"));
    }
  }, [reference]);

  useEffect(() => {
    if (key === undefined) return;
    if (!key && !returnToken) { setState("missing"); return; }
    void load(key, returnToken);
  }, [key, returnToken, load]);

  // Keep checking while the provider or the finance office has not decided.
  useEffect(() => {
    if ((!key && !returnToken) || !txn || action) return;
    const wait = txn.status === "PAID" && !receipt ? 5000 : POLL_MS[txn.status as keyof typeof POLL_MS];
    if (!wait) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(key ?? null, returnToken); }, wait);
    return () => window.clearInterval(timer);
  }, [key, returnToken, txn, receipt, load, action]);

  useEffect(() => {
    if (txn && previous.current && previous.current !== txn.status) statusRef.current?.focus();
    if (txn) previous.current = txn.status;
  }, [txn]);

  async function chooseMethod(methodId: string) {
    if (!key || choosing.current || action) return;
    choosing.current = true;
    loadSequence.current++;
    setAction("start");
    setActionError("");
    try {
      const reply = await payFetch<PayTransaction>(`/payments/${encodeURIComponent(reference)}/method/`, { method: "POST", body: JSON.stringify({ method: methodId }) }, key);
      if (!reply.ok || !reply.body) { setActionError(apiMessage(reply.body, "That payment method could not be selected. Try again.")); return; }
      if (reply.body.status === "PENDING" && reply.body.flow === "ONLINE" && !reply.body.awaiting_provider) {
        if (await openPaymentGateway(reference, key)) return;
        setActionError("Unable to open the provider. Check the payment status before retrying.");
        await load(key, null);
      } else {
        setTxn(reply.body);
      }
    } catch {
      setActionError("You appear to be offline. Check your connection and try again.");
    } finally {
      choosing.current = false;
      setAction("");
    }
  }

  async function startOnline() {
    if (!key) return;
    setAction("start");
    setActionError("");
    try {
      if (!await openPaymentGateway(reference, key)) {
        setActionError("The provider could not be opened. Check the payment status before retrying.");
        await load(key, null);
      }
    } finally {
      setAction("");
    }
  }

  async function submitReference(event: FormEvent) {
    event.preventDefault();
    if (!key) return;
    setAction("reference");
    setActionError("");
    try {
      const reply = await payFetch<PayTransaction>(`/payments/${encodeURIComponent(reference)}/reference/`, { method: "POST", body: JSON.stringify({ reference: bankRef.trim() }) }, key);
      if (!reply.ok || !reply.body) { setActionError(apiMessage(reply.body, "The reference could not be saved. Try again.")); return; }
      setTxn(reply.body);
    } catch {
      setActionError("You appear to be offline. Check your connection and try again.");
    } finally {
      setAction("");
    }
  }

  async function cancel() {
    if (!key || !window.confirm("Cancel this payment? You can start a new one later.")) return;
    setAction("cancel");
    setActionError("");
    try {
      const reply = await payFetch<PayTransaction>(`/payments/${encodeURIComponent(reference)}/cancel/`, { method: "POST" }, key);
      if (!reply.ok || !reply.body) { setActionError(apiMessage(reply.body, "The payment could not be cancelled.")); return; }
      setTxn(reply.body);
    } finally {
      setAction("");
    }
  }

  async function copyLink() {
    if (!key) return;
    const link = `${window.location.origin}/uogpay/payments/${reference}#k=${key}`;
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { window.prompt("Copy your private payment link:", link); }
  }

  if (state === "loading") {
    return <PayPage title="Checking your payment…" back={{ href: "/uogpay", label: "UoGPay home" }}><Skeleton variant="rounded" height={280} /></PayPage>;
  }
  if (state === "missing" || !txn) {
    return (
      <PayPage title="Payment not found" back={{ href: "/uogpay/payments", label: "My payments" }}>
        <Box sx={cardSx}>
          <Typography sx={{ mb: 1.5 }}>
            {state === "error" ? "Your payment could not be loaded. Check your connection and refresh the page." : "We could not open this payment on this device. Open it from the device you paid on, or use the private payment link you saved."}
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>For help, contact the finance office with your order reference <strong>{reference}</strong>.</Typography>
          <Button component={Link} href="/uogpay" variant="contained">Go to UoGPay</Button>
        </Box>
      </PayPage>
    );
  }

  const amount = formatMoney(txn.amount, txn.currency);
  const headline: Record<string, string> = {
    PENDING: !txn.method ? "Choose a payment method" :
      txn.flow === "ONLINE" ? (txn.can_cancel ? "Complete your payment" : "Confirming your payment") : "Make your transfer",
    AWAITING_VERIFICATION: "Payment received for verification",
    PAID: "Payment successful",
    FAILED: "Payment not completed",
    EXPIRED: "Payment expired",
    CANCELLED: "Payment cancelled",
  };

  return (
    <PayPage eyebrow={`Order ${txn.merchant_reference}`} title={headline[txn.status] ?? txn.status_label} back={{ href: `/uogpay/services/${txn.service_slug}`, label: txn.service_name }}>
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0,1fr)", lg: "minmax(0,1fr) 360px" }, alignItems: "start" }}>
        <Box sx={{ display: "grid", gap: 2.5, minWidth: 0 }}>
          {txn.is_test ? (
            <Alert severity="warning" sx={{ fontWeight: 600 }}>
              Test payment. UoGPay is in test mode on this platform, so no money moves and the receipt is not valid for real fees.
            </Alert>
          ) : null}
          <Box ref={statusRef} tabIndex={-1} role="status" aria-live="polite" sx={{ outline: "none" }}>
            {txn.status === "PAID" ? (
              <Alert severity="success" sx={{ "@media print": { display: "none" } }}>Your payment of {amount} is confirmed. Your receipt is below — print or download it for your records.</Alert>
            ) : txn.status === "AWAITING_VERIFICATION" ? (
              <Alert severity="info">We received your transaction reference <strong>{txn.submitted_reference}</strong>. The finance office will check it with the bank and issue your receipt. This page updates automatically.</Alert>
            ) : txn.status === "FAILED" ? (
              <Alert severity="error">{txn.failure_reason || "The payment could not be confirmed."} No receipt was issued. If money left your account, contact the finance office with order reference {txn.merchant_reference}.</Alert>
            ) : txn.status === "EXPIRED" ? (
              <Alert severity="warning">The time to pay for this order has passed. If you did pay, contact the finance office with order reference {txn.merchant_reference}; otherwise start a new payment.</Alert>
            ) : txn.status === "CANCELLED" ? (
              <Alert severity="info">This payment was cancelled. Nothing was charged by the university for it.</Alert>
            ) : null}
          </Box>
          {actionError ? <Alert severity="error" role="alert">{actionError}</Alert> : null}

          {txn.status === "PAID" && receipt ? <ReceiptCard receipt={receipt} /> : null}
          {txn.status === "PAID" && !receipt ? (
            <Box sx={cardSx}>
              <Typography sx={{ mb: 1.5 }}>The payment is confirmed. The receipt could not be loaded yet.</Typography>
              <Button variant="outlined" onClick={() => (key || returnToken) && void load(key ?? null, returnToken)}>Try the receipt again</Button>
            </Box>
          ) : null}

          {txn.status === "PENDING" && !txn.method ? (
            <Box sx={cardSx}>
              <Typography sx={{ fontWeight: 800, fontSize: 18, mb: 1 }}>Choose how to pay {amount}</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>This payment was started by another university system. Choose a payment method to continue.</Typography>
              <Box sx={{ display: "grid", gap: 1, mb: 2 }}>
                {(txn.methods ?? []).map((method) => (
                  <Button key={method.id} variant="outlined" disabled={!key || Boolean(action)}
                    onClick={() => void chooseMethod(method.id)} sx={{ justifyContent: "flex-start" }}>
                    {method.flow === "ONLINE" ? `Pay with ${method.display_name}` : `View ${method.display_name} instructions`}
                  </Button>
                ))}
              </Box>
              {(txn.methods ?? []).length === 0 ? <Alert severity="warning">No payment method is available right now. Contact the finance office with reference {reference}.</Alert> : null}
              {action === "start" && <Typography role="status">Opening payment...</Typography>}
            </Box>
          ) : txn.status === "PENDING" && txn.awaiting_provider ? (
            <Box sx={cardSx} role="status">
              <Typography sx={{ fontWeight: 800 }}>Checking with the payment provider</Typography>
              <Typography>Keep this reference and avoid paying again. If confirmation is delayed, contact finance with reference {reference}.</Typography>
            </Box>
          ) : txn.status === "PENDING" && txn.flow === "ONLINE" ? (
            <Box sx={cardSx}>
              <Typography sx={{ fontWeight: 800, fontSize: 18, mb: 1 }}>Payment status</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                {txn.can_cancel
                  ? "Your payment has not started. You can retry using the same reference."
                  : "Waiting for the provider to confirm payment. Your receipt will appear here automatically."}
              </Typography>
              {key ? (
                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                  <Button variant="contained" size="large" onClick={() => void startOnline()} disabled={Boolean(action)} startIcon={action === "start" ? <CircularProgress size={18} color="inherit" /> : null}>
                    {action === "start" ? "Opening…" : `Resume with ${txn.method?.provider_label ?? "the provider"}`}
                  </Button>
                  {txn.can_cancel ? <Button onClick={() => void cancel()} disabled={Boolean(action)}>Cancel payment</Button> : null}
                </Box>
              ) : (
                <Typography variant="body2" color="text.secondary">To continue this checkout, open the payment on the device that started it.</Typography>
              )}
              {txn.can_cancel ? null : <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>This checkout is already open with the provider, so it stays open until the payment is confirmed or the window closes.</Typography>}
              <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>Pay before {formatDateTime(txn.expires_at)}.</Typography>
            </Box>
          ) : null}

          {(txn.status === "PENDING" || txn.status === "AWAITING_VERIFICATION") && txn.flow === "OFFLINE" && txn.offline ? (
            <Box sx={cardSx}>
              <Typography sx={{ fontWeight: 800, fontSize: 18, mb: 1.5 }}>Transfer {amount} to the university</Typography>
              <Box component="dl" sx={{ m: 0, mb: 2, p: 2, borderRadius: 2, bgcolor: "#f5f7fa" }}>
                <Row label="Pay with" value={txn.method?.display_name} />
                <Row label="Account name" value={txn.offline.account_name} />
                <Row label="Account number" value={<Box component="span" sx={{ fontSize: 20, fontWeight: 800, letterSpacing: ".04em" }}>{txn.offline.account_number}</Box>} />
                <Row label="Amount" value={amount} />
                <Row label="Reason / remark" value={<Box component="span">Write <strong>{txn.merchant_reference}</strong> so we can match your payment</Box>} />
              </Box>
              {txn.offline.instructions ? <Typography sx={{ whiteSpace: "pre-line", mb: 2 }}>{txn.offline.instructions}</Typography> : null}
              {txn.status === "PENDING" ? (
                <Box component="form" onSubmit={submitReference} sx={{ display: "grid", gap: 1.5 }}>
                  <Typography sx={{ fontWeight: 700 }}>After paying, enter the transaction reference from your receipt or SMS</Typography>
                  <Box sx={{ display: "flex", gap: 1, flexWrap: { xs: "wrap", sm: "nowrap" } }}>
                    <TextField label="Transaction reference" value={bankRef} onChange={(event) => setBankRef(event.target.value)} required size="small" fullWidth
                      inputProps={{ minLength: 4, maxLength: 80 }} helperText="For example FT26360ABC12 or the mobile money transaction ID." />
                    <Button type="submit" variant="contained" disabled={Boolean(action) || bankRef.trim().length < 4} sx={{ alignSelf: "flex-start", height: 40, flex: "0 0 auto" }}>
                      {action === "reference" ? "Saving…" : "Submit"}
                    </Button>
                  </Box>
                  <Box><Button onClick={() => void cancel()} disabled={Boolean(action)} size="small">Cancel payment</Button></Box>
                </Box>
              ) : null}
            </Box>
          ) : null}

          {txn.return_url && ["PAID", "FAILED", "EXPIRED", "CANCELLED", "AWAITING_VERIFICATION"].includes(txn.status) ? (
            <Box><Button component="a" href={txn.return_url} variant="contained">Return to the application</Button></Box>
          ) : ["FAILED", "EXPIRED", "CANCELLED"].includes(txn.status) ? (
            <Box><Button component={Link} href={`/uogpay/services/${txn.service_slug}`} variant="contained">Start a new payment</Button></Box>
          ) : null}
        </Box>

        <Box component="aside" aria-label="Payment summary" sx={{ ...cardSx, position: { lg: "sticky" }, top: { lg: 100 }, "@media print": { display: "none" } }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, mb: 1.5 }}>
            <Typography sx={{ fontWeight: 800 }}>Summary</Typography>
            <StatusPill status={txn.status} label={txn.status_label} />
          </Box>
          <Box component="dl" sx={{ m: 0 }}>
            <Row label="Service" value={txn.service_name} />
            <Row label="Paid by" value={txn.customer_name} />
            <Row label={txn.reference_label || "Reference"} value={txn.customer_reference} />
            <Row label="Method" value={txn.method?.display_name} />
            <Row label="Amount" value={<strong>{amount}</strong>} />
            <Row label="Started" value={formatDateTime(txn.created_at)} />
          </Box>
          {key ? (
            <Box sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: "divider" }}>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Keep a private link to this payment to open it on another device. Anyone with the link can see it.</Typography>
              <Button size="small" variant="outlined" onClick={() => void copyLink()}>{copied ? "Link copied" : "Copy private link"}</Button>
            </Box>
          ) : null}
        </Box>
      </Box>
      <Box sx={{ mt: 3, "@media print": { display: "none" } }}>
        <Button onClick={() => router.push("/uogpay/payments")}>View all payments on this device</Button>
      </Box>
    </PayPage>
  );
}

export function PublicPayPayments() {
  const [rows, setRows] = useState<StoredPayment[] | null>(null);
  useEffect(() => setRows(storedPayments()), []);
  return (
    <PayPage title="My payments" back={{ href: "/uogpay", label: "UoGPay home" }} intro="Payments you started on this device. To open a payment from another device, use its private link.">
      {rows === null ? <Skeleton variant="rounded" height={160} /> : rows.length ? (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
          {rows.map((row) => (
            <Box component="li" key={row.reference} sx={{ ...cardSx, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 800 }}>{row.service || "Payment"}</Typography>
                <Typography variant="body2" color="text.secondary">Order {row.reference}{row.created ? ` · ${formatDateTime(row.created)}` : ""}{row.amount ? ` · ${formatMoney(row.amount, row.currency)}` : ""}</Typography>
              </Box>
              <Button component={Link} href={`/uogpay/payments/${row.reference}`} variant="outlined">Open</Button>
            </Box>
          ))}
        </Box>
      ) : (
        <Box sx={{ ...cardSx, textAlign: "center", py: 5 }}>
          <Typography sx={{ fontWeight: 800, mb: 1 }}>No payments on this device</Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>Payments you start here will be listed so you can return to them and their receipts.</Typography>
          <Button component={Link} href="/uogpay/services" variant="contained">Browse services</Button>
        </Box>
      )}
    </PayPage>
  );
}

const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Canonical 12-character code from what a person typed, or "" (mirrors the server's normalisation). */
export function normalizeVerifyCode(input: string): string {
  const code = input.replace(/[\s-]+/g, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
  return code.length === 12 && [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : "";
}

/** Path segment to verify: from a scanned or pasted link, a link token, or a typed code. */
export function verifyTarget(input: string): string {
  const value = input.trim();
  const link = value.match(/\/(?:uogpay|pay)\/verify\/([A-Za-z0-9_-]{12,48})(?:[/?#]|$)/);
  if (link) return link[1]!;
  const code = normalizeVerifyCode(value);
  if (code) return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
  return /^[A-Za-z0-9_-]{16,48}$/.test(value) ? value : "";
}

interface DetectorLike { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> }

function qrDetector(): DetectorLike | null {
  const Detector = (globalThis as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => DetectorLike }).BarcodeDetector;
  if (!Detector) return null;
  try { return new Detector({ formats: ["qr_code"] }); } catch { return null; }
}

/** In-page camera scanning where the browser supports BarcodeDetector. */
function ReceiptScanner({ onScan, onClose }: { onScan: (value: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const detector = qrDetector();
    async function start() {
      if (!detector || !navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't scan in the page. Scan the QR code with your phone's camera app, or type the code instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        setError("Camera access was blocked. Allow the camera for this site, or type the code instead.");
        return;
      }
      if (stopped || !videoRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => undefined);
      const tick = async () => {
        if (stopped || !videoRef.current) return;
        try {
          const value = (await detector.detect(videoRef.current)).find((code) => code.rawValue)?.rawValue;
          if (value) { onScan(value); return; }
        } catch { /* frame not ready yet */ }
        timer = window.setTimeout(() => void tick(), 250);
      };
      void tick();
    }
    void start();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onScan]);

  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      {error ? <Alert severity="warning">{error}</Alert> : (
        <Box sx={{ position: "relative", maxWidth: 420, borderRadius: 3, overflow: "hidden", bgcolor: "#000", aspectRatio: "1 / 1" }}>
          <Box component="video" ref={videoRef} muted playsInline aria-label="Camera preview" sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          <Box aria-hidden sx={{ position: "absolute", inset: "18%", border: "3px solid rgba(255,255,255,.9)", borderRadius: 3, boxShadow: "0 0 0 999px rgba(0,0,0,.35)" }} />
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">{error ? "" : "Hold the QR code on the receipt inside the frame."}</Typography>
      <Box><Button variant="outlined" onClick={onClose}>Stop scanning</Button></Box>
    </Box>
  );
}

export function PublicPayVerifyForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  useEffect(() => setCanScan(Boolean(qrDetector()) && Boolean(navigator.mediaDevices?.getUserMedia)), []);
  const open = (input: string, source: "typed" | "scanned") => {
    const target = verifyTarget(input);
    if (!target) {
      setError(source === "scanned" ? "That QR code is not a UoGPay receipt code." : "Enter the 12-character code from the receipt, for example 7KQ4-M2XR-9PDA, or paste the verification link.");
      return false;
    }
    router.push(`/uogpay/verify/${encodeURIComponent(target)}`);
    return true;
  };
  const openRef = useRef(open);
  openRef.current = open;
  const onScan = useCallback((scanned: string) => {
    setScanning(false);
    setValue(scanned);
    openRef.current(scanned, "scanned");
  }, []);
  return (
    <PayPage title="Verify a receipt" back={{ href: "/uogpay", label: "UoGPay home" }}
      intro="Scan the QR code on a UoGPay receipt, or type the verification code printed beside it. Your phone's camera app can also scan it and open the result directly.">
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "minmax(0,1fr)", md: "repeat(2,minmax(0,1fr))" }, maxWidth: 980 }}>
        <Box component="form" aria-labelledby="verify-code-title" sx={{ ...cardSx, display: "grid", gap: 2, alignContent: "start" }} onSubmit={(event: FormEvent) => {
          event.preventDefault();
          open(value, "typed");
        }}>
          <Typography id="verify-code-title" component="h2" sx={{ fontWeight: 800, fontSize: 18 }}>Enter the code</Typography>
          <TextField label="Verification code or link" value={value} onChange={(event) => { setValue(event.target.value); setError(""); }} error={Boolean(error)}
            placeholder="XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false}
            inputProps={{ style: { fontFamily: "Consolas, 'Courier New', monospace", letterSpacing: ".08em" } }}
            helperText={error || "It is printed under “Verify this receipt”. Letters can be upper or lower case."} fullWidth />
          <Box><Button type="submit" variant="contained">Verify</Button></Box>
        </Box>
        <Box component="section" aria-labelledby="verify-scan-title" sx={{ ...cardSx, display: "grid", gap: 1.5, alignContent: "start" }}>
          <Typography id="verify-scan-title" component="h2" sx={{ fontWeight: 800, fontSize: 18 }}>Scan the QR code</Typography>
          {scanning ? <ReceiptScanner onScan={onScan} onClose={() => setScanning(false)} /> : (
            <>
              <Typography color="text.secondary">
                {canScan ? "Use this device's camera to read the QR code on a printed or on-screen receipt."
                  : "Open your phone's camera app and point it at the QR code on the receipt. It opens the verification page for you."}
              </Typography>
              {canScan ? <Box><Button variant="contained" color="secondary" onClick={() => { setError(""); setScanning(true); }}>Scan with camera</Button></Box> : null}
            </>
          )}
        </Box>
      </Box>
    </PayPage>
  );
}

interface Verification { test?: boolean; valid: boolean; receipt_number: string; status_label: string; payer: string; service_name: string; category_name: string; amount: string; currency: string; paid_at: string | null; method: string }

export function PublicPayVerify({ token }: { token: string }) {
  const [result, setResult] = useState<Verification | null>(null);
  const [state, setState] = useState<"loading" | "valid" | "invalid" | "error">("loading");
  useEffect(() => {
    let active = true;
    payFetch<Verification>(`/verify/${encodeURIComponent(token)}/`).then((reply) => {
      if (!active) return;
      if (reply.ok && reply.body?.valid) { setResult(reply.body); setState("valid"); }
      else setState(reply.status === 404 ? "invalid" : "error");
    }).catch(() => active && setState("error"));
    return () => { active = false; };
  }, [token]);

  return (
    <PayPage title="Receipt verification" back={{ href: "/uogpay/verify", label: "Verify another receipt" }}>
      {state === "loading" ? <Skeleton variant="rounded" height={260} sx={{ maxWidth: 680 }} /> : null}
      {state === "valid" && result?.test ? (
        <Box sx={{ ...cardSx, maxWidth: 680, borderTop: 5, borderTopColor: "warning.main" }}>
          <Typography component="h2" sx={{ fontWeight: 800, fontSize: 20, mb: 1 }}>Test receipt: not a real payment</Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            This receipt was issued while UoGPay was in test mode. No money was received and it must not be accepted as proof of payment.
          </Typography>
          <Box component="dl" sx={{ m: 0 }}>
            <Row label="Receipt number" value={result.receipt_number} />
            <Row label="Service category" value={result.category_name} />
            <Row label="Service name" value={result.service_name} />
            <Row label="Amount" value={formatMoney(result.amount, result.currency)} />
          </Box>
        </Box>
      ) : null}
      {state === "valid" && result && !result.test ? (
        <Box sx={{ ...cardSx, maxWidth: 680, borderTop: 5, borderTopColor: "success.main" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 2 }}>
            <Box aria-hidden sx={{ width: 44, height: 44, borderRadius: "50%", bgcolor: "#e5f5ea", color: "#13612e", display: "grid", placeItems: "center", fontSize: 24, fontWeight: 800 }}>✓</Box>
            <Box>
              <Typography component="h2" sx={{ fontWeight: 800, fontSize: 20 }}>Genuine UoGPay receipt</Typography>
              <Typography color="text.secondary">This receipt was issued by the university for a confirmed payment.</Typography>
            </Box>
          </Box>
          <Box component="dl" sx={{ m: 0 }}>
            <Row label="Receipt number" value={result.receipt_number} />
            <Row label="Status" value={result.status_label} />
            <Row label="Paid by" value={result.payer} />
            <Row label="Service category" value={result.category_name} />
            <Row label="Service name" value={result.service_name} />
            <Row label="Amount" value={formatMoney(result.amount, result.currency)} />
            <Row label="Payment method" value={result.method} />
            <Row label="Paid on" value={formatDateTime(result.paid_at)} />
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>Compare these details with the printed receipt. If they differ, the receipt may have been altered.</Typography>
        </Box>
      ) : null}
      {state === "invalid" ? (
        <Box sx={{ ...cardSx, maxWidth: 680, borderTop: 5, borderTopColor: "error.main" }}>
          <Typography component="h2" sx={{ fontWeight: 800, fontSize: 20, mb: 1 }}>Receipt not recognised</Typography>
          <Typography color="text.secondary">No confirmed UoGPay payment matches this code. The receipt may be altered or not issued by this university. Contact the finance office if you believe this is wrong.</Typography>
        </Box>
      ) : null}
      {state === "error" ? <Alert severity="error" sx={{ maxWidth: 680 }}>The receipt could not be checked right now. Try again in a moment.</Alert> : null}
    </PayPage>
  );
}


interface TestOrder { merchant_reference: string; status: string; status_label: string; service_name: string; amount: string; currency: string; method: string; return_url: string }

/** Simulated Telebirr checkout used while the platform runs UoGPay in test mode. */
export function PublicPayTestCheckout({ reference }: { reference: string }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [order, setOrder] = useState<TestOrder | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [busy, setBusy] = useState<"" | "PAID" | "FAILED" | "CANCELLED">("");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setToken(t);
    let active = true;
    payFetch<TestOrder>(`/test-checkout/${encodeURIComponent(reference)}/?t=${encodeURIComponent(t)}`).then((reply) => {
      if (!active) return;
      if (reply.ok && reply.body) { setOrder(reply.body); setState("ready"); }
      else setState(reply.status === 404 ? "missing" : "error");
    }).catch(() => active && setState("error"));
    return () => { active = false; };
  }, [reference]);

  const choose = async (outcome: "PAID" | "FAILED" | "CANCELLED") => {
    setBusy(outcome);
    setError("");
    const reply = await payFetch<{ return_url: string }>(`/test-checkout/${encodeURIComponent(reference)}/`, {
      method: "POST", body: JSON.stringify({ t: token, outcome }),
    }).catch(() => null);
    setBusy("");
    if (!reply?.ok || !reply.body?.return_url) { setError(apiMessage(reply?.body, "The test outcome could not be recorded. Try again.")); return; }
    router.push(reply.body.return_url);
  };

  return (
    <PayPage title="Test checkout" eyebrow="UoGPay test mode" back={{ href: `/uogpay/payments/${reference}`, label: "Back to the payment" }}
      intro="This page stands in for Telebirr while UoGPay is in test mode. No money moves.">
      <Box sx={{ ...cardSx, maxWidth: 620, display: "grid", gap: 2.5, borderTop: 5, borderTopColor: "warning.main" }}>
        <Alert severity="warning">Test mode: choosing an outcome here only simulates what Telebirr would report. Receipts from test payments are marked TEST.</Alert>
        {state === "loading" ? <Skeleton variant="rounded" height={160} /> : null}
        {state === "missing" ? <Alert severity="info">This test checkout is not available. Test mode may have been turned off, or the link is incomplete.</Alert> : null}
        {state === "error" ? <Alert severity="error">The test checkout could not be loaded. Try again in a moment.</Alert> : null}
        {order ? (
          <>
            <Box component="dl" sx={{ m: 0 }}>
              <Row label="Order" value={order.merchant_reference} />
              <Row label="Service" value={order.service_name} />
              <Row label="Amount" value={<Box component="span" sx={{ fontSize: 20, fontWeight: 800 }}>{formatMoney(order.amount, order.currency)}</Box>} />
              <Row label="Method" value={`${order.method} (simulated)`} />
              <Row label="Status" value={order.status_label} />
            </Box>
            {error ? <Alert severity="error">{error}</Alert> : null}
            {order.status === "PENDING" ? (
              <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap" }}>
                <Button variant="contained" color="success" disabled={Boolean(busy)} onClick={() => void choose("PAID")}>
                  {busy === "PAID" ? "Recording…" : "Simulate successful payment"}
                </Button>
                <Button variant="outlined" color="error" disabled={Boolean(busy)} onClick={() => void choose("FAILED")}>Simulate failed payment</Button>
                <Button variant="text" disabled={Boolean(busy)} onClick={() => void choose("CANCELLED")}>Cancel</Button>
              </Box>
            ) : (
              <Button component={Link} href={order.return_url} variant="contained" sx={{ justifySelf: "start" }}>Back to the payment</Button>
            )}
          </>
        ) : null}
      </Box>
    </PayPage>
  );
}
