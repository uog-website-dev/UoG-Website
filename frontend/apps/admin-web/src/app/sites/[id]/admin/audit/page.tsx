"use client";

import { AuditWorkspace } from "@/audit/audit-workspace";
import { PageHeader } from "@/page-header";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";

export default function SiteAuditPage() {
  return (
    <SiteSection sectionKey="audit">
      <SiteAudit />
    </SiteSection>
  );
}

function SiteAudit() {
  const { site, permissions } = useSiteAdmin();
  return (
    <>
      <PageHeader title="Audit" description={`Activity history for ${site.name}.`} />
      <AuditWorkspace siteId={site.id} canExport={permissions.includes("audit.logs.export")} />
    </>
  );
}
