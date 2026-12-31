import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { getEffectivePermissions } from "@/access-control";
import { PageHeader } from "@/page-header";
import { PlatformSettingsWorkspace } from "@/settings/platform-settings";
import { canActivateCentralModules } from "@/sites/site-admin";

export const metadata = { title: "Settings" };

const breadcrumb = [{ label: "Home", href: "/" }, { label: "Settings" }];

export default async function SettingsPage() {
  const permissions = await getEffectivePermissions();
  if (!canActivateCentralModules(permissions)) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <PageHeader breadcrumb={breadcrumb} title="Settings" />
        <Typography role="status">Platform settings are not available for this account.</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={breadcrumb}
        title="Settings"
        description="Email delivery, Microsoft 365, sign-in security, and UoGPay for the whole platform."
      />
      <PlatformSettingsWorkspace />
    </Box>
  );
}
