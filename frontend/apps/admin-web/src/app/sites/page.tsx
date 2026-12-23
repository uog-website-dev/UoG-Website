/**
 * Sites — the managed-website administration screen.
 *
 * The heading renders on the server; `SitesList` does the data work through
 * server actions, so the access token never reaches the browser.
 */
import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { SitesList } from "@/sites/sites-list";

export const metadata = { title: "Sites" };

export default function SitesPage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Sites" }]}
        title="Sites"
        description="Public websites and microsites run by university units."
      />
      <SitesList />
    </Box>
  );
}
