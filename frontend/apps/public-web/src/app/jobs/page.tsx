import { Suspense } from "react";
import Typography from "@mui/material/Typography";
import { PublicJobNoticeBoardPage } from "@/public-jobs";

export default function JobNoticeBoardRoute() {
  return (
    <Suspense fallback={<Typography role="status">Loading job vacancies...</Typography>}>
      <PublicJobNoticeBoardPage />
    </Suspense>
  );
}
