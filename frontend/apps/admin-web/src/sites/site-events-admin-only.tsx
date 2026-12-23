"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Link from "next/link";

import { eventAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";

/** Shown to Event Managers who open a page only Site Administrators can use. */
export function EventsAdminOnly({ children }: { children: React.ReactNode }) {
  const { site, enabledModuleCodes, permissions } = useSiteAdmin();
  if (!enabledModuleCodes.includes("EVENTS")) return null;
  if (permissions.includes("sites.update")) return <>{children}</>;
  return (
    <Alert
      severity="info"
      action={<Button component={Link} href={eventAdminHref(site.id)} color="inherit" size="small">My Events</Button>}
    >
      Only site administrators can use this page. You can manage the events assigned to you from My Events.
    </Alert>
  );
}
