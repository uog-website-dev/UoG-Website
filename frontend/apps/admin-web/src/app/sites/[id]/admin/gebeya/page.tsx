"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaOverview } from "@/sites/site-gebeya";

export default function GebeyaOverviewPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaOverview /> : null}</SiteSection>;
}
