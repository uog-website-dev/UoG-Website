"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";

import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";

export function SiteJobNoticesSectionView({
  mode,
}: {
  mode: "all" | "new" | "categories";
}) {
  const { site } = useSiteAdmin();

  const headings: Record<typeof mode, { title: string; empty: string }> = {
    all: {
      title: "All Vacancies",
      empty: "No vacancies yet. Configure settings before publishing.",
    },
    new: {
      title: "Add Vacancy",
      empty: "Create a vacancy notice for this Site.",
    },
    categories: {
      title: "Vacancy Categories",
      empty: "No vacancy categories yet.",
    },
  };

  const copy = headings[mode];

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav title={copy.title} />
      <Paper variant="outlined" sx={{ p: 3, maxWidth: 720 }}>
        <Stack spacing={2}>
          <Typography color="text.secondary">{copy.empty}</Typography>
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
