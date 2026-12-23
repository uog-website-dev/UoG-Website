"use client";
import {SiteSection, useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteStaffProfileEditorPage} from "@/sites/site-staff-profile-editor";
import type {SiteStaffProfile} from "@uog/types";
import type {ActionResult} from "@/organizations/contract";

export function StaffProfilePreviewClient({
  profileId,
  initial,
}: {
  profileId: string;
  initial: ActionResult<SiteStaffProfile>;
}) {
  const {enabledModuleCodes, site} = useSiteAdmin();
  return (
    <SiteSection sectionKey="staff-directory">
      {enabledModuleCodes.includes("STAFF_DIRECTORY") ? (
        <SiteStaffProfileEditorPage
          key={profileId}
          siteId={site.id}
          mode="preview"
          profileId={profileId}
          initialProfile={initial.ok ? initial.data : null}
          initialError={initial.ok ? null : initial.error}
        />
      ) : null}
    </SiteSection>
  );
}
