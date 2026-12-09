import {PublicCourseDetailPage} from "@/public-programs";
import {courseCatalogCourseMetadata} from "@/public-metadata";

export async function generateMetadata({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params;
  return courseCatalogCourseMetadata(slug);
}

export default async function AcademicCourseDetailPage({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params;
  return <PublicCourseDetailPage slug={slug} />;
}
