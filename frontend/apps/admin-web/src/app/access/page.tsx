import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { AccessControlManager } from "@/app/access/access-control-manager";

export const metadata = { title: "Access control" };

export default function AccessControlPage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Access control" }]}
        title="Access control"
        description="Roles, permissions and who holds them."
      />
      <AccessControlManager />
    </Box>
  );
}
