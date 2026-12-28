"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaCategories } from "@/sites/site-gebeya";

export default function GebeyaCategoriesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaCategories /> : null}</SiteSection>;
}
