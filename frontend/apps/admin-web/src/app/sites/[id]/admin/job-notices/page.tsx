"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacanciesList } from "@/sites/site-job-vacancies-list";

export default function JobNoticesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? <SiteJobVacanciesList /> : null}
    </SiteSection>
  );
}
