"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";

import { defaultSiteJobNoticeSettings, jobNoticeSettingsFrom } from "@uog/types";
import type {
  JobNoticeArchiveVisibility,
  JobNoticeSort,
  SiteJobNoticeSettings,
} from "@uog/types";
import { FormErrorSummary } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import {
  getSiteJobNoticeSettings,
  updateSiteJobNoticeSettings,
} from "@/app/sites/job-notice-actions";
import type { SiteJobNoticeSettingsEnvelope } from "@/app/sites/job-notice-actions";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function SiteJobNoticeSettingsPanel() {
  const { site } = useSiteAdmin();
  return <JobNoticeSettingsEditor key={site.id} siteId={site.id} siteName={site.name} />;
}

function JobNoticeSettingsEditor({ siteId, siteName }: { siteId: number; siteName: string }) {
  const [loaded, setLoaded] = useState<SiteJobNoticeSettingsEnvelope | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [values, setValues] = useState<SiteJobNoticeSettings>(defaultSiteJobNoticeSettings);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setBusy(true);
    setError(null);
    void getSiteJobNoticeSettings(siteId)
      .then((settingsResult) => {
        if (!active) return;
        const settings = unwrap(settingsResult);
        if (settings.data.site !== siteId) {
          throw new Error("Job Notice Board settings belong to another Site.");
        }
        setLoaded(settings.data);
        setEtag(settings.etag);
        setValues(jobNoticeSettingsFrom(settings.data.settings));
      })
      .catch((cause) => {
        if (active) setError(cause);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [siteId]);

  async function saveSettings() {
    if (!etag) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await updateSiteJobNoticeSettings(siteId, etag, values);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setLoaded(result.data.data);
    setEtag(result.data.etag);
    setValues(jobNoticeSettingsFrom(result.data.data.settings));
    setNotice("Job Notice Board settings saved for this Site.");
  }

  const set = <K extends keyof SiteJobNoticeSettings>(key: K, value: SiteJobNoticeSettings[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);
  const scope = loaded?.scope;

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="Job Notice Board Settings"
        description={`Board defaults, archive visibility, timezone, public route, and aggregation eligibility for ${siteName}.`}
      />
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {!loaded && !error ? <Typography role="status">Loading Job Notice Board settings...</Typography> : null}
      {loaded ? (
        <Box
          component="section"
          aria-labelledby="job-notice-settings-form"
          sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}
        >
          <Typography id="job-notice-settings-form" variant="h6" component="h2">
            Configuration
          </Typography>
          <TextField
            label="Page size"
            type="number"
            value={values.page_size}
            onChange={(event) => set("page_size", Number(event.target.value))}
            error={Boolean(fields.page_size)}
            helperText={fields.page_size ?? "Between 5 and 100 vacancies per public page"}
            disabled={busy}
            fullWidth
            inputProps={{ min: 5, max: 100, step: 1 }}
          />
          <FormControl fullWidth disabled={busy} error={Boolean(fields.default_sort)}>
            <InputLabel id="job-notice-default-sort-label">Default sort</InputLabel>
            <Select
              labelId="job-notice-default-sort-label"
              label="Default sort"
              value={values.default_sort}
              onChange={(event) => set("default_sort", event.target.value as JobNoticeSort)}
            >
              <MenuItem value="CLOSING_SOONEST">Closing soonest</MenuItem>
              <MenuItem value="PUBLISHED_DESC">Newest published</MenuItem>
              <MenuItem value="TITLE_ASC">Title (A-Z)</MenuItem>
              <MenuItem value="DEPARTMENT_ASC">Department (A-Z)</MenuItem>
            </Select>
          </FormControl>
          <FormControl fullWidth disabled={busy} error={Boolean(fields.archive_visibility)}>
            <InputLabel id="job-notice-archive-visibility-label">Archive visibility</InputLabel>
            <Select
              labelId="job-notice-archive-visibility-label"
              label="Archive visibility"
              value={values.archive_visibility}
              onChange={(event) =>
                set("archive_visibility", event.target.value as JobNoticeArchiveVisibility)
              }
            >
              <MenuItem value="SHOW_CLOSED">Show closed vacancies with badge</MenuItem>
              <MenuItem value="ARCHIVE_TAB">Separate archive tab</MenuItem>
              <MenuItem value="HIDE_CLOSED">Hide closed vacancies publicly</MenuItem>
            </Select>
          </FormControl>
          <TextField
            label="Timezone"
            value={values.timezone}
            onChange={(event) => set("timezone", event.target.value)}
            error={Boolean(fields.timezone)}
            helperText={fields.timezone ?? "IANA timezone used for closing dates (e.g. Africa/Addis_Ababa)"}
            disabled={busy}
            fullWidth
          />
          <TextField
            label="Public board route"
            value={values.public_list_path}
            onChange={(event) => set("public_list_path", event.target.value)}
            error={Boolean(fields.public_list_path)}
            helperText={fields.public_list_path ?? "Same-site path visitors use for the Job Notice Board"}
            disabled={busy}
            fullWidth
          />
          <FormControlLabel
            control={
              <Switch
                checked={values.public_aggregation_eligible}
                onChange={(event) => set("public_aggregation_eligible", event.target.checked)}
                disabled={busy}
              />
            }
            label="Eligible for University Main read-only aggregation"
          />
          <Alert severity="info">
            Board scope is resolved server-side from this Site&apos;s mapped Organization
            {scope?.organization_unit_id != null ? ` (#${scope.organization_unit_id})` : ""}.
            Mode: {scope?.mode ?? "mapped_organization"}. Allowed organization units:{" "}
            {scope?.organization_ids?.length ?? 0}. Aggregation write access:{" "}
            {loaded.aggregation_write_access ? "yes" : "no"}.
            {scope?.aggregation_site_ids?.length
              ? ` Eligible child Sites: ${scope.aggregation_site_ids.join(", ")}.`
              : " No aggregated child Sites."}
          </Alert>
          <Box>
            <Button variant="contained" onClick={() => void saveSettings()} disabled={busy || !etag}>
              Save Job Notice settings
            </Button>
          </Box>
        </Box>
      ) : null}
    </Stack>
  );
}
