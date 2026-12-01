"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesSectionView } from "@/sites/site-job-notices-section-view";

export default function JobNoticeCategoriesPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? (
        <SiteJobNoticesSectionView mode="categories" />
      ) : null}
    </SiteSection>
  );
}
