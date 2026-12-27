import { PublicWhoWhoProfile } from "@/public-whoswho";

export default async function WhoWhoProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicWhoWhoProfile slug={slug} />;
}
