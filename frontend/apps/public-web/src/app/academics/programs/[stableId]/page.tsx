import type { ComponentProps } from "react";
import type { Metadata } from "next";
import { PublicProgramDetailPage } from "@/public-programs";
import {
  courseCatalogProgramMetadata,
  publicCourseCatalogProgramPayload,
} from "@/public-metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ stableId: string }>;
}): Promise<Metadata> {
  const { stableId } = await params;
  return courseCatalogProgramMetadata(stableId);
}

export default async function AcademicProgramDetailPage({
  params,
}: {
  params: Promise<{ stableId: string }>;
}) {
  const { stableId } = await params;
  const payload = await publicCourseCatalogProgramPayload(stableId);
  const initialProgram =
    payload?.status === 200
      && payload.body
      && typeof payload.body === "object"
      && "stable_id" in payload.body
      && payload.body.stable_id === stableId
      ? payload.body as ComponentProps<typeof PublicProgramDetailPage>["initialProgram"]
      : null;

  return <PublicProgramDetailPage stableId={stableId} initialProgram={initialProgram} />;
}
