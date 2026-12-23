import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { getEffectivePermissions } from "@/access-control";
import { AssistantProviderForm } from "@/assistant/provider-settings";
import { PageHeader } from "@/page-header";
import { canActivateCentralModules } from "@/sites/site-admin";

export const metadata = { title: "Assistant" };

const breadcrumb = [{ label: "Home", href: "/" }, { label: "Assistant" }];

export default async function AssistantSettingsPage() {
  const permissions = await getEffectivePermissions();
  if (!canActivateCentralModules(permissions)) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <PageHeader breadcrumb={breadcrumb} title="Assistant" />
        <Typography role="status">Assistant provider settings are not available for this account.</Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={breadcrumb}
        title="Assistant"
        description="Save Groq, ChatGPT, DeepSeek, Gemini, or another provider, choose the model, and pick which agent answers. Answers use Site content the signed-in user is allowed to see."
      />
      <AssistantProviderForm />
    </Box>
  );
}
