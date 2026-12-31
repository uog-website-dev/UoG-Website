"use client";

/**
 * Admin console navigation.
 *
 * `SidebarNav` is the single source of truth for the navigation list and is
 * rendered twice: as a persistent desktop rail and inside the mobile drawer.
 * It adapts to the current workspace: Platform Administration shows the
 * platform sections this account holds platform-scoped permissions for, and
 * a Site workspace shows that Site's sections for its enabled modules and
 * Site-scoped permissions. Links use `next/link` so the Next.js `basePath`
 * (`/admin`) is applied — plain `<a>` tags would escape the console.
 */
import VerticalAlignBottomOutlinedIcon from "@mui/icons-material/VerticalAlignBottomOutlined";
import VerticalAlignTopOutlinedIcon from "@mui/icons-material/VerticalAlignTopOutlined";
import PaletteOutlinedIcon from "@mui/icons-material/PaletteOutlined";
import CloseIcon from "@mui/icons-material/Close";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import ArticleIcon from "@mui/icons-material/Article";
import GroupIcon from "@mui/icons-material/Group";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import PaymentsOutlinedIcon from "@mui/icons-material/PaymentsOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import DashboardIcon from "@mui/icons-material/Dashboard";
import DescriptionIcon from "@mui/icons-material/Description";
import ViewQuiltIcon from "@mui/icons-material/ViewQuilt";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import WorkOutlineIcon from "@mui/icons-material/WorkOutline";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import type { SvgIconComponent } from "@mui/icons-material";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { usePathname } from "next/navigation";
import Link, { useLinkStatus } from "next/link";
import { keyframes } from "@mui/material/styles";

import {
  hasPlatformWorkspace,
  isNavItemActive,
  normalizeAdminPathname,
  siteWorkspaceId,
  visiblePlatformNavItems,
} from "@/navigation";
import { siteAdminHref, groupedVisibleSiteSections, isSiteSectionActive } from "@/sites/site-admin";
import type { SiteSection } from "@/sites/site-admin";
import {
  useWorkspace,
} from "@/workspace";
import type { WorkspaceState } from "@/workspace";
import {WorkspaceSwitcher} from "@/workspace-switcher";
import {useSectionPrefetch} from "@/data/section-prefetch";
import {APP_BASE_PATH} from "@/base-path";
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_EXPANDED_WIDTH,
  useSidebarCollapse,
} from "@/sidebar-collapse";

const SITE_SECTION_ICONS: Record<SiteSection["key"], SvgIconComponent> = {
  dashboard: DashboardIcon,
  pages: DescriptionIcon,
  sidebars: AccountTreeIcon,
  builder: ViewQuiltIcon,
  homepage: HomeOutlinedIcon,
  appearance: PaletteOutlinedIcon,
  header: VerticalAlignTopOutlinedIcon,
  footer: VerticalAlignBottomOutlinedIcon,
  posts: ArticleIcon,
  documents: DescriptionIcon,
  events: EventOutlinedIcon,
  "staff-directory": GroupIcon,
  whoswho: EmojiEventsOutlinedIcon,
  pay: PaymentsOutlinedIcon,
  gebeya: StorefrontOutlinedIcon,
  "course-catalog": MenuBookIcon,
  "job-notices": WorkOutlineIcon,
  assistant: ChatOutlinedIcon,
  menus: AccountTreeIcon,
  media: ArticleIcon,
  users: GroupIcon,
  audit: HistoryOutlinedIcon,
};

const SITE_SECTION_DESCRIPTIONS: Record<SiteSection["key"], string> = {
  dashboard: "Site overview",
  pages: "Create and publish pages",
  sidebars: "Side menus for pages",
  builder: "Design page layouts",
  homepage: "Choose the home page",
  appearance: "Logo, title and colours",
  header: "Top of every page",
  footer: "Bottom of every page",
  posts: "News and announcements",
  documents: "Official documents",
  events: "Events and registration",
  "staff-directory": "Staff profiles",
  whoswho: "Distinguished contributors",
  pay: "Online payments and receipts",
  gebeya: "University shop and orders",
  "course-catalog": "Programs and courses",
  "job-notices": "Vacancies and job board",
  assistant: "Ask and manage knowledge",
  menus: "Header and footer navigation",
  media: "Images and files",
  users: "People and roles",
  audit: "Audit log",
};

