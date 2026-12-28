import { PublicGebeyaProduct } from "@/public-gebeya";

export default async function GebeyaProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicGebeyaProduct slug={slug} />;
}
