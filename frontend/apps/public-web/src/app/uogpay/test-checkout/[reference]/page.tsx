import type { Metadata } from "next";
import { PublicPayTestCheckout } from "@/public-pay-payment";

export const metadata: Metadata = { title: "Test checkout", robots: { index: false, follow: false } };

export default async function PayTestCheckoutPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <PublicPayTestCheckout reference={reference} />;
}
