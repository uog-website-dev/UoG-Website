"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "next/link";

import { PageHeader } from "@/page-header";
import {usePathname} from "next/navigation";

import {COURSE_CATALOG_NAV_ITEMS, courseCatalogAdminHref} from "@/sites/site-admin";
import {normalizeAdminPathname} from "@/navigation";
import {useSiteAdmin} from "@/sites/site-admin-frame";

export function SiteCourseCatalogNav({title, description}: {title: string; description?: string}) {
  const {site} = useSiteAdmin();
  const path = normalizeAdminPathname(usePathname());
  return (
    <PageHeader title={title} description={description}>
      <Box component="nav" aria-label="Course Catalog" sx={{display: "flex", gap: 1, flexWrap: "wrap"}}>
        {COURSE_CATALOG_NAV_ITEMS.map((item) => {
          const href = courseCatalogAdminHref(site.id, item.suffix);
          const active = item.suffix ? path === href || path.startsWith(`${href}/`) : path === href || path === `${href}/`;
          return (
            <Button key={item.key} component={Link} href={href} variant={active ? "contained" : "outlined"}
              aria-current={active ? "page" : undefined} size="small">
              {item.label}
            </Button>
          );
        })}
      </Box>
    </PageHeader>
  );
}
