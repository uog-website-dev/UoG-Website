"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacancyCategories } from "@/sites/site-job-vacancy-categories";

export default function JobNoticeCategoriesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? <SiteJobVacancyCategories /> : null}
    </SiteSection>
  );
}
