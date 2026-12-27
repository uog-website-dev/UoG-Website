import type { Metadata } from "next";
import { PublicPayVerify } from "@/public-pay-payment";

export const metadata: Metadata = { title: "Receipt verification", robots: { index: false } };

export default async function PayVerifyTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicPayVerify token={token} />;
}
