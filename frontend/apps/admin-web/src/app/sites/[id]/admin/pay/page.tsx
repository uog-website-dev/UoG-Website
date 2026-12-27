"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayOverview } from "@/sites/site-pay";

export default function PayOverviewPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="pay">{enabledModuleCodes.includes("PAYMENTS") ? <SitePayOverview /> : null}</SiteSection>;
}
