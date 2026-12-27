"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayCategories } from "@/sites/site-pay-catalog";

export default function PayCategoriesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="pay">{enabledModuleCodes.includes("PAYMENTS") ? <SitePayCategories /> : null}</SiteSection>;
}
