import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { getEffectivePermissions } from "@/access-control";
import { AuditWorkspace } from "@/audit/audit-workspace";
import { PageHeader } from "@/page-header";

export const metadata = { title: "Audit" };

const breadcrumb = [{ label: "Home", href: "/" }, { label: "Audit" }];

export default async function AuditPage() {
  const permissions = await getEffectivePermissions();
  if (!permissions.includes("audit.logs.view")) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <PageHeader breadcrumb={breadcrumb} title="Audit" />
        <Typography role="status">The activity history is not available for this account.</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={breadcrumb}
        title="Audit"
        description="Who changed what, who was allowed or refused access, and whether the history is still intact."
      />
      <AuditWorkspace canExport={permissions.includes("audit.logs.export")} />
    </Box>
  );
}
