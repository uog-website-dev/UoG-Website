import type { Metadata } from "next";
import { PublicWhoWhoHome } from "@/public-whoswho";

export const metadata: Metadata = {
  title: "Who's Who",
  description: "Distinguished contributors recognised by this Site.",
};

export default function WhoWhoPage() {
  return <PublicWhoWhoHome />;
}
