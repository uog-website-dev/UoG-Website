import { PublicPayService } from "@/public-pay";

export default async function PayServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicPayService slug={slug} />;
}
