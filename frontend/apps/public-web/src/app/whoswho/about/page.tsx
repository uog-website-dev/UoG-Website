import type { Metadata } from "next";
import { PublicWhoWhoAbout } from "@/public-whoswho";

export const metadata: Metadata = {
  title: "About Who's Who",
  description: "About the Who's Who directory.",
};

export default function WhoWhoAboutPage() {
  return <PublicWhoWhoAbout />;
}
