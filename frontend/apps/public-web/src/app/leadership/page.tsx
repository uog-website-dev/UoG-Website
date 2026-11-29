import { Suspense } from "react";
import { PublicLeadershipPage } from "@/public-leadership";

export default function LeadershipRoute() {
  return (
    <Suspense fallback={<p role="status">Loading leadership…</p>}>
      <PublicLeadershipPage />
    </Suspense>
  );
}
