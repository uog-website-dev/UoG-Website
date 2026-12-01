"use client";

import { useParams } from "next/navigation";

import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobVacancyEditor } from "@/sites/site-job-vacancy-editor";

export default function EditJobNoticePage() {
  const { enabledModuleCodes } = useSiteAdmin();
  const params = useParams<{ vacancyId?: string }>();
  const vacancyId = typeof params?.vacancyId === "string" ? params.vacancyId : "";

  return (
    <SiteSection sectionKey="job-notices">
      {enabledModuleCodes.includes("JOB_NOTICE_BOARD") && vacancyId ? (
        <SiteJobVacancyEditor mode="edit" vacancyId={vacancyId} />
      ) : null}
    </SiteSection>
  );
}
