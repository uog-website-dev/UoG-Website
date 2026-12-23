"use client";
import {SiteSection, useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteStaffProfileEditorPage} from "@/sites/site-staff-profile-editor";
import type {SiteStaffProfile} from "@uog/types";
import type {ActionResult} from "@/organizations/contract";

export function StaffProfileEditClient({
  profileId,
  initial,
}: {
  profileId: string;
  initial: ActionResult<{data: SiteStaffProfile; etag: string | null}>;
}) {
  const {enabledModuleCodes, site} = useSiteAdmin();
  return (
    <SiteSection sectionKey="staff-directory">
      {enabledModuleCodes.includes("STAFF_DIRECTORY") ? (
        <SiteStaffProfileEditorPage
          key={profileId}
          siteId={site.id}
          mode="edit"
          profileId={profileId}
          initialProfile={initial.ok ? initial.data.data : null}
          initialEtag={initial.ok ? initial.data.etag : null}
          initialError={initial.ok ? null : initial.error}
        />
      ) : null}
    </SiteSection>
  );
}