function SidebarBrand({ workspaceName }: { workspaceName?: string | null }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
      <Box
        component="img"
        src={`${APP_BASE_PATH}/uog-main-logo.webp`}
        alt="University of Gondar logo"
        sx={{ width: 40, height: 34, flexShrink: 0, objectFit: "contain" }}
      />
      <Box sx={{ minWidth: 0 }}>
        <Typography
          variant="subtitle2"
          sx={{ fontWeight: 700, color: "primary.dark", lineHeight: 1.25, letterSpacing: "-0.01em" }}
        >
          UoG Digital Platform
        </Typography>
        {workspaceName ? (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              display: "block",
              lineHeight: 1.25,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {workspaceName}
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}

const pendingReveal = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

/**
 * Click feedback for a sidebar link while its navigation is in flight.
 *
 * `useLinkStatus` reports the router's real pending state for the enclosing
 * link, so the clicked item answers at once while the previous section stays
 * usable. A route `loading.tsx` boundary was measured as the alternative and
 * rejected: React holds content back for up to ~300 ms after a Suspense
 * fallback shows, which made the usual 150-250 ms section switch slower in a
 * production build (docs/qa/admin-navigation-perf-2026-12-21). The bar stays
 * invisible for the first 120 ms so instant switches do not flicker.
 */
function NavPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <Box
      component="span"
      aria-hidden
      data-nav-pending=""
      sx={{
        position: "absolute",
        left: 8,
        right: 8,
        bottom: 3,
        height: 2,
        borderRadius: 1,
        bgcolor: "primary.main",
        opacity: 0,
        animation: `${pendingReveal} 140ms ease-out 120ms both`,
      }}
    />
  );
}

function NavItem({
  href,
  label,
  description,
  icon: Icon,
  active,
  collapsed,
  onNavigate,
  onIntent,
  onEndIntent,
}: {
  href: string;
  label: string;
  description: string;
  icon: SvgIconComponent;
  active: boolean;
  collapsed?: boolean;
  onNavigate?: () => void;
  onIntent?: () => void;
  onEndIntent?: () => void;
}) {
  const button = (
    <ListItemButton
      component={Link}
      href={href}
      selected={active}
      onClick={onNavigate}
      prefetch={onIntent ? false : undefined}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      onPointerLeave={onEndIntent}
      onBlur={onEndIntent}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      sx={{
        position: "relative",
        minHeight: collapsed ? 44 : 48,
        borderRadius: 1.5,
        px: collapsed ? 1 : 1.25,
        py: collapsed ? 1 : 0.75,
        justifyContent: collapsed ? "center" : "flex-start",
        color: active ? "primary.dark" : "text.primary",
        transition: "background-color 120ms ease, color 120ms ease",
        "&:hover": {
          backgroundColor: active ? "rgba(23, 59, 27, 0.1)" : "action.hover",
        },
        "&.Mui-selected": {
          backgroundColor: "rgba(23, 59, 27, 0.08)",
          "&::before": {
            content: '""',
            position: "absolute",
            left: 0,
            top: 10,
            bottom: 10,
            width: 3,
            borderRadius: "0 2px 2px 0",
            bgcolor: "primary.main",
          },
        },
        "&.Mui-selected:hover": {
          backgroundColor: "rgba(23, 59, 27, 0.12)",
        },
      }}
    >
      <ListItemIcon
        sx={{
          minWidth: collapsed ? 0 : 36,
          mr: collapsed ? 0 : 0.5,
          justifyContent: "center",
          color: active ? "primary.main" : "text.secondary",
        }}
      >
        <Icon sx={{ fontSize: 20 }} />
      </ListItemIcon>
      <NavPending />
      {!collapsed ? (
        <ListItemText
          primary={label}
          secondary={description}
          primaryTypographyProps={{
            fontWeight: active ? 700 : 600,
            fontSize: 13.5,
            color: active ? "primary.dark" : "text.primary",
            noWrap: true,
          }}
          secondaryTypographyProps={{
            fontSize: 11.5,
            color: "text.secondary",
            noWrap: true,
          }}
        />
      ) : null}
    </ListItemButton>
  );

  if (!collapsed) return button;
  return (
    <Tooltip title={label} placement="right" enterDelay={300}>
      <Box component="span" sx={{ display: "block" }}>
        {button}
      </Box>
    </Tooltip>
  );
}

