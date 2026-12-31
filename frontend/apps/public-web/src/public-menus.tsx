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
import { SiteBrandingMark, PublicSiteHeader, PublicSiteFooter, usePublicSiteBranding, menusFromResponse, publicFetchInit, SocialMediaBar } from "@uog/ui";
import type { PublicMenuNode } from "@uog/ui";
import { menuPayloadForSite } from "@uog/ui/public-site";
import { PublicAssistant } from "./public-assistant";
import type { PublicMenusPayload } from "@uog/ui/public-site";

const EMPTY: { header: PublicMenuNode[]; footer: PublicMenuNode[]; utility?: PublicMenuNode[]; whoswho?: PublicMenuNode[] } = {
  header: [],
  footer: [],
};

export const PUBLIC_MENUS_PATH = "/api/v1/site-context/menus/";

const WHOSWHO_DEFAULT_LINKS: (readonly [string, string])[] = [
  ["/whoswho", "Home"], ["/whoswho/directory", "Directory"], ["/whoswho/about", "About"], ["/whoswho/apply", "Apply"], ["/whoswho/track", "Track"],
];

const PAY_PORTAL_LINKS: (readonly [string, string])[] = [
  ["/uogpay", "Home"], ["/uogpay/services", "Services"], ["/uogpay/payments", "My payment"], ["/uogpay/verify", "Verify receipt"],
];

const GEBEYA_PORTAL_LINKS: (readonly [string, string])[] = [
  ["/gebeya", "Shop"], ["/gebeya/products", "Products"], ["/gebeya/cart", "Cart"], ["/gebeya/orders", "My orders"],
];

/** Flat portal links from the assigned menu: top-level links, or a group's child links. */
export function whoswhoMenuLinks(items: PublicMenuNode[] | undefined): (readonly [string, string])[] | null {
  const links = (items ?? [])
    .flatMap((node): PublicMenuNode[] => (node.href ? [node] : node.children ?? []))
    .filter((node) => Boolean(node?.href) && !node.unavailable)
    .slice(0, 12)
    .map((node) => [node.href, node.label] as const);
  return links.length ? links : null;
}

