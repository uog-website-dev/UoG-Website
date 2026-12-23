"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "next/link";

import { PageHeader } from "@/page-header";
import { usePathname } from "next/navigation";

import { EVENT_NAV_ITEMS, eventAdminHref } from "@/sites/site-admin";
import { normalizeAdminPathname } from "@/navigation";
import { useSiteAdmin } from "@/sites/site-admin-frame";

export function SiteEventsNav({ title, description }: { title: string; description?: string }) {
  const { site, permissions } = useSiteAdmin();
  const isAdmin = permissions.includes("sites.update");
  const path = normalizeAdminPathname(usePathname());
  const items = EVENT_NAV_ITEMS.filter((item) => isAdmin || !item.adminOnly);
  return (
    <PageHeader title={title} description={description}>
      <Box component="nav" aria-label="Events" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {items.map((item) => {
          const href = eventAdminHref(site.id, item.suffix);
          const active = item.suffix
            ? path === href || path.startsWith(`${href}/`)
            : path === href || path === `${href}/` || /\/events\/[^/]+\/edit\/?$/.test(path);
          return (
            <Button
              key={item.key}
              component={Link}
              href={href}
              variant={active ? "contained" : "outlined"}
              aria-current={active ? "page" : undefined}
              size="small"
            >
              {item.key === "all" && !isAdmin ? "My Events" : item.label}
            </Button>
          );
        })}
      </Box>
    </PageHeader>
  );
}
