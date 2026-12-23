"use client";

import { floatingButton } from "./public-floating-button";

/**
 * Load the menu for the Site the backend resolved from this request's Host.
 *
 * The URL has no Site id. A 404 (unknown host or MENUS disabled) renders no
 * navigation instead of falling back to another Site.
 */
import { Box, Breadcrumbs as MuiBreadcrumbs, Button, Link, Typography } from "@mui/material";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SiteBrandingMark, PublicSiteHeader, PublicSiteFooter, usePublicSiteBranding, menusFromResponse, publicFetchInit } from "@uog/ui";
import type { PublicMenuNode } from "@uog/ui";
import { menuPayloadForSite } from "@uog/ui/public-site";
import { PublicAssistant } from "@/public-assistant";
import { PublicShareBar, PublicShareButton, shareAllowed } from "@/public-share";
import type { PublicMenusPayload } from "@uog/ui/public-site";

const EMPTY: { header: PublicMenuNode[]; footer: PublicMenuNode[]; utility?: PublicMenuNode[] } = {
  header: [],
  footer: [],
};

export const PUBLIC_MENUS_PATH = "/api/v1/site-context/menus/";

const BreadcrumbTitleContext = createContext<((title: string | null) => void) | null>(null);

export function usePublicBreadcrumbTitle(title: string | null) {
  const setTitle = useContext(BreadcrumbTitleContext);
  useEffect(() => {
    if (!setTitle) return;
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}

function Breadcrumbs({ detailTitle }: { detailTitle: string | null }) {
  const pathname = usePathname() || "/";
  if (pathname === "/") return null;

  const segments = pathname.split("/").filter(Boolean);
  let href = "";
  const isPostDetail = segments[0] === "posts" && segments.length === 2;
  const isEventDetail = segments[0] === "events" && segments.length === 2;
  const isJobDetail = segments[0] === "jobs" && segments.length === 2;
  const isStaffDetail = segments[0] === "staff" && segments.length === 2;
  // Title banners own the trail; keep this surface strip only for listing/archive views.
  return (
    <Box
      data-public-breadcrumbs=""
      sx={{
        bgcolor: "background.paper",
        borderBottom: 1,
        borderColor: "divider",
        // Hide duplicate crumbs when a ContentBanner is present in main.
        'main:has([data-content-banner]) &, main:has([data-page-loading]) &': { display: "none" },
      }}
    >
      <Box sx={{ maxWidth: 1120, width: "100%", mx: "auto", px: { xs: 2, sm: 3, md: 4 }, py: 1.25, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
        <Box sx={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
        <MuiBreadcrumbs
          aria-label="Breadcrumb"
          separator={<Box component="span" aria-hidden sx={{ color: "text.disabled", fontSize: "1.1rem", lineHeight: 1 }}>›</Box>}
          sx={{
            fontSize: ".875rem",
            fontWeight: 500,
            letterSpacing: "0.01em",
            "& .MuiBreadcrumbs-ol": { flexWrap: "nowrap", alignItems: "center" },
            "& .MuiBreadcrumbs-li": { minWidth: 0, display: "inline-flex", alignItems: "center" },
          }}
        >
          <Link href="/" underline="hover" color="text.secondary" sx={{ whiteSpace: "nowrap", fontWeight: 500, minHeight: 44, display: "inline-flex", alignItems: "center" }}>Home</Link>
        {segments.map((segment, index) => {
          href += "/" + segment;
          const last = index === segments.length - 1;
          const words = decodeURIComponent(segment).replace(/-/g, " ");
          const label = segment === "posts"
            ? "News"
            : segment === "events"
              ? "Events"
              : segment === "jobs"
                ? "Job Notice Board"
                : segment === "staff" && index === 0
                  ? "Staff Directory"
                : segment === "categories"
                  ? "Categories"
                  : (isPostDetail || isEventDetail || isJobDetail || isStaffDetail) && last
                    ? detailTitle || "Detail"
                    : words.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
          return (
            <Box component="span" key={href} sx={{ minWidth: 0, display: "inline-flex" }}>
              {last ? (
                <Typography
                  component="span"
                  aria-current="page"
                  color="text.primary"
                  sx={{ display: "block", maxWidth: { xs: 180, sm: 360, md: 600 }, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}
                >
                  {label}
                </Typography>
              ) : (
                <Link href={href} underline="hover" color="text.secondary" sx={{ whiteSpace: "nowrap", fontWeight: 500, minHeight: 44, display: "inline-flex", alignItems: "center" }}>{label}</Link>
              )}
            </Box>
          );
        })}
        </MuiBreadcrumbs>
        </Box>
        {shareAllowed(pathname) ? <Box data-public-share="" sx={{ flexShrink: 0 }}><PublicShareButton ariaLabel="Share this page" /></Box> : null}
      </Box>
    </Box>
  );
}

function pageScrollOffset() {
  const root = document.scrollingElement;
  return Math.max(
    window.scrollY || 0,
    root?.scrollTop || 0,
    document.documentElement.scrollTop || 0,
    document.body.scrollTop || 0,
  );
}

function BackToTop() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onScroll = () => setVisible(pageScrollOffset() > 300);
    // Capture catches mobile browsers that scroll the document or a nested pane
    // without updating the window listener in time.
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("resize", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.visualViewport?.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <Button
      aria-label="Back to top"
      onClick={() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const options: ScrollToOptions = { top: 0, behavior: reduced ? "auto" : "smooth" };
        window.scrollTo(options);
        document.scrollingElement?.scrollTo?.(options);
      }}
      sx={{
        position: "fixed",
        bottom: "calc(24px + env(safe-area-inset-bottom))",
        right: "calc(16px + env(safe-area-inset-right))",
        zIndex: 1200,
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(8px)",
        visibility: visible ? "visible" : "hidden",
        pointerEvents: visible ? "auto" : "none",
        transition: "opacity 180ms ease, transform 180ms ease, background-color 150ms ease",
        ...floatingButton,
        ...(!visible && { "&& > svg": { animation: "none" } }),
      }}
    >
      <Box
        component="svg"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        sx={{ width: 26, height: 26, display: "block" }}
      >
        <path d="M12 5 5 12l1.5 1.5L11 9v10h2V9l4.5 4.5L19 12z" fill="currentColor" />
      </Box>
    </Button>
  );
}

export function PublicMenus({ children, initialMenus = null }: { children: ReactNode; initialMenus?: PublicMenusPayload | null }) {
  const site = usePublicSiteBranding();
  const pathname = usePathname() || "/";
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  const serverMenus = useMemo(() => {
    const payload = menuPayloadForSite(initialMenus, site.id);
    return payload ? menusFromResponse(200, payload) : EMPTY;
  }, [initialMenus, site.id]);
  const [loaded, setLoaded] = useState({ siteId: site.id, menus: serverMenus });
  const skipInitialFetch = useRef(Boolean(menuPayloadForSite(initialMenus, site.id)));
  const menus = site.modules.menus && loaded.siteId === site.id ? loaded.menus : EMPTY;

  useEffect(() => {
    if (!site.modules.menus) return;
    let active = true;
    let pending: AbortController | null = null;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch(PUBLIC_MENUS_PATH, { ...publicFetchInit(), signal: controller.signal })
        .then(async (response) => {
          const body = response.ok ? await response.json().catch(() => null) : null;
          if (active && !controller.signal.aborted) {
            setLoaded({ siteId: site.id, menus: body?.site === site.id ? menusFromResponse(response.status, body) : EMPTY });
          }
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setLoaded({ siteId: site.id, menus: EMPTY });
        });
    };
    if (skipInitialFetch.current) skipInitialFetch.current = false;
    else refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      pending?.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [site.id, site.modules.menus]);

  const portal = site.modules.events && site.id != null && /^\/events(?:\/|$)/.test(pathname);
  const [menuOpen,setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>setMenuOpen(false),[pathname]);
  const eventNavigation = (footer=false) => (
    <Box component="nav" aria-label={footer ? "Event shortcuts" : "Event services"}
      id={footer ? undefined : "event-navigation"}
      sx={{display:footer?"flex":{xs:menuOpen?"flex":"none",md:"flex"},
        gridColumn:{xs:"1 / -1",md:"auto"},width:"100%",justifyContent:"center",
        flexDirection:footer?"row":{xs:"column",md:"row"},flexWrap:"wrap",columnGap:{xs:1.5,sm:3},minWidth:0,
        ...(!footer && {"& a":{px:{xs:2,md:0},minHeight:44,display:"flex",alignItems:"center"},
          "& a:hover, & a:focus-visible":{textDecoration:"underline"}})}}>
      {Object.entries({program:"Events",calendar:"Calendar",gallery:"Gallery",registration:footer?"Registration":"Register",badges:"Badges"}).map(([id,label])=>(
        <Link key={id} onClick={()=>setMenuOpen(false)} href={(pathname==="/events"?"#":"/events#")+id} color="inherit" underline="hover"
          sx={{py:1,fontWeight:600,fontSize:{xs:14,md:16},textUnderlineOffset:6}}>{label}</Link>
      ))}
    </Box>
  );
  const eventBrand = (
    <Link href="/" color="inherit" underline="none" sx={{display:"flex",alignItems:"center",gap:1.5,minWidth:0,
      fontWeight:800,fontSize:{xs:16,lg:18},lineHeight:1.25,overflowWrap:"anywhere",
      "& [data-site-branding-mark]":{m:0,height:{xs:44,md:56}}}}>
      <SiteBrandingMark site={site} size={56} width={84}/>
      {site.displayName}
    </Link>
  );
  return (
    <BreadcrumbTitleContext.Provider value={setDetailTitle}>
      <Link href="#main-content" sx={{ position: "absolute", left: 16, top: -100, zIndex: 1500, bgcolor: "background.paper", p: 2, "&:focus": { top: 12 } }}>Skip to content</Link>
      {portal ? (
        <Box component="header"
          onKeyDown={e=>{if(e.key==="Escape" && menuOpen){setMenuOpen(false);menuButton.current?.focus();}}}
          onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node)) setMenuOpen(false);}}
          sx={{position:"sticky",top:0,zIndex:1100,bgcolor:"primary.main",color:"primary.contrastText",maxHeight:"80svh",overflowY:"auto",boxShadow:"0 1px 8px #00163418"}}>
          <Box sx={{maxWidth:1520,mx:"auto",px:{xs:1.5,md:4},py:1,minHeight:76,display:"grid",
            gridTemplateColumns:{xs:"minmax(0,1fr) auto",md:"1fr auto",lg:"1fr auto 1fr"},alignItems:"center",columnGap:{xs:1,md:3}}}>
            {eventBrand}
            <Button ref={menuButton} color="inherit" aria-expanded={menuOpen} aria-controls="event-navigation"
              aria-label={menuOpen?"Close event menu":"Open event menu"} onClick={()=>setMenuOpen(!menuOpen)}
              sx={{display:{xs:"flex",md:"none"},minWidth:44,height:44,border:"1px solid currentColor"}}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={menuOpen?"M5 5l14 14M5 19L19 5":"M3 5h18M3 12h18M3 19h18"}/>
              </svg>
            </Button>
            {eventNavigation()}
          </Box>
        </Box>
      ) : <PublicSiteHeader site={site} headerItems={menus.header} utilityItems={menus.utility ?? []} currentPath={pathname} />}
      <Box component="main" id="main-content" tabIndex={-1} sx={{ position: "relative" }}>
        {!portal && <Breadcrumbs detailTitle={detailTitle} />}
        <PublicShareBar />
        {children}
      </Box>
      {portal ? (
        <Box component="footer" sx={{bgcolor:"primary.main",color:"primary.contrastText",width:"100%"}}>
          <Box sx={{maxWidth:1520,mx:"auto",px:{xs:2,md:5},pt:5,pb:4}}>
            <Box sx={{display:"flex",justifyContent:{xs:"center",md:"space-between"},alignItems:"center",gap:3,flexWrap:"wrap"}}>
              {eventBrand}
              {eventNavigation(true)}
            </Box>
            <Box sx={{borderTop:"1px solid",borderColor:"currentColor",mt:3,pt:2,fontSize:14,overflowWrap:"anywhere"}}>
              &copy; {new Date().getFullYear()} {site.displayName}
            </Box>
          </Box>
        </Box>
      ) : <PublicSiteFooter site={site} items={menus.footer} />}
      <PublicAssistant />
      <BackToTop />
    </BreadcrumbTitleContext.Provider>
  );
}