function SidebarNav({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const currentPath = normalizeAdminPathname(pathname);
  const siteId = siteWorkspaceId(currentPath);
  const state = useWorkspace(siteId);
  const siteOnlyWorkspace = siteId !== null
    && (state.status !== "ready" || !hasPlatformWorkspace(state.data.platformPermissions));

  return (
    <Box
      data-perf-navigation-ready={state.status === "ready" ? "true" : "false"}
      sx={{ display: "flex", flexDirection: "column", gap: collapsed ? 1 : 1.5 }}
    >
      {!siteOnlyWorkspace ? (
        <Box sx={{ px: collapsed ? 1 : 1.5, display: "flex", justifyContent: collapsed ? "center" : "stretch" }}>
          <WorkspaceSwitcher state={state} onNavigate={onNavigate} compact={collapsed} />
        </Box>
      ) : null}
      {siteId == null ? (
        <PlatformNav state={state} currentPath={currentPath} onNavigate={onNavigate} collapsed={collapsed} />
      ) : (
        <SiteNav state={state} siteId={siteId} currentPath={currentPath} onNavigate={onNavigate} collapsed={collapsed} />
      )}
    </Box>
  );
}

function NavStatus({ state }: { state: WorkspaceState }) {
  if (state.status === "loading") {
    return (
      <Typography role="status" variant="body2" color="text.secondary" sx={{ px: 1.25 }}>
        Loading navigation…
      </Typography>
    );
  }
  return (
    <Alert severity="warning" variant="outlined" sx={{ mx: 0.5 }}>
      {state.status === "error" && state.signedOut
        ? "Your session has expired. Sign out and sign in again."
        : "Navigation could not be loaded. Reload the page to try again."}
    </Alert>
  );
}

function PlatformNav({
  state,
  currentPath,
  onNavigate,
  collapsed,
}: {
  state: WorkspaceState;
  currentPath: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const items = state.status === "ready" ? visiblePlatformNavItems(state.data.platformPermissions) : [];
  return (
    <Box
      component="nav"
      aria-label="Admin sections"
      sx={{ display: "flex", flexDirection: "column", gap: 0.35, px: collapsed ? 1 : 1.25 }}
    >
      {!collapsed ? (
        <Typography
          variant="overline"
          sx={{ px: 1.25, pb: 0.75, color: "text.secondary", fontWeight: 700, letterSpacing: 1.05 }}
        >
          Platform
        </Typography>
      ) : null}
      {state.status !== "ready" ? <NavStatus state={state} /> : null}
      {state.status === "ready" && items.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{px: 1.25}}>
          Platform administration is not assigned to this account. Choose a Site workspace above.
        </Typography>
      ) : null}
      {items.map((item) => (
        <NavItem
          key={item.key}
          href={item.href}
          label={item.label}
          description={item.description}
          icon={item.icon}
          active={isNavItemActive(item, currentPath)}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      ))}
    </Box>
  );
}

