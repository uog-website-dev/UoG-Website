import type { Metadata } from "next";
import { PublicPayVerifyForm } from "@/public-pay-payment";

export const metadata: Metadata = { title: "Verify a receipt" };

export default function PayVerifyPage() {
  return <PublicPayVerifyForm />;
}
