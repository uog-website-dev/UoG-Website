"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { VacancyRecord } from "@uog/types";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getSiteVacancyPreview } from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage } from "@/sites/staff-error";

export function SiteJobVacancyPreview({ vacancyId }: { vacancyId: string }) {
  const { site } = useSiteAdmin();
  const [vacancy, setVacancy] = useState<VacancyRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getSiteVacancyPreview(site.id, vacancyId).then((result) => {
      if (!active) return;
      if (result.ok) {
        setVacancy(result.data);
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [site.id, vacancyId]);

  const errorMessage = staffErrorMessage(error);

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="Vacancy Preview"
        description="Safe sanitized admin preview matching public vacancy rendering."
      />

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      <Paper variant="outlined" sx={{ p: 3 }}>
        {loading ? (
          <Typography color="text.secondary">Loading preview…</Typography>
        ) : vacancy ? (
          <Stack spacing={2.5}>
            <Alert severity={vacancy.status === "PUBLISHED" ? "success" : "info"}>
              Previewing <strong>{vacancy.status}</strong> vacancy ({vacancy.reference_number}). Rich text has been sanitized server-side.
            </Alert>
            <Box>
              <Typography variant="h4" fontWeight={700} gutterBottom>
                {vacancy.title}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip size="small" label={`Ref: ${vacancy.reference_number}`} />
                <Chip size="small" label={vacancy.organization_name ?? `Org #${vacancy.organization}`} variant="outlined" />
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
                <Typography variant="h6" gutterBottom>
                  Description
                </Typography>
                <Box
                  data-testid="vacancy-preview-description"
                  dangerouslySetInnerHTML={{ __html: vacancy.description }}
                />
              </Box>
            ) : null}

            {vacancy.duties ? (
              <Box>
                <Typography variant="h6" gutterBottom>
                  Duties &amp; Responsibilities
                </Typography>
                <Box
                  data-testid="vacancy-preview-duties"
                  dangerouslySetInnerHTML={{ __html: vacancy.duties }}
                />
              </Box>
            ) : null}

            {vacancy.requirements ? (
              <Box>
                <Typography variant="h6" gutterBottom>
                  Requirements &amp; Qualifications
                </Typography>
                <Box
                  data-testid="vacancy-preview-requirements"
                  dangerouslySetInnerHTML={{ __html: vacancy.requirements }}
                />
              </Box>
            ) : null}

            <Stack direction="row" spacing={2}>
              <Button
                component={Link}
                href={jobNoticesAdminHref(site.id, `/${vacancy.id}/edit`)}
                variant="contained"
              >
                Edit vacancy
              </Button>
              <Button component={Link} href={jobNoticesAdminHref(site.id)} variant="outlined">
                Back to list
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </Paper>
    </Stack>
  );
}
