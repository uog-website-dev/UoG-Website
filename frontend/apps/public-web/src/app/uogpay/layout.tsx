import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "UoGPay", template: "%s | UoGPay" },
  description: "Pay university fees online and get a verifiable receipt.",
  // Payment pages never send their address to other sites.
  referrer: "no-referrer",
};

export default function PayLayout({ children }: { children: ReactNode }) {
  return children;
}
