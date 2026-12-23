/**
 * Create an organization unit with the shared `OrganizationForm` in create
 * mode (no existing row, so the code is editable and no ETag is involved).
 */
import Box from "@mui/material/Box";

import { PageHeader } from "@/page-header";
import { OrganizationForm } from "@/organizations/organization-form";

export const metadata = { title: "New organization" };

export default function NewOrganizationPage() {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Organizations", href: "/organizations" },
          { label: "New organization" },
        ]}
        title="New organization"
        description="Add a unit to the university structure. The code can't be changed after the unit is created."
      />
      <OrganizationForm organization={null} etag={null} />
    </Box>
  );
}
