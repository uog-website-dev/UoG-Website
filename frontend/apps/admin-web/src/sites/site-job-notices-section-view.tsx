"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getSiteJobNoticeSettings } from "@/app/sites/job-notice-actions";
import type { SiteJobNoticeSettingsEnvelope } from "@/app/sites/job-notice-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage } from "@/sites/staff-error";

export function SiteJobNoticesSectionView({
  mode,
}: {
  mode: "all" | "new" | "categories";
}) {
  const { site } = useSiteAdmin();
  const [loaded, setLoaded] = useState<SiteJobNoticeSettingsEnvelope | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    void getSiteJobNoticeSettings(site.id).then((result) => {
      if (!active) return;
      if (result.ok) {
        setLoaded(result.data.data);
      } else {
        setError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [site.id]);

  const headings: Record<typeof mode, { title: string; description: string; empty: string }> = {
    all: {
      title: "All Vacancies",
      description: `Job vacancies published within ${site.name}'s authorized organizational scope.`,
      empty:
        "No vacancies have been created for this Site yet. Configure defaults in Settings before publishing vacancies.",
    },
    new: {
      title: "Add Vacancy",
      description: `Create a new vacancy notice for ${site.name}.`,
      empty:
        "Vacancy authoring forms will bind to this Site's configured Organization subtree and timezone.",
    },
    categories: {
      title: "Vacancy Categories",
      description: `Organize vacancy types and categories for ${site.name}.`,
      empty:
        "No vacancy categories have been configured for this Site yet.",
    },
  };

  const copy = headings[mode];
  const errorMessage = staffErrorMessage(error);
  const scope = loaded?.scope;

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav title={copy.title} description={copy.description} />
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 720 }}>
        <Stack spacing={2}>
          <Typography color="text.secondary">{copy.empty}</Typography>
          {loaded ? (
            <Alert severity="info">
              Active board route: <strong>{loaded.settings.public_list_path}</strong> · Timezone:{" "}
              <strong>{loaded.settings.timezone}</strong> · Scope mode:{" "}
              <strong>{scope?.mode ?? "mapped_organization"}</strong>
              {scope?.aggregation_site_ids?.length
                ? ` (read-only aggregation across child Sites: ${scope.aggregation_site_ids.join(", ")})`
                : ""}
            </Alert>
          ) : null}
          <Box>
            <Button
              component={Link}
              href={jobNoticesAdminHref(site.id, "/settings")}
              variant="outlined"
              size="small"
            >
              Configure Job Notice Settings
            </Button>
          </Box>
        </Stack>
      </Paper>
    </Stack>
  );
}
