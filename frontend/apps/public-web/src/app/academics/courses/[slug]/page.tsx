import { Suspense } from "react";
import Typography from "@mui/material/Typography";
import { PublicCourseDetailPage } from "@/public-academics";

export default async function AcademicsCourseRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <Suspense fallback={<Typography role="status">Loading course…</Typography>}>
      <PublicCourseDetailPage slug={slug} />
    </Suspense>
  );
}
