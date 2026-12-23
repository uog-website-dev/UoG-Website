/**
 * Organizations — the institutional tree management screen.
 *
 * The heading renders on the server; `OrganizationsList` does the data work
 * through server actions, so the access token never reaches the browser.
 */
import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { OrganizationsList } from "@/organizations/organizations-list";

export const metadata = { title: "Organizations" };

export default function OrganizationsPage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Organizations" }]}
        title="Organizations"
        description="Colleges, institutes, departments and other units of the University of Gondar."
      />
      <OrganizationsList />
    </Box>
  );
}
