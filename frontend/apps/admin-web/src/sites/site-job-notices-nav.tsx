"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { JOB_NOTICE_NAV_ITEMS, jobNoticesAdminHref } from "@/sites/site-admin";
import { normalizeAdminPathname } from "@/navigation";
import { useSiteAdmin } from "@/sites/site-admin-frame";

export function SiteJobNoticesNav({ title, description }: { title: string; description?: string }) {
  const { site } = useSiteAdmin();
  const path = normalizeAdminPathname(usePathname());
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box>
        <Typography component="h1" variant="h4" sx={{ fontWeight: 700 }}>{title}</Typography>
        {description ? <Typography color="text.secondary">{description}</Typography> : null}
      </Box>
      <Box component="nav" aria-label="Job Notices" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {JOB_NOTICE_NAV_ITEMS.map((item) => {
          const href = jobNoticesAdminHref(site.id, item.suffix);
          const active = item.suffix
            ? path === href || path.startsWith(`${href}/`)
            : path === href || path === `${href}/`;
          return (
            <Button
              key={item.key}
              component={Link}
              href={href}
              variant={active ? "contained" : "outlined"}
              size="small"
            >
              {item.label}
            </Button>
          );
        })}
      </Box>
    </Box>
  );
}
