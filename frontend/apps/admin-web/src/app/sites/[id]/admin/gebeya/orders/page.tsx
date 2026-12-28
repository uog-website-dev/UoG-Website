"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaOrders } from "@/sites/site-gebeya";

export default function GebeyaOrdersPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaOrders /> : null}</SiteSection>;
}
