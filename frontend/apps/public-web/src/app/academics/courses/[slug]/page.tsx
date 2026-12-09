import {PublicCourseDetailPage} from "@/public-programs";

export default async function AcademicCourseDetailPage({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params;
  return <PublicCourseDetailPage slug={slug} />;
}
