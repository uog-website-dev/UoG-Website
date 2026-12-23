/**
 * Modules — registry, central Site activation and operation history.
 *
 * Reads and writes go through server actions in `ModulesWorkspace`, so the
 * access token never reaches the browser.
 */
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { getEffectivePermissions } from "@/access-control";
import { PageHeader } from "@/page-header";
import { ModulesWorkspace } from "@/modules/modules-workspace";
import { canActivateCentralModules } from "@/sites/site-admin";

export const metadata = { title: "Modules" };

const breadcrumb = [{ label: "Home", href: "/" }, { label: "Modules" }];

export default async function ModulesPage() {
  const permissions = await getEffectivePermissions();
  if (!canActivateCentralModules(permissions)) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <PageHeader breadcrumb={breadcrumb} title="Modules" />
        <Typography role="status">
          Central module activation is not available for this account.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={breadcrumb}
        title="Modules"
        description="Turn features on or off for Sites and organizations."
      />
      <ModulesWorkspace />
    </Box>
  );
}
