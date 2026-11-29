import { Suspense } from "react";
import Typography from "@mui/material/Typography";
import { PublicStaffDirectoryPage } from "@/public-staff";

export default function StaffDirectoryRoute() {
  return (
    <Suspense fallback={<Typography role="status">Loading staff…</Typography>}>
      <PublicStaffDirectoryPage />
    </Suspense>
  );
}
