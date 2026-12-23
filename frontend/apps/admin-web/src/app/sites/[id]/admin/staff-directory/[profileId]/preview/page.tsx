import {notFound} from "next/navigation";
import {previewSiteStaffProfile} from "@/app/sites/staff-profile-actions";
import {StaffProfilePreviewClient} from "./preview-client";

export default async function PreviewStaffProfilePage({
  params,
}: {
  params: Promise<{id: string; profileId: string}>;
}) {
  const {id, profileId} = await params;
  if (!/^[1-9]\d*$/.test(id) || !profileId) notFound();
  const initial = await previewSiteStaffProfile(Number(id), profileId);
  return <StaffProfilePreviewClient profileId={profileId} initial={initial} />;
}
