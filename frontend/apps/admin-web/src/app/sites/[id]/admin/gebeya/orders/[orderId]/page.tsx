"use client";
import { use } from "react";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteGebeyaOrders } from "@/sites/site-gebeya";

export default function GebeyaOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params);
  const { enabledModuleCodes } = useSiteAdmin();
  return <SiteSection sectionKey="gebeya">{enabledModuleCodes.includes("GEBEYA") ? <SiteGebeyaOrders orderId={orderId} /> : null}</SiteSection>;
}
