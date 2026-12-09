import { Suspense } from "react";
import type { Metadata } from "next";
import Typography from "@mui/material/Typography";
import { PublicProgramsDirectoryPage } from "@/public-programs";
import { courseCatalogDirectoryMetadata } from "@/public-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return courseCatalogDirectoryMetadata();
}

export default function AcademicProgramsPage() {
  return (
    <Suspense fallback={<Typography role="status">Loading academic Programs…</Typography>}>
      <PublicProgramsDirectoryPage />
    </Suspense>
  );
}
