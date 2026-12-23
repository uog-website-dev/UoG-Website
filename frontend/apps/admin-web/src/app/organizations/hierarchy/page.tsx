import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { getOrganizationTree } from "@/app/organizations/actions";
import { OrganizationHierarchy } from "@/organizations/organization-hierarchy";

export const metadata = { title: "Organization hierarchy" };

export default async function OrganizationHierarchyPage() {
  const result = await getOrganizationTree();

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Organizations", href: "/organizations" },
          { label: "Hierarchy" },
        ]}
        title="Organization hierarchy"
        description="Explore units at every level and move an organization under a new parent."
      />
      <OrganizationHierarchy
        initialTree={result.ok ? result.data : null}
        initialError={result.ok ? null : result.error}
      />
    </Box>
  );
}
