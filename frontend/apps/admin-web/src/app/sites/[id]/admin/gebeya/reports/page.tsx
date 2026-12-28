"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaReports } from "@/sites/site-gebeya";

export default function GebeyaReportsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaReports /> : null}</SiteSection>;
}
