"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacancyOverview } from "@/sites/site-job-vacancy-overview";

export default function JobNoticesOverviewPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? <SiteJobVacancyOverview /> : null}
    </SiteSection>
  );
}
