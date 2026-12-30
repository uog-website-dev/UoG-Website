/**
 * Create a site with the shared `SiteForm` in create mode. The new site
 * starts as Draft; activation is a separate, confirmed action.
 */
import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { SiteForm } from "@/sites/site-form";

export const metadata = { title: "New site" };

export default function NewSitePage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Sites", href: "/sites" },
          { label: "New site" },
        ]}
        title="New site"
        description="Choose the owning organization, language and settings. The site is created as a draft."
      />
      <SiteForm site={null} />
    </Box>
  );
}
