import type { Metadata } from "next";
import { PublicWhoWhoDirectory } from "@/public-whoswho";

export const metadata: Metadata = {
  title: "Who's Who directory",
  description: "Search published Who's Who biographies.",
};

export default function WhoWhoDirectoryPage() {
  return <PublicWhoWhoDirectory />;
}