function SiteNav({
  state,
  siteId,
  currentPath,
  onNavigate,
  collapsed,
}: {
  state: WorkspaceState;
  siteId: number;
  currentPath: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const prefetch = useSectionPrefetch(siteId);
  const data = state.status === "ready" ? state.data : null;
  const site = data?.site?.id === siteId ? data.site : null;
  const access = data?.site;
  const groups = access ? groupedVisibleSiteSections(access) : [];

  return (
    <Box
      component="nav"
      aria-label="Site sections"
      sx={{ display: "flex", flexDirection: "column", gap: collapsed ? 0.5 : 1.1, px: collapsed ? 1 : 1.25 }}
    >
      {state.status !== "ready" ? <NavStatus state={state} /> : null}
      {data && (!site || !access) ? (
        <Typography variant="body2" color="text.secondary" sx={{ px: 1.25 }}>
          This Site is not available to your account.
        </Typography>
      ) : null}
      {site && access ? groups.map((group, index) => {
        const headingId = `site-nav-${group.key}`;
        return (
          <Box
            key={group.key}
            role="group"
            aria-labelledby={collapsed ? undefined : headingId}
            aria-label={collapsed ? group.label : undefined}
            sx={{ display: "flex", flexDirection: "column", gap: 0.35 }}
          >
            {collapsed && index > 0 ? <Box aria-hidden sx={{ borderTop: 1, borderColor: "divider", mx: 0.75, mb: 0.35 }} /> : null}
            {!collapsed ? (
              <Typography
                id={headingId}
                variant="overline"
                sx={{ px: 1.25, pb: 0.25, color: "text.secondary", fontWeight: 700, letterSpacing: 1.05, lineHeight: 1.6 }}
              >
                {group.label}
              </Typography>
            ) : null}
            {group.sections.map((section) => {
              const href = siteAdminHref(siteId, section.segment);
              const active = isSiteSectionActive(section, siteId, currentPath);
              return (
                <NavItem
                  key={section.key}
                  href={href}
                  label={section.label}
                  description={SITE_SECTION_DESCRIPTIONS[section.key]}
                  icon={SITE_SECTION_ICONS[section.key]}
                  active={active}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                  onIntent={["pages", "posts", "documents", "menus", "media"].includes(section.key) && !active ? () => prefetch.schedule(section.key) : undefined}
                  onEndIntent={prefetch.cancel}
                />
              );
            })}
          </Box>
        );
      }) : null}
    </Box>
  );
}

/** Active Site name, or platform label when not in a Site workspace. */
export function useWorkspaceLabel(): string {
  const pathname = usePathname();
  const currentPath = normalizeAdminPathname(pathname);
  const siteId = siteWorkspaceId(currentPath);
  const state = useWorkspace(siteId);
  if (siteId != null) {
    if (state.status === "ready" && state.data.site?.id === siteId) return state.data.site.name;
    return "Loading Site workspace…";
  }
  return "Platform administration";
}

/**
 * Persistent left rail — full viewport height beside the content column.
 * Brand + site/workspace name + collapse live here when expanded.
 * When collapsed, site identity moves to the content header.
 */
export function DesktopSidebar() {
  const { collapsed, toggle } = useSidebarCollapse();
  const width = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_EXPANDED_WIDTH;
  const workspaceName = useWorkspaceLabel();

  return (
    <Box
      component="aside"
      sx={{
        display: { xs: "none", md: "flex" },
        flexDirection: "column",
        width,
        flexShrink: 0,
        borderRight: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        transition: "width 180ms ease",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 1,
          px: collapsed ? 1 : 1.5,
          py: 1.25,
          minHeight: 60,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        {collapsed ? (
          <Tooltip title="Expand sidebar" placement="right">
            <IconButton
              size="small"
              onClick={toggle}
              aria-label="Expand sidebar"
              aria-expanded={false}
              sx={{
                color: "text.secondary",
                border: 1,
                borderColor: "divider",
                borderRadius: 1.5,
                width: 36,
                height: 36,
              }}
            >
              <ChevronRightIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : (
          <>
            <SidebarBrand workspaceName={workspaceName} />
            <Tooltip title="Collapse sidebar" placement="right">
              <IconButton
                size="small"
                onClick={toggle}
                aria-label="Collapse sidebar"
                aria-expanded
                sx={{
                  color: "text.secondary",
                  border: 1,
                  borderColor: "divider",
                  borderRadius: 1.5,
                  width: 32,
                  height: 32,
                  flexShrink: 0,
                }}
              >
                <ChevronLeftIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </>
        )}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", py: 1.5 }}>
        <SidebarNav collapsed={collapsed} />
      </Box>
    </Box>
  );
}

/** Slide-in navigation for mobile and tablet — rendered inside the layout's drawer. */
export function MobileNavDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const workspaceName = useWorkspaceLabel();
  return (
    <Drawer
      anchor="left"
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          width: SIDEBAR_EXPANDED_WIDTH,
          maxWidth: "100vw",
          bgcolor: "background.paper",
        },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 2,
          py: 1.5,
          minHeight: 64,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <SidebarBrand workspaceName={workspaceName} />
        <IconButton
          edge="end"
          aria-label="Close navigation menu"
          onClick={onClose}
          size="small"
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      <Box sx={{ flex: 1, overflowY: "auto", py: 1.5 }}>
        <SidebarNav onNavigate={onClose} />
      </Box>
    </Drawer>
  );
}