function portalPathMatches(pathname: string, href: string) {
  if (!href.startsWith("/")) return false;
  const path = href.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  return path === "/whoswho" || path === "/uogpay" ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);
}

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
      <Box sx={{ maxWidth: 1120, width: "100%", mx: "auto", px: { xs: 2, sm: 3, md: 4 }, py: 1.25 }}>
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

  const eventsPortal = site.modules.events && site.id != null && /^\/events(?:\/|$)/.test(pathname);
  const whoswhoPortal = Boolean(site.modules.whoswho) && site.id != null && /^\/whoswho(?:\/|$)/.test(pathname);
  const payPortal = Boolean(site.modules.pay) && site.id != null && /^\/uogpay(?:\/|$)/.test(pathname);
  const gebeyaPortal = Boolean(site.modules.gebeya) && site.id != null && /^\/gebeya(?:\/|$)/.test(pathname);
  const portal = eventsPortal || whoswhoPortal || payPortal || gebeyaPortal;
  const portalId = whoswhoPortal ? "whoswho" : payPortal ? "pay" : gebeyaPortal ? "gebeya" : "event";
  const [menuOpen,setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>setMenuOpen(false),[pathname]);
  // A published "Who's Who Portal" menu replaces the default portal links.
  const portalLinks: (readonly [string, string])[] | null = whoswhoPortal
    ? whoswhoMenuLinks(menus.whoswho) ?? WHOSWHO_DEFAULT_LINKS
    : payPortal ? PAY_PORTAL_LINKS : gebeyaPortal ? GEBEYA_PORTAL_LINKS : null;
  const eventNavigation = (footer=false) => (
    <Box component="nav" aria-label={footer ? (whoswhoPortal ? "Who's Who shortcuts" : payPortal ? "UoGPay shortcuts" : gebeyaPortal ? "UoGGebeya shortcuts" : "Event shortcuts") : (whoswhoPortal ? "Who's Who" : payPortal ? "UoGPay" : gebeyaPortal ? "UoGGebeya" : "Event services")}
      id={footer ? undefined : `${portalId}-navigation`}
      sx={{display:footer?"flex":{xs:menuOpen?"flex":"none",md:"flex"},
        gridColumn:{xs:"1 / -1",md:"auto"},width:"100%",justifyContent:"center",
        flexDirection:footer?"row":{xs:"column",md:"row"},flexWrap:"wrap",columnGap:{xs:1.5,sm:3},minWidth:0,
        "& a":{px:footer?0:{xs:2,md:0},minHeight:44,display:"flex",alignItems:"center",maxWidth:"100%",overflowWrap:"anywhere"},
        ...(!footer && {
          "& a:hover, & a:focus-visible":{textDecoration:"underline"}})}}>
      {portalLinks
        ? portalLinks.map(([href, label]) => (
          <Link key={`${href}|${label}`} onClick={()=>setMenuOpen(false)} href={href} color="inherit" underline="hover"
            aria-current={!footer && portalPathMatches(pathname, href) ? "page" : undefined}
            sx={{py:1,fontWeight:600,fontSize:{xs:14,md:16},textUnderlineOffset:6,
              "&[aria-current=page]":{textDecoration:"underline",textDecorationColor:"#ffce54",textDecorationThickness:3}}}>{label}</Link>
        ))
        : Object.entries({program:"Events",calendar:"Calendar",gallery:"Gallery",registration:footer?"Registration":"Register",badges:"Badges"}).map(([id,label])=>(
        <Link key={id} onClick={()=>setMenuOpen(false)} href={(pathname==="/events"?"#":"/events#")+id} color="inherit" underline="hover"
          sx={{py:1,fontWeight:600,fontSize:{xs:14,md:16},textUnderlineOffset:6}}>{label}</Link>
      ))}
    </Box>
  );
  // The portal title sits under the site name and links to the portal's own home.
  const portalTitle = whoswhoPortal ? "Who's Who" : payPortal ? "UoGPay" : gebeyaPortal ? "UoGGebeya" : "Events";
  const portalHome = whoswhoPortal ? "/whoswho" : payPortal ? "/uogpay" : gebeyaPortal ? "/gebeya" : "/events";
  const eventBrand = (
    <Box sx={{display:"flex",alignItems:"center",gap:1.5,minWidth:0}}>
      <Link href="/" color="inherit" underline="none" aria-label={`${site.displayName} home`} sx={{display:"flex",flex:"0 0 auto",
        "& [data-site-branding-mark]":{m:0,height:{xs:44,md:56}}}}>
        <SiteBrandingMark site={site} size={56} width={84}/>
      </Link>
      <Box sx={{display:"grid",minWidth:0,lineHeight:1.2}}>
        <Link href="/" color="inherit" underline="hover" sx={{display:"flex",alignItems:"center",minHeight:28,fontWeight:800,fontSize:{xs:15,lg:18},overflowWrap:"anywhere"}}>
          {site.displayName}
        </Link>
        <Link href={portalHome} color="inherit" underline="none" sx={{display:"inline-flex",alignItems:"center",gap:.75,minHeight:28,overflowWrap:"anywhere",mt:.25,
          fontWeight:800,fontSize:{xs:11,md:12},letterSpacing:".16em",textTransform:"uppercase",color:"inherit",opacity:.9,
          "&:hover":{opacity:1},
          "&::before":{content:'""',width:18,height:2,borderRadius:2,bgcolor:"#ffce54",flex:"0 0 auto",transition:"width .3s ease"},
          "&:hover::before":{width:28}}}>
          {portalTitle}
        </Link>
      </Box>
    </Box>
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
            gridTemplateColumns:{xs:"minmax(0,1fr) auto",md:"minmax(0,1fr) minmax(0,2fr)",lg:"minmax(0,1fr) minmax(0,2fr) minmax(0,1fr)"},alignItems:"center",columnGap:{xs:1,md:3}}}>
            {eventBrand}
            <Button ref={menuButton} color="inherit" aria-expanded={menuOpen} aria-controls={`${portalId}-navigation`}
              aria-label={`${menuOpen ? "Close" : "Open"} ${whoswhoPortal ? "Who's Who" : payPortal ? "UoGPay" : gebeyaPortal ? "UoGGebeya" : "event"} menu`} onClick={()=>setMenuOpen(!menuOpen)}
              sx={{display:{xs:"flex",md:"none"},minWidth:44,height:44,border:"1px solid currentColor"}}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={menuOpen?"M5 5l14 14M5 19L19 5":"M3 5h18M3 12h18M3 19h18"}/>
              </svg>
            </Button>
            {eventNavigation()}
          </Box>
        </Box>
      ) : <PublicSiteHeader site={site} headerItems={menus.header} utilityItems={menus.utility ?? []} currentPath={pathname} />}
      <Box component="main" id="main-content" tabIndex={-1} data-service-portal={portal ? portalId : undefined}>
        {!portal && <Breadcrumbs detailTitle={detailTitle} />}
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
      <SocialMediaBar links={site.footer?.social_links ?? []} email={site.footer?.email ?? ""} siteName={site.displayName} enabled={site.footer?.social_float_enabled !== false} side={site.footer?.social_float_side ?? "left"} align={site.footer?.social_float_align ?? "middle"} />
      <PublicAssistant />
      <BackToTop />
    </BreadcrumbTitleContext.Provider>
  );
}
