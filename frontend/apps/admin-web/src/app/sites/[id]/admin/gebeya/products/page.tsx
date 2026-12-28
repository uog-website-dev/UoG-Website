"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaProducts } from "@/sites/site-gebeya";

export default function GebeyaProductsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaProducts /> : null}</SiteSection>;
}
