"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayServices } from "@/sites/site-pay-catalog";

export default function PayServicesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="pay">{enabledModuleCodes.includes("PAYMENTS") ? <SitePayServices /> : null}</SiteSection>;
}
