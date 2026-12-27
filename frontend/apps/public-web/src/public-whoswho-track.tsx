"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

import { PageBanner } from "@/public-motion";

export function PublicWhoWhoTrack() {
  const site = usePublicSiteBranding();
  const [reference, setReference] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<{ reference_number: string; status: string; status_label?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  usePublicBreadcrumbTitle("Track application");

  if (!site.modules.whoswho) {
    return (
      <Box sx={{ maxWidth: 960, mx: "auto", px: 2, py: 6 }}>
        <Typography component="h1" variant="h4">Who's Who is not available</Typography>
      </Box>
    );
  }

  async function lookup() {
    setRecord(null);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/site-context/whoswho/applications/status/", {
        ...publicFetchInit(),
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ reference_number: reference, applicant_email: email }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.reference_number) throw new Error("No application matches that number and email.");
      setRecord({ reference_number: body.reference_number, status: body.status, status_label: body.status_label });
    } catch (cause) {
      setRecord(null);
      setError(cause instanceof Error ? cause.message : "The application status could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box data-page-bleed="true">
      <PageBanner overline="Who's Who" title="Track an application">
        <Typography>Enter the application number and the email used on the application to see where it is in review.</Typography>
      </PageBanner>
      <Box sx={{ maxWidth: 860, mx: "auto", px: 2, py: 5 }}>
        <Stack spacing={2} component="form" className="whoswho-print-hide" onSubmit={(event) => { event.preventDefault(); void lookup(); }}>
          <TextField label="Application number" value={reference} onChange={(event) => setReference(event.target.value)} required />
          <TextField label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <Button type="submit" variant="contained" disabled={busy}>{busy ? "Checking…" : "Check status"}</Button>
        </Stack>
        {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
        {record ? (
          <Box sx={{ mt: 3 }}>
            <Alert severity="info" sx={{ mb: 2 }}>{record.reference_number} &middot; Current status: {record.status_label || record.status}</Alert>
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}
