"use client";
import { use } from "react";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteWhoWhoReview } from "@/sites/site-whoswho-review";

export default function WhoWhoReviewPage({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = use(params);
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="whoswho">
      {enabledModuleCodes.includes("WHO_IS_WHO") ? <SiteWhoWhoReview profileId={profileId} /> : null}
    </SiteSection>
  );
}
