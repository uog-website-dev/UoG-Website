import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "University shop", template: "%s | University shop" },
  description: "University products for students, staff and the community.",
};

export default function GebeyaLayout({ children }: { children: ReactNode }) {
  return children;
}
