import type { Metadata } from "next";
import { PublicPayPayments } from "@/public-pay-payment";

export const metadata: Metadata = { title: "My payments", robots: { index: false } };

export default function PayPaymentsPage() {
  return <PublicPayPayments />;
}
