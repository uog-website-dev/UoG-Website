"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayReports } from "@/sites/site-pay";

export default function PayReportsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="pay">{enabledModuleCodes.includes("PAYMENTS") ? <SitePayReports /> : null}</SiteSection>;
}
