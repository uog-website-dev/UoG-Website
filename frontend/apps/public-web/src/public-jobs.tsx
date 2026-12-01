"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Container from "@mui/material/Container";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { SiteJobNoticeSettings } from "@uog/types";
import { defaultSiteJobNoticeSettings, jobNoticeSettingsFrom } from "@uog/types";
import { publicFetchInit } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type JobNoticeBoardResponse = {
  count: number;
  next: string | null;
  previous: string | null;
  results: Record<string, unknown>[];
  settings?: SiteJobNoticeSettings;
  scope_mode?: string;
};

function isJobNoticeBoard(value: unknown): value is JobNoticeBoardResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Number(row.count) >= 0 && Array.isArray(row.results);
}

export function PublicJobNoticeBoardPage() {
  usePublicBreadcrumbTitle("Job Notice Board");
  const [data, setData] = useState<JobNoticeBoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDisabled(false);
    setError(null);
    void fetch("/api/v1/site-context/jobs/", publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          setDisabled(true);
          setData(null);
          return;
        }
        if (!response.ok) {
          setError("Unable to load job vacancies right now.");
          return;
        }
        const json: unknown = await response.json();
        if (!active) return;
        if (!isJobNoticeBoard(json)) {
          setError("Unexpected response from the Job Notice Board.");
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setError("Unable to load job vacancies right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ py: 5 }}>
        <Stack spacing={2} role="status" aria-label="Loading job vacancies">
          <Skeleton variant="text" width={260} height={44} />
          <Skeleton variant="rectangular" height={120} />
        </Stack>
      </Container>
    );
  }

  if (disabled) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Box component="section" aria-labelledby="jobs-unavailable-heading">
          <Typography id="jobs-unavailable-heading" component="h1" variant="h4" fontWeight={700} gutterBottom>
            Page not found
          </Typography>
          <Typography color="text.secondary">
            The Job Notice Board is not enabled for this Site.
          </Typography>
        </Box>
      </Container>
    );
  }

  const settings = jobNoticeSettingsFrom(data?.settings ?? defaultSiteJobNoticeSettings());

  return (
    <Container maxWidth="lg" sx={{ py: 5 }}>
      <Stack spacing={3} component="section" aria-labelledby="job-notice-board-heading">
        <Box>
          <Typography id="job-notice-board-heading" component="h1" variant="h3" fontWeight={800} gutterBottom>
            Job Notice Board
          </Typography>
          <Typography color="text.secondary">
            Official vacancy announcements published for this Site.
          </Typography>
        </Box>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap aria-label="Board configuration">
          <Chip size="small" label={`Timezone: ${settings.timezone}`} variant="outlined" />
          <Chip size="small" label={`Sort: ${settings.default_sort}`} variant="outlined" />
          <Chip size="small" label={`Archive: ${settings.archive_visibility}`} variant="outlined" />
          <Chip size="small" label={`Page size: ${settings.page_size}`} variant="outlined" />
        </Stack>
        {data && data.results.length === 0 ? (
          <Alert severity="info">No open job vacancies are currently published for this Site.</Alert>
        ) : null}
      </Stack>
    </Container>
  );
}
