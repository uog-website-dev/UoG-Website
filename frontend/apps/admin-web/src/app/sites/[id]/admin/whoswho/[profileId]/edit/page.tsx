"use client";
import { use } from "react";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteWhoWhoEditor } from "@/sites/site-whoswho";

export default function EditWhoWhoPage({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = use(params);
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="whoswho">
      {enabledModuleCodes.includes("WHO_IS_WHO") ? <SiteWhoWhoEditor profileId={profileId} /> : null}
    </SiteSection>
  );
}
