"use client";
/**
 * Client dashboard rendered when no single-Site workspace redirect applies.
 */
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import BusinessIcon from "@mui/icons-material/Business";
import ExtensionIcon from "@mui/icons-material/Extension";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import WebIcon from "@mui/icons-material/Web";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";

import {useWorkspace, refreshWorkspace} from "@/workspace";
import Button from "@mui/material/Button";
import { PageHeader } from "@/page-header";
import { hasPlatformWorkspace } from "@/navigation";

const sections = [
  {
    title: "Organizations",
    href: "/organizations",
    description: "Colleges, institutes, and departments.",
    icon: BusinessIcon,
    requiresAny: ["platform.organizations.view"],
  },
  {
    title: "Sites",
    href: "/sites",
    description: "Public websites, domains, and publishing state.",
    icon: WebIcon,
    requiresAny: ["sites.view"],
  },
  {
    title: "Modules",
    href: "/modules",
    description: "Enable and configure site capabilities.",
    icon: ExtensionIcon,
    requiresAny: ["platform.sites.manage_registry"],
  },
  {
    title: "Settings",
    href: "/settings",
    description: "Email, Microsoft 365, sign-in security, and UoGPay.",
    icon: SettingsOutlinedIcon,
    requiresAny: ["platform.sites.manage_registry"],
  },
];

export default function AdminDashboard() {
  const state = useWorkspace(null);
  if (state.status === "loading") return <p role="status">Loading workspace...</p>;
  if (state.status === "error") return <Alert severity="warning" action={<Button onClick={refreshWorkspace}>Retry</Button>}>
    {state.signedOut ? "Your session has expired. Sign in again." : "Workspace could not be loaded."}
  </Alert>;
  const platformPermissions = state.data.platformPermissions;
  if (!hasPlatformWorkspace(platformPermissions)) return (
    <PageHeader title="Your Site workspaces" description="Use Workspace in the navigation to search and choose a Site." />
  );
  const visibleSections = sections.filter((section) =>
    section.requiresAny.some((code) => platformPermissions.includes(code)),
  );
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <PageHeader
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Dashboard" }]}
        title="Dashboard"
        description="Manage the university structure, its websites and their features."
      />

      <Box
        component="section"
        aria-labelledby="admin-sections-heading"
        sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}
      >
        <Typography id="admin-sections-heading" variant="h6" component="h2">
          Management sections
        </Typography>
        <Box
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(4, 1fr)" },
          }}
        >
          {visibleSections.map((section) => {
            const Icon = section.icon;
            return (
              <Card key={section.title} variant="outlined" sx={{ height: "100%" }}>
                <CardActionArea
                  component={NextLink}
                  href={section.href}
                  sx={{ height: "100%", p: 2.5, alignItems: "flex-start" }}
                  aria-label={`Open the ${section.title} section`}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 40,
                        height: 40,
                        borderRadius: 2,
                        bgcolor: "primary.main",
                        color: "primary.contrastText",
                      }}
                    >
                      <Icon fontSize="small" />
                    </Box>
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>
                      {section.title}
                    </Typography>
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {section.description}
                  </Typography>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      mt: 2,
                      color: "primary.main",
                      fontWeight: 600,
                      fontSize: 13.5,
                    }}
                  >
                    Open {section.title.toLowerCase()}
                    <ArrowForwardIcon sx={{ fontSize: 16 }} />
                  </Box>
                </CardActionArea>
              </Card>
            );
          })}
        </Box>
      </Box>

    </Box>
  );
}
