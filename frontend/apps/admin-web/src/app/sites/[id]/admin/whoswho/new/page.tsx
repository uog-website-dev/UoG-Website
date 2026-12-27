"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteWhoWhoEditor } from "@/sites/site-whoswho";

export default function NewWhoWhoPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="whoswho">
      {enabledModuleCodes.includes("WHO_IS_WHO") ? <SiteWhoWhoEditor /> : null}
    </SiteSection>
  );
}
