"use client";
import { use } from "react";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SitePayTransactionDetail } from "@/sites/site-pay";

export default function PayTransactionPage({ params }: { params: Promise<{ transactionId: string }> }) {
  const { transactionId } = use(params);
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="pay">
      {enabledModuleCodes.includes("PAYMENTS") ? <SitePayTransactionDetail transactionId={transactionId} /> : null}
    </SiteSection>
  );
}
