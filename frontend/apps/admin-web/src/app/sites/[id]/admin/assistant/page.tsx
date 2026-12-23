"use client";

import { SiteAssistantPanel } from "@/sites/site-assistant";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";

export default function SiteAssistantAdminPage() {
  const { site, permissions } = useSiteAdmin();
  return (
    <SiteSection sectionKey="assistant">
      <SiteAssistantPanel siteId={site.id} canManage={permissions.includes("sites.update")} />
    </SiteSection>
  );
}
