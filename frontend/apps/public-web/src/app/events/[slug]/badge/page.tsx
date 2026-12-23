import type { Metadata } from "next";
import { PublicEventBadgePage } from "@/public-event-badge-page";

export const metadata: Metadata = {
  title: "Find your event badge",
  robots: { index: false, follow: false },
};

export default async function EventBadgePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicEventBadgePage slug={slug} />;
}
