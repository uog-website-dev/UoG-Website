import type { Metadata } from "next";
import { PublicWhoWhoTrack } from "@/public-whoswho-track";

export const metadata: Metadata = {
  title: "Track a Who's Who application",
  description: "Track a Who's Who application with its application number.",
};

export default function WhoWhoTrackPage() {
  return <PublicWhoWhoTrack />;
}
