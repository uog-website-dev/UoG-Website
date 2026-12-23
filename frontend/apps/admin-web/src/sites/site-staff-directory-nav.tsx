"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "next/link";
import type { ReactNode } from "react";

import { PageHeader } from "@/page-header";
import { usePathname } from "next/navigation";

import { STAFF_NAV_ITEMS, staffAdminHref } from "@/sites/site-admin";
import { normalizeAdminPathname } from "@/navigation";
import { useSiteAdmin } from "@/sites/site-admin-frame";

export function SiteStaffDirectoryNav({ title, description, status }: { title: string; description?: string; status?: ReactNode }) {
  const { site } = useSiteAdmin();
  const path = normalizeAdminPathname(usePathname());
  return (
    <PageHeader title={title} description={description} status={status}>
      <Box component="nav" aria-label="Staff Directory" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {STAFF_NAV_ITEMS.map((item) => {
          const href = staffAdminHref(site.id, item.suffix);
          const active = item.suffix
            ? path === href || path.startsWith(`${href}/`)
            : path === href || path === `${href}/`;
          return (
            <Button
              key={item.key}
              component={Link}
              href={href}
              variant={active ? "contained" : "outlined"}
              aria-current={active ? "page" : undefined}
              size="small"
            >
              {item.label}
            </Button>
          );
        })}
      </Box>
    </PageHeader>
  );
}
