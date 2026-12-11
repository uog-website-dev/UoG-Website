import { Suspense } from "react";
import Typography from "@mui/material/Typography";
import { PublicAcademicsPage } from "@/public-academics";

export default function AcademicsRoute() {
  return (
    <Suspense fallback={<Typography role="status">Loading academics…</Typography>}>
      <PublicAcademicsPage />
    </Suspense>
  );
}
