"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacancyEditor } from "@/sites/site-job-vacancy-editor";

export default function NewJobNoticePage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? (
        <SiteJobVacancyEditor mode="create" />
      ) : null}
    </SiteSection>
  );
}
