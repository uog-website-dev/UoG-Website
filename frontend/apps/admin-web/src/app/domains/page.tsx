/**
 * Domains — the central hostname directory.
 *
 * Read-only: hostnames are managed on each Site's detail screen. The data
 * work happens in `DomainsList` through server actions.
 */
import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { DomainsList } from "@/domains/domains-list";

export const metadata = { title: "Domains" };

export default function DomainsPage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Domains" }]}
        title="Domains"
        description="Search web addresses and open the Site that uses each one."
      />
      <DomainsList />
    </Box>
  );
}
