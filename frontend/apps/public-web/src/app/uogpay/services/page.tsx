import type { Metadata } from "next";
import { PublicPayServices } from "@/public-pay";

export const metadata: Metadata = { title: "Payment services" };

type Search = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.slice(0, 120) ?? "";
}

export default async function PayServicesPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(10000, Number.parseInt(one(params.page), 10) || 1));
  return <PublicPayServices initial={{ q: one(params.q), category: one(params.category), sort: one(params.sort) || "category", page }} />;
}
