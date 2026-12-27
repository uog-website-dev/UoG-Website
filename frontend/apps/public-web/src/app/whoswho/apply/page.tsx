import type { Metadata } from "next";
import { PublicWhoWhoApply } from "@/public-whoswho-apply";

export const metadata: Metadata = {
  title: "Submit a Who's Who biography",
  description: "Apply for the Who's Who directory. Profiles are reviewed and approved before publication.",
};

export default function WhoWhoApplyPage() {
  return <PublicWhoWhoApply />;
}
