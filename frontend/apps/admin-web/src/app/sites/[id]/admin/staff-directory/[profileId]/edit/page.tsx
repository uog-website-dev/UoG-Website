import {notFound} from "next/navigation";
import {getSiteStaffProfile} from "@/app/sites/staff-profile-actions";
import {StaffProfileEditClient} from "./edit-client";

export default async function EditStaffProfilePage({
  params,
}: {
  params: Promise<{id: string; profileId: string}>;
}) {
  const {id, profileId} = await params;
  if (!/^[1-9]\d*$/.test(id) || !profileId) notFound();
  const initial = await getSiteStaffProfile(Number(id), profileId);
  return <StaffProfileEditClient profileId={profileId} initial={initial} />;
}
