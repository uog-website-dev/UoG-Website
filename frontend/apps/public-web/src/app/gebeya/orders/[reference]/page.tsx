import { PublicGebeyaOrder } from "@/public-gebeya";

export default async function GebeyaOrderPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <PublicGebeyaOrder reference={reference} />;
}
