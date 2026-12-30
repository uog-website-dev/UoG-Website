"use client";

import { useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { publicFetchInit } from "@uog/ui";
import type { EventRegistrationReceipt, SiteEventRecord } from "@uog/types";
import { ParticipantBadgeCard } from "@/public-event-badge";

function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const value = (Math.random() * 16) | 0;
    const digit = char === "x" ? value : (value & 0x3) | 0x8;
    return digit.toString(16);
  });
}

export function PublicEventRegistrationForm({ event }: { event: SiteEventRecord }) {
  const required = useMemo(
    () => event.registration_required_fields?.length
      ? event.registration_required_fields
      : ["participant_name", "email"],
    [event.registration_required_fields],
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<EventRegistrationReceipt | null>(null);

  const state = event.registration_state || (event.accepts_registration ? "OPEN" : "CLOSED");
  if (!event.registration_required || state === "OFF") return null;

  if (event.status === "CANCELLED") {
    return <Alert severity="warning">Registration is unavailable because this Event was cancelled.</Alert>;
  }

  const badgeLink = (
    <Link href={`/events/${encodeURIComponent(event.slug)}/badge`}>Already registered? Find your badge</Link>
  );

  if (receipt) {
    const waitlisted = receipt.status === "WAITLISTED";
    return (
      <Box
        component="section"
        id="register"
        aria-label="Registration complete"
        sx={{ display: "flex", flexDirection: "column", gap: 2, py: 1 }}
      >
        <Alert severity={waitlisted ? "info" : "success"}>
          {waitlisted
            ? `You are on the waitlist${receipt.waitlist_position ? ` (position ${receipt.waitlist_position})` : ""}. `
              + "Your badge will be available once your place is confirmed."
            : "Your registration is confirmed. Your badge is ready below."}
        </Alert>
        {receipt.badge ? (
          <ParticipantBadgeCard badge={receipt.badge} badgeCode={receipt.badge_code} />
        ) : (
          <Alert severity="info" sx={{ maxWidth: 560 }}>
            Your badge code is <strong>{receipt.badge_code}</strong>. Use it with your email to find your badge
            once your place is confirmed.
          </Alert>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 560, overflowWrap: "anywhere" }}>
          To cancel your registration later, keep this private cancellation code: <strong>{receipt.management_token}</strong>
        </Typography>
      </Box>
    );
  }

  if (state === "CLOSED" || state === "FULL") {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Alert severity="info">
          {state === "FULL" ? "This Event is full." : "Registration is currently closed."}
          {event.registration_notice ? ` ${event.registration_notice}` : ""}
        </Alert>
        {badgeLink}
      </Box>
    );
  }

  async function submit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(event.slug)}/registrations/`, {
        ...publicFetchInit(),
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          request_id: newRequestId(),
          participant_name: name,
          email,
          organization,
          phone,
          consent,
          website,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body?.email?.[0] || body?.non_field_errors?.[0] || body?.detail || "Registration could not be completed.";
        throw new Error(typeof message === "string" ? message : "Registration could not be completed.");
      }
      if (!body?.management_token || body.email) throw new Error("Registration response was not public-safe.");
      setReceipt({
        id: body.id,
        status: body.status,
        management_token: body.management_token,
        badge_code: body.badge_code ?? "",
        waitlist_position: body.waitlist_position ?? null,
        notification_status: body.notification_status ?? "",
        badge: body.badge && typeof body.badge.participant_name === "string" && !("email" in body.badge)
          ? body.badge
          : null,
      });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Registration could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box
      component="form"
      id="register"
      onSubmit={submit}
      aria-label="Event registration"
      sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560, py: 1 }}
    >
      <Typography component="h2" sx={{ fontSize: "1.25rem", fontWeight: 700 }}>
        Register{event.registration_category ? ` · ${event.registration_category}` : ""}
      </Typography>
      {event.registration_notice ? <Typography color="text.secondary">{event.registration_notice}</Typography> : null}
      {state === "WAITLIST_AVAILABLE" ? (
        <Alert severity="info">Confirmed seats are full. New registrations join the waitlist.</Alert>
      ) : null}
      <TextField
        label="Full name"
        value={name}
        onChange={(eventChange) => setName(eventChange.target.value)}
        required={required.includes("participant_name")}
        disabled={busy}
        fullWidth
        autoComplete="name"
      />
      <TextField
        label="Email"
        type="email"
        value={email}
        onChange={(eventChange) => setEmail(eventChange.target.value)}
        required={required.includes("email")}
        disabled={busy}
        fullWidth
        autoComplete="email"
      />
      {required.includes("organization") || organization ? (
        <TextField
          label="Organization"
          autoComplete="organization"
          value={organization}
          onChange={(eventChange) => setOrganization(eventChange.target.value)}
          required={required.includes("organization")}
          disabled={busy}
          fullWidth
        />
      ) : (
        <TextField
          label="Organization (optional)"
          autoComplete="organization"
          value={organization}
          onChange={(eventChange) => setOrganization(eventChange.target.value)}
          disabled={busy}
          fullWidth
        />
      )}
      {required.includes("phone") ? (
        <TextField
          type="tel"
          label="Phone"
          value={phone}
          onChange={(eventChange) => setPhone(eventChange.target.value)}
          required
          disabled={busy}
          fullWidth
          autoComplete="tel"
        />
      ) : null}
      <Box sx={{ position: "absolute", left: -10000, width: "1px", height: "1px", overflow: "hidden" }} aria-hidden>
        <TextField
          label="Website"
          inputProps={{ tabIndex: -1 }}
          autoComplete="off"
          value={website}
          onChange={(eventChange) => setWebsite(eventChange.target.value)}
        />
      </Box>
      <FormControlLabel
        control={<Checkbox checked={consent} onChange={(eventChange) => setConsent(eventChange.target.checked)} disabled={busy} />}
        label="I agree to be contacted about this Event and understand my details are held by this Site."
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Button type="submit" variant="contained" disabled={busy || !consent}>
        {busy ? "Submitting…" : state === "WAITLIST_AVAILABLE" ? "Join waitlist" : "Submit registration"}
      </Button>
      {badgeLink}
    </Box>
  );
}
