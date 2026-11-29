"use client";
import {useParams} from "next/navigation";
import {SiteSection, useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteStaffProfileEditorPage} from "@/sites/site-staff-profile-editor";

export default function EditStaffProfilePage() {
  const {enabledModuleCodes, site} = useSiteAdmin();
  const params = useParams<{profileId: string}>();
  return (
    <SiteSection sectionKey="staff-directory">
      {enabledModuleCodes.includes("STAFF_DIRECTORY") ? (
        <SiteStaffProfileEditorPage siteId={site.id} mode="edit" profileId={params.profileId} />
      ) : null}
    </SiteSection>
  );
}
