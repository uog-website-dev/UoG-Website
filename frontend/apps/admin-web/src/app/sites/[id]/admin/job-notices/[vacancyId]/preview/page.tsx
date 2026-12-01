"use client";

import { useParams } from "next/navigation";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacancyPreview } from "@/sites/site-job-vacancy-preview";

export default function PreviewJobNoticePage() {
  const { enabledModuleCodes } = useSiteAdmin();
  const params = useParams<{ vacancyId?: string }>();
  const vacancyId = typeof params?.vacancyId === "string" ? params.vacancyId : "";

  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") && vacancyId ? (
        <SiteJobVacancyPreview vacancyId={vacancyId} />
      ) : null}
    </SiteSection>
  );
}
