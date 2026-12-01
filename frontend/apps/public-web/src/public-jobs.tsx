"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Container from "@mui/material/Container";
import Divider from "@mui/material/Divider";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import type { PublicVacancyRecord, SiteJobNoticeSettings } from "@uog/types";
import { defaultSiteJobNoticeSettings, jobNoticeSettingsFrom } from "@uog/types";
import { publicFetchInit } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type JobNoticeBoardResponse = {
  count: number;
  next: string | null;
  previous: string | null;
  results: PublicVacancyRecord[];
  settings?: SiteJobNoticeSettings;
  scope_mode?: string;
};

function isJobNoticeBoard(value: unknown): value is JobNoticeBoardResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Number(row.count) >= 0 && Array.isArray(row.results);
}

function isPublicVacancy(value: unknown): value is PublicVacancyRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.title === "string" && typeof row.slug === "string";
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
        {data && data.results.length > 0 ? (
          <Stack spacing={2}>
            {data.results.map((vacancy) => (
              <Card key={vacancy.id} variant="outlined">
                <CardContent>
                  <Stack spacing={1.5}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Chip size="small" label={vacancy.reference_number} />
                      {vacancy.organization_name ? (
                        <Chip size="small" label={vacancy.organization_name} variant="outlined" />
                      ) : null}
                      <Chip size="small" label={vacancy.employment_category} variant="outlined" />
                      <Chip size="small" label={vacancy.employment_type} variant="outlined" />
                      <Chip size="small" label={`Positions: ${vacancy.positions_count}`} variant="outlined" />
                      {vacancy.location ? (
                        <Chip size="small" label={vacancy.location} variant="outlined" />
                      ) : null}
                    </Stack>
                    <Typography variant="h5" fontWeight={700}>
                      {vacancy.title}
                    </Typography>
                    {vacancy.summary ? (
                      <Typography color="text.secondary">{vacancy.summary}</Typography>
                    ) : null}
                    <Box>
                      <Button component={Link} href={`/jobs/${encodeURIComponent(vacancy.slug)}`} variant="outlined" size="small">
                        View vacancy details
                      </Button>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        ) : null}
      </Stack>
    </Container>
  );
}

export function PublicJobNoticeDetailPage({ slug }: { slug: string }) {
  usePublicBreadcrumbTitle("Vacancy Notice");
  const [vacancy, setVacancy] = useState<PublicVacancyRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);
    void fetch(`/api/v1/site-context/jobs/${encodeURIComponent(slug)}/`, publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          setNotFound(true);
          return;
        }
        if (!response.ok) {
          setError("Unable to load this vacancy notice right now.");
          return;
        }
        const json: unknown = await response.json();
        if (!active) return;
        if (!isPublicVacancy(json)) {
          setError("Unexpected vacancy response.");
          return;
        }
        setVacancy(json);
      })
      .catch(() => {
        if (active) setError("Unable to load this vacancy notice right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 5 }}>
        <Skeleton variant="text" width={320} height={48} />
        <Skeleton variant="rectangular" height={180} />
      </Container>
    );
  }

  if (notFound || !vacancy) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Typography component="h1" variant="h4" fontWeight={700} gutterBottom>
          Vacancy not found
        </Typography>
        <Typography color="text.secondary" gutterBottom>
          {error ?? "This vacancy notice is not currently published on this Site."}
        </Typography>
        <Button component={Link} href="/jobs" variant="outlined" sx={{ mt: 2 }}>
          Back to Job Notice Board
        </Button>
      </Container>
    );
  }

  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Stack spacing={3}>
        <Box>
          <Typography component="h1" variant="h3" fontWeight={800} gutterBottom>
            {vacancy.title}
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={`Ref: ${vacancy.reference_number}`} />
            {vacancy.organization_name ? (
              <Chip size="small" label={vacancy.organization_name} variant="outlined" />
            ) : null}
            <Chip size="small" label={vacancy.employment_category} variant="outlined" />
            <Chip size="small" label={vacancy.employment_type} variant="outlined" />
            <Chip size="small" label={`Positions: ${vacancy.positions_count}`} variant="outlined" />
            {vacancy.location ? <Chip size="small" label={vacancy.location} variant="outlined" /> : null}
          </Stack>
        </Box>

        {vacancy.summary ? (
          <Typography variant="body1" color="text.secondary">
            {vacancy.summary}
          </Typography>
        ) : null}

        <Divider />

        {vacancy.description ? (
          <Box>
            <Typography variant="h5" gutterBottom>
              Description
            </Typography>
            <Box
              data-testid="public-vacancy-description"
              dangerouslySetInnerHTML={{ __html: vacancy.description }}
            />
          </Box>
        ) : null}

        {vacancy.duties ? (
          <Box>
            <Typography variant="h5" gutterBottom>
              Duties &amp; Responsibilities
            </Typography>
            <Box
              data-testid="public-vacancy-duties"
              dangerouslySetInnerHTML={{ __html: vacancy.duties }}
            />
          </Box>
        ) : null}

        {vacancy.requirements ? (
          <Box>
            <Typography variant="h5" gutterBottom>
              Requirements &amp; Qualifications
            </Typography>
            <Box
              data-testid="public-vacancy-requirements"
              dangerouslySetInnerHTML={{ __html: vacancy.requirements }}
            />
          </Box>
        ) : null}

        <Box>
          <Button component={Link} href="/jobs" variant="outlined">
            Back to Job Notice Board
          </Button>
        </Box>
      </Stack>
    </Container>
  );
}
