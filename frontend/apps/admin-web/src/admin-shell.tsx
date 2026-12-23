"use client";

/**
 * Admin console application shell.
 *
 * Layout: full-height sidebar beside a content column. The header only spans
 * the content column. Brand + workspace name live in the expanded sidebar;
 * when the sidebar is collapsed, site identity moves into this header.
 *
 * Scroll architecture: the shell is viewport-locked. The sidebar and content
 * header stay put; only the main column scrolls, with the footer at its end.
 */
import { APP_BASE_PATH } from "@/base-path";
import { useState, type ReactNode } from "react";
import MenuIcon from "@mui/icons-material/Menu";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { UogFooter } from "@uog/ui/shell";

import { useSessionWatch } from "@/session-watch";
import { DesktopSidebar, MobileNavDrawer, useWorkspaceLabel } from "@/sidebar";
import { SidebarCollapseProvider, useSidebarCollapse } from "@/sidebar-collapse";
import { usePathname } from "next/navigation";
import { normalizeAdminPathname } from "@/navigation";
import { WorkspaceProvider } from "@/workspace";
import {AdminQueryProvider} from "@/data/admin-query-provider";
import { AdminAssistant } from "@/admin-assistant";
import { AdminBackToTop } from "@/admin-back-to-top";

/** Visually hidden until focused — first tab stop on every page. */
const skipLinkSx = {
  position: "absolute",
  left: 16,
  top: -60,
  zIndex: 1400,
  px: 2,
  py: 1,
  borderRadius: 2,
  bgcolor: "background.paper",
  color: "primary.main",
  fontWeight: 700,
  textDecoration: "none",
  boxShadow: 3,
  transition: "top 0.15s ease",
  "&:focus-visible": {
    top: 12,
  },
} as const;

export function AdminShell({
  actions,
  children,
  identity,
}: {actions?: ReactNode; children: ReactNode; identity: string}) {
  return (
    <AdminQueryProvider identity={identity}>
      <WorkspaceProvider>
        <SidebarCollapseProvider>
          <ShellContent actions={actions}>{children}</ShellContent>
        </SidebarCollapseProvider>
      </WorkspaceProvider>
    </AdminQueryProvider>
  );
}

/** Content-column toolbar — shows site identity only while the sidebar is collapsed. */
function AdminHeader({
  actions,
  navOpen,
  onOpenNav,
}: {
  actions?: ReactNode;
  navOpen: boolean;
  onOpenNav: () => void;
}) {
  const { collapsed } = useSidebarCollapse();
  const workspaceName = useWorkspaceLabel();

  return (
    <AppBar
      position="static"
      elevation={0}
      color="inherit"
      sx={{
        flexShrink: 0,
        bgcolor: "background.paper",
        color: "text.primary",
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Toolbar
        disableGutters
        sx={{
          minHeight: { xs: 56, md: 60 },
          px: { xs: 1.5, md: 2.5 },
          gap: 1.5,
          justifyContent: "space-between",
        }}
      >
        <IconButton
          edge="start"
          aria-label="Open navigation menu"
          aria-expanded={navOpen}
          onClick={onOpenNav}
          sx={{
            display: { xs: "inline-flex", md: "none" },
            color: "text.primary",
          }}
        >
          <MenuIcon />
        </IconButton>

        {collapsed ? (
          <Box
            sx={{
              display: { xs: "none", md: "flex" },
              alignItems: "center",
              gap: 1.25,
              minWidth: 0,
              flex: 1,
            }}
          >
            <Box
              component="img"
              src={`${APP_BASE_PATH}/brand/uog-primary.png`}
              alt=""
              aria-hidden
              sx={{ width: 32, height: 24, objectFit: "contain", flexShrink: 0 }}
            />
            <Box sx={{ minWidth: 0 }}>
              <Typography
                component="span"
                variant="subtitle2"
                sx={{
                  display: "block",
                  fontWeight: 700,
                  color: "primary.dark",
                  lineHeight: 1.2,
                  letterSpacing: "-0.01em",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                UoG Digital Platform
              </Typography>
              <Typography
                component="span"
                variant="caption"
                color="text.secondary"
                sx={{
                  display: "block",
                  lineHeight: 1.2,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {workspaceName}
              </Typography>
            </Box>
          </Box>
        ) : (
          <Box sx={{ flex: 1, minWidth: 0, display: { xs: "none", md: "block" } }} />
        )}

        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            flexShrink: 0,
            ml: "auto",
            color: "text.secondary",
            fontSize: 13.5,
            "& a, & button": {
              color: "primary.main",
              fontWeight: 600,
            },
          }}
        >
          {actions}
        </Box>
      </Toolbar>
    </AppBar>
  );
}

function ShellContent({
  actions,
  children,
}: {
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);
  useSessionWatch();
  const currentPath=normalizeAdminPathname(usePathname());
  if(/^\/sites\/[1-9][0-9]*\/admin\/pages\/[^/]+\/(builder|preview)\/?$/.test(currentPath) || /^\/sites\/[1-9][0-9]*\/admin\/menus\/preview\/?$/.test(currentPath)){
    return <Box component="main" id="main-content" sx={{minHeight:"100dvh",bgcolor:"background.paper"}}>{children}</Box>;
  }

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "row",
        height: "100vh",
        overflow: "hidden",
      }}
    >
      <Box
        component="a"
        href="#main-content"
        sx={skipLinkSx}
      >
        Skip to main content
      </Box>

      <MobileNavDrawer open={navOpen} onClose={() => setNavOpen(false)} />
      <DesktopSidebar />

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <AdminHeader
          actions={actions}
          navOpen={navOpen}
          onOpenNav={() => setNavOpen(true)}
        />
        {/* The only scrolling region: page content and the footer travel
            together; the navigation frame stays put. */}
        <Box
          component="main"
          id="main-content"
          tabIndex={-1}
          sx={{
            flexGrow: 1,
            minWidth: 0,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            outline: "none",
            bgcolor: "grey.50",
          }}
        >
          <Container
            maxWidth="lg"
            sx={{ flex: "1 1 auto", py: { xs: 3, md: 4 } }}
          >
            {children}
          </Container>
          <UogFooter apiBaseUrl={undefined} />
        </Box>
      </Box>
      <AdminAssistant />
      <AdminBackToTop />
    </Box>
  );
}
