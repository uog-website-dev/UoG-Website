"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayMethods } from "@/sites/site-pay-catalog";

export default function PayMethodsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="pay">{enabledModuleCodes.includes("PAYMENTS") ? <SitePayMethods /> : null}</SiteSection>;
}
