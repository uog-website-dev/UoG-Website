"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteWhoWhoList } from "@/sites/site-whoswho";

export default function WhoWhoPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="whoswho">
      {enabledModuleCodes.includes("WHO_IS_WHO") ? <SiteWhoWhoList /> : null}
    </SiteSection>
  );
}
