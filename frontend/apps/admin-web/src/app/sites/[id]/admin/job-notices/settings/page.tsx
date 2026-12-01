"use client";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticeSettingsPanel } from "@/sites/site-job-notice-settings-panel";

export default function JobNoticeSettingsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") ? (
        <SiteJobNoticeSettingsPanel />
      ) : null}
    </SiteSection>
  );
}
