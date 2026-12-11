import { Suspense } from "react";
import Typography from "@mui/material/Typography";
import { PublicProgramDetailPage } from "@/public-academics";

export default async function AcademicsProgramRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <Suspense fallback={<Typography role="status">Loading programme…</Typography>}>
      <PublicProgramDetailPage slug={slug} />
    </Suspense>
  );
}
