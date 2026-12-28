import { PublicGebeyaProducts } from "@/public-gebeya";

export default async function GebeyaProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.slice(0, 120) ?? "";
  return <PublicGebeyaProducts category={one(params.category)} q={one(params.q)} />;
}
