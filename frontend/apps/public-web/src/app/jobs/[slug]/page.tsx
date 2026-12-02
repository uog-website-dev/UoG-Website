import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Typography from "@mui/material/Typography";
import { PublicJobNoticeDetailPage } from "@/public-jobs";
import { jobVacancyRouteMetadata, publicJobVacancyPayload } from "@/public-metadata";
import type { PublicVacancyRecord } from "@uog/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return jobVacancyRouteMetadata(slug);
}

function seedVacancy(
  payload: Awaited<ReturnType<typeof publicJobVacancyPayload>>,
): PublicVacancyRecord | null {
  if (!payload || payload.status !== 200 || !payload.body || typeof payload.body !== "object") {
    return null;
  }
  const row = payload.body as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.title !== "string") {
    return null;
  }
  if (row.status === "DRAFT" || "created_by" in row || "scheduled_publish_at" in row) {
    return null;
  }
  return row as unknown as PublicVacancyRecord;
}

export default async function PublicJobDetailRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const payload = await publicJobVacancyPayload(slug);
  const initialVacancy = seedVacancy(payload);
  if (!initialVacancy) {
    notFound();
  }
  if (slug !== initialVacancy.slug) {
    redirect(`/jobs/${encodeURIComponent(initialVacancy.slug)}`);
  }
  return (
    <Suspense fallback={<Typography role="status">Loading vacancy notice…</Typography>}>
      <PublicJobNoticeDetailPage slug={initialVacancy.slug} initialVacancy={initialVacancy} />
    </Suspense>
  );
}
