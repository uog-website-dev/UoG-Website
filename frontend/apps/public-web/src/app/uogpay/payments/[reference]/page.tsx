import type { Metadata } from "next";
import { PublicPayPayment } from "@/public-pay-payment";

export const metadata: Metadata = { title: "Payment", robots: { index: false } };

export default async function PayPaymentPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <PublicPayPayment reference={reference} />;
}
