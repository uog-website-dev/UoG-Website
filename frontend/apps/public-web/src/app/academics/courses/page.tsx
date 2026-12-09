import {Suspense} from "react";
import Typography from "@mui/material/Typography";
import {PublicCoursesDirectoryPage} from "@/public-courses";
import {courseCatalogCoursesMetadata} from "@/public-metadata";

export async function generateMetadata() {
  return courseCatalogCoursesMetadata();
}

export default function AcademicCoursesPage() {
  return <Suspense fallback={<Typography role="status">Loading Courses…</Typography>}><PublicCoursesDirectoryPage /></Suspense>;
}
