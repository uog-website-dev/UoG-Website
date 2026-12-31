"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import Facebook from "@mui/icons-material/Facebook";
import XIcon from "@mui/icons-material/X";
import LinkedIn from "@mui/icons-material/LinkedIn";
import YouTube from "@mui/icons-material/YouTube";
import Instagram from "@mui/icons-material/Instagram";
import Telegram from "@mui/icons-material/Telegram";
import GitHub from "@mui/icons-material/GitHub";
import WhatsApp from "@mui/icons-material/WhatsApp";
import Email from "@mui/icons-material/Email";
import Language from "@mui/icons-material/Language";
import {
  LAYOUT_BREAKPOINT_WIDTHS,
  resolveSectionPresentation,
  resolveWidgetPresentation,
  validateVisualLayout,
} from "@uog/types";
import type { LayoutSection, VisualLayout, WidgetNode, WidgetPropsMap } from "@uog/types";
import {Statistics} from "./statistics";
import type {Theme} from "@mui/material/styles";
import {FeaturesShowcase} from "./features-showcase";
import {People} from "./people";
import {CollapsibleWidget, FaqWidget} from "./collapsible-panels";
import {VideoShowcase} from "./video-showcase";

import {ApprovedAnimation} from "./approved-animation";
import {ApprovedIcon,Countdown,VideoPlayer,LocationMap,TableOfContents} from "./utility-widgets";
import { BlockView } from "./public-page";
import { normalizePageWidthToken } from "./page-width";
import { AlertWidget, AuthorBoxWidget, CallToActionWidget, ImageWidget, PriceTableWidget, TestimonialWidget } from "./content-widgets";
import { ContentCarousel, decorativeStyle, HeroView, PresentationLink } from "./visual-presentation";
import { safeWidgetHref } from "./site-navigation";
import {WidgetRuntimeProvider, PublishedPostScope, SiteTitleWidget, SiteLogoWidget, LoopGridWidget, TaxonomyFilterWidget,
  BreadcrumbsWidget, TaxonomyWidget, PostTitleWidget, PostExcerptWidget, FeaturedImageWidget, ContactFormWidget, PostPreviewSelector, MenuWidget, DocumentListWidget} from "./widget-runtime";

const tokenGap = {none:0,sm:1,md:2,lg:4} as const;
const focusRing = {"&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:2}} as const;
const SHAPE_WIDTH = { xs: 48, sm: 96, md: 168, lg: "55%", full: "100%" } as const;
const SHAPE_THICKNESS = { thin: 2, regular: 4, thick: 8, heavy: 14 } as const;
const SHAPE_MARK = { xs: 12, sm: 18, md: 28, lg: 40, full: 56 } as const;
const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/u;

function shapeColour(color: WidgetPropsMap["shape"]["color"]) {
  if (typeof color === "string" && HEX_COLOUR.test(color)) return color;
  return {
    gold: "secondary.main",
    brand: "primary.main",
    dark: "text.primary",
    muted: "text.secondary",
    white: "#ffffff",
  }[color ?? "gold"] ?? "secondary.main";
}

/** Decorative underline, bar, rule, or mark — size and colour come from props. */
function ShapeView({ props }: { props: WidgetPropsMap["shape"] }) {
  const kind = props.kind ?? "line";
  const width = props.width ?? "md";
  const thickness = props.thickness ?? "regular";
  if (kind === "spacer") return <Box aria-hidden data-shape="spacer" sx={{height:{xs:8,sm:16,md:32,lg:64,full:96}[width]}}/>;
  const colour = shapeColour(props.color ?? "gold");
  if (kind === "circle" || kind === "square") {
    const size = SHAPE_MARK[width];
    return (
      <Box
        aria-hidden
        data-shape={kind}
        sx={{
          display: "inline-block",
          width: size,
          height: size,
          bgcolor: colour,
          borderRadius: kind === "circle" ? "50%" : 0.75,
          verticalAlign: "middle",
        }}
      />
    );
  }
  const height = kind === "bar" ? SHAPE_THICKNESS[thickness] * 2 : kind === "rule" ? Math.max(1, SHAPE_THICKNESS[thickness] / 2) : SHAPE_THICKNESS[thickness];
  return (
    <Box
      aria-hidden
      data-shape={kind}
      sx={{
        display: "inline-block",
        width: kind === "rule" ? "100%" : SHAPE_WIDTH[width],
        maxWidth: "100%",
        height,
        bgcolor: colour,
        borderRadius: kind === "line" ? 0.5 : kind === "bar" ? 1 : 0,
        verticalAlign: "middle",
      }}
    />
  );
}

const SOCIAL_NETWORKS = [
  { pattern: /(^|\.)facebook\.com$|(^|\.)fb\.com$/u, Icon: Facebook, name: "Facebook" },
  { pattern: /(^|\.)(x|twitter)\.com$/u, Icon: XIcon, name: "X" },
  { pattern: /(^|\.)linkedin\.com$/u, Icon: LinkedIn, name: "LinkedIn" },
  { pattern: /(^|\.)(youtube\.com|youtu\.be)$/u, Icon: YouTube, name: "YouTube" },
  { pattern: /(^|\.)instagram\.com$/u, Icon: Instagram, name: "Instagram" },
  { pattern: /(^|\.)(t\.me|telegram\.me|telegram\.org)$/u, Icon: Telegram, name: "Telegram" },
  { pattern: /(^|\.)github\.com$/u, Icon: GitHub, name: "GitHub" },
  { pattern: /(^|\.)(wa\.me|whatsapp\.com)$/u, Icon: WhatsApp, name: "WhatsApp" },
] as const;

/** Recognise the network from the link host, never from the author's label. */
function socialNetwork(href: string) {
  if (href.startsWith("mailto:")) return { Icon: Email, name: "Email", external: false };
  try {
    const url = new URL(href);
    const host = url.hostname.toLowerCase();
    const match = SOCIAL_NETWORKS.find(network => network.pattern.test(host));
    return { Icon: match?.Icon ?? Language, name: match?.name ?? "Website", external: true };
  } catch {
    return { Icon: Language, name: "Website", external: false };
  }
}

function SocialLinks({ items, justify }: { items: WidgetPropsMap["social_media_buttons"]["items"]; justify: string }) {
  const links = items.flatMap(item => {
    const href = safeWidgetHref(item.href);
    return href && item.label.trim() ? [{ ...item, href, network: socialNetwork(href) }] : [];
  });
  if (!links.length) return null;
  return <Box component="ul" aria-label="Social media" sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", m: 0, p: 0, listStyle: "none", justifyContent: justify }}>
    {links.map(({ id, label, href, network }) => {
      const { Icon } = network;
      return <Box component="li" key={id}>
        <Button component="a" href={href} variant="outlined" startIcon={<Icon aria-hidden />}
          {...(network.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          aria-label={network.external ? `${label} (opens in a new tab)` : label}
          sx={{ minHeight: 44, borderRadius: 999, px: 2, textTransform: "none", fontWeight: 700, color: "inherit", borderColor: "currentColor",
            transition: "transform .2s ease, background-color .2s ease",
            "&:hover": { bgcolor: "action.hover", borderColor: "currentColor" },
            "@media (hover:hover) and (prefers-reduced-motion: no-preference)": { "&:hover": { transform: "translateY(-2px)" } },
            ...focusRing }}>{label}</Button>
      </Box>;
    })}
  </Box>;
}

function presentationStyle(resolved:{align:string;tone:string;gap:"none"|"sm"|"md"|"lg"},inheritAlign=false) {
  const branded = resolved.tone === "brand";
  return {
    textAlign:inheritAlign?"inherit" as const:resolved.align === "center" ? "center" as const : resolved.align === "end" ? "end" as const : "start" as const,
    gap:tokenGap[resolved.gap],
    bgcolor:resolved.tone === "muted" ? "background.paper" : branded ? "primary.main" : "transparent",
    color:branded ? "primary.contrastText" : "inherit",
  };
}

function useLayoutViewportWidth(forced?: number) {
  const rootRef = useRef<HTMLDivElement|null>(null);
  const [width, setWidth] = useState(forced ?? LAYOUT_BREAKPOINT_WIDTHS.desktop);
  useLayoutEffect(() => {
    if (forced !== undefined) {
      setWidth(forced);
      return;
    }
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(root.clientWidth || LAYOUT_BREAKPOINT_WIDTHS.desktop);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [forced]);
  return { rootRef, width };
}

/** Negative flow margins keep following content attached. The first widget
 * in a section can overlap the previous row, never the Site header. */
function placementStyle(style:LayoutSection["style"], width:number, section=false) {
  const amount=width>=768 ? style?.overlap ?? 0 : 0;
  const edge={marginTop:`calc(-${amount}px - var(--builder-row-gap, 0px))`};
  return {
    ...(style?.width_percent ? {width:width<768 ? "100%" : `${style.width_percent}%`,mx:"auto",boxSizing:"border-box" as const} : {}),
    ...(amount ? {
      position:"relative" as const,zIndex:1,
      ...(section ? {"&:not(:first-child)":edge} : {
        "&:not(:first-child)":{marginTop:`calc(-${amount}px - var(--builder-widget-gap, 0px))`},
        "section[data-node-id]:not(:first-child) > [data-node-id] > &:first-child":edge,
      }),
    } : {}),
  };
}

function SectionRow({row,siteId,pageTitle,width,demoteH1,contentMaxWidth}:{row:LayoutSection;siteId:number|null;pageTitle:string;width:number;demoteH1:boolean;contentMaxWidth?:number|string}) {
  if (row.style?.hidden) return null;
  const visible = row.columns.flatMap((column, index) =>
    column.style?.hidden ? [] : [{ column, ratio: row.ratios[index] }]
  );
  if (!visible.length) return null;
  const resolved = resolveSectionPresentation(row.style, row.responsive, width);
  const stack = resolved.stack || (visible.length > 3 && resolved.breakpoint === "tablet" && row.responsive?.tablet?.stack === undefined);
  const columns = stack
    ? "minmax(0,1fr)"
    : visible.map(({ratio}) => `minmax(0, ${ratio}fr)`).join(" ");
  const authoredWidth = row.style?.content_width ? normalizePageWidthToken(row.style.content_width) : undefined;
  return <Box
    component="section"
    data-node-id={row.id}
    data-resolved-breakpoint={resolved.breakpoint}
    data-resolved-gap={resolved.gap}
    data-resolved-stack={stack ? "true" : "false"}
    data-content-width={authoredWidth}
    sx={{
      width:"100%",
      mx:"auto",
      // Page default width when the row does not set Presentation content width.
      ...(!authoredWidth && contentMaxWidth !== undefined ? {maxWidth:contentMaxWidth} : {}),
      display:"grid",
      gridTemplateColumns:columns,
      ...presentationStyle(resolved),
      ...decorativeStyle(row.style),
      ...placementStyle(row.style,width,true),
      ...(resolved.tone==="muted" && !row.style?.padding ? {p:{xs:2.5,md:4}} : {}),
      ...(resolved.tone==="muted" && !row.style?.radius ? {borderRadius:2} : {}),
    }}
  >
    {visible.map(({column}) => (
      <Box key={column.id} data-node-id={column.id} sx={{
        minWidth:0,display:"flex",flexDirection:"column",
        "--builder-widget-gap":(theme:Theme)=>theme.spacing(tokenGap[column.style?.gap??"md"]),
        justifyContent:column.style?.vertical_align ?? row.style?.vertical_align ?? "start",
        ...(column.style ? {
          ...presentationStyle({align:column.style.align??"start",tone:column.style.tone??"default",gap:column.style.gap??"md"},!column.style.align),
          ...decorativeStyle(column.style),
          ...placementStyle(column.style,width,true),
        } : {gap:2}),
      }}>
        {column.children.map((widget) => (
          <VisualWidget key={widget.id} widget={widget} siteId={siteId} pageTitle={pageTitle} viewportWidth={width} demoteH1={demoteH1}/>
        ))}
      </Box>
    ))}
  </Box>;
}

/** Shared Admin/portal rendering. Unvalidated or unsupported trees fail closed. */
export function VisualLayoutView({layout,siteId,pageTitle,pageId,preview=false,mediaBase,viewportWidth,demoteH1=false,contentMaxWidth}:{layout:VisualLayout;siteId:number|null;pageTitle:string;pageId?:string;preview?:boolean;mediaBase?:string;viewportWidth?:number;demoteH1?:boolean;contentMaxWidth?:number|string}) {
  const checked=validateVisualLayout(layout);
  const { rootRef, width } = useLayoutViewportWidth(viewportWidth);
  if(!checked.ok)return <Typography role="status">This page content is currently unavailable.</Typography>;
  if(checked.value.rows.length===0)return <Typography role="status" color="text.secondary">This page has no visual content yet.</Typography>;
  const postBindings=/"type":"(?:post_title|post_excerpt|featured_image)"/.test(JSON.stringify(layout));
  return <WidgetRuntimeProvider siteId={siteId} pageId={pageId} preview={preview} mediaBase={mediaBase}>
    <PublishedPostScope enabled={!preview && postBindings}>
    {preview && postBindings?<PostPreviewSelector/>:null}
    <Box ref={rootRef} data-layout-version="1" data-viewport-width={width} sx={{display:"grid",gap:width<900?4:6,"--builder-row-gap":(theme:Theme)=>theme.spacing(width<900?4:6),minWidth:0,width:"100%",overflowWrap:"anywhere",containerType:"inline-size",containerName:"visual-layout","& :is(h2,h3,h4)[id]":{scrollMarginTop:96}}}>
      {checked.value.rows.map((row) => (
        <SectionRow key={row.id} row={row} siteId={siteId} pageTitle={pageTitle} width={width} demoteH1={demoteH1} contentMaxWidth={contentMaxWidth}/>
      ))}
    </Box>
    </PublishedPostScope>
  </WidgetRuntimeProvider>;
}

/** Horizontal tabs with roving tabindex and APG arrow-key navigation (WCAG 2.2 keyboard). */
function TabsWidget({items}:{items:Array<{id:string;title:string;text:string}>}) {
  const baseId=useId();
  const [selected,setSelected]=useState(items[0]?.id ?? "");
  const tabRefs=useRef(new Map<string,HTMLButtonElement>());
  const pendingFocus=useRef<string|null>(null);
  useEffect(()=>{
    const id=pendingFocus.current;
    if(!id)return;
    pendingFocus.current=null;
    tabRefs.current.get(id)?.focus();
  },[selected]);
  if(items.length===0)return <Typography role="status" color="text.secondary">No tabs are available.</Typography>;
  const active=items.find(item=>item.id===selected)??items[0]!;
  function activate(id:string,focus=false) {
    if(focus) pendingFocus.current=id;
    setSelected(id);
  }
  function onTabKeyDown(event:ReactKeyboardEvent<HTMLButtonElement>,itemId:string) {
    const index=items.findIndex(value=>value.id===itemId);
    if(index<0)return;
    const destinations:Record<string,number>={
      ArrowRight:(index+1)%items.length,
      ArrowLeft:(index-1+items.length)%items.length,
      Home:0,
      End:items.length-1,
    };
    const next=destinations[event.key];
    if(next===undefined)return;
    event.preventDefault();
    activate(items[next]!.id,true);
  }
  return <Box data-widget="tabs" sx={{minWidth:0,overflowWrap:"anywhere"}}>
    <Box role="tablist" aria-label="Tabs" aria-orientation="horizontal" sx={{display:"flex",gap:1,flexWrap:"wrap",mb:1}}>
      {items.map(item=>{
        const selectedTab=item.id===active.id;
        return <Box
          key={item.id}
          component="button"
          type="button"
          role="tab"
          id={`${baseId}-tab-${item.id}`}
          aria-selected={selectedTab}
          aria-controls={`${baseId}-panel-${item.id}`}
          tabIndex={selectedTab?0:-1}
          ref={(node:HTMLButtonElement|null)=>{
            if(node) tabRefs.current.set(item.id,node);
            else tabRefs.current.delete(item.id);
          }}
          onClick={()=>activate(item.id)}
          onKeyDown={event=>onTabKeyDown(event,item.id)}
          sx={{cursor:"pointer",font:"inherit",color:"text.primary",minHeight:44,minWidth:44,maxWidth:"100%",overflowWrap:"anywhere",fontWeight:selectedTab?700:500,border:0,borderBottom:"2px solid",borderColor:selectedTab?"primary.main":"transparent",bgcolor:"transparent",px:1.5,py:1,...focusRing}}
        >{item.title}</Box>;
      })}
    </Box>
    {items.map(item=>{
      const selectedTab=item.id===active.id;
      return <Box
        key={item.id}
        role="tabpanel"
        id={`${baseId}-panel-${item.id}`}
        aria-labelledby={`${baseId}-tab-${item.id}`}
        tabIndex={0}
        sx={{minWidth:0,overflowWrap:"anywhere",...focusRing}}
        hidden={!selectedTab}
      >{selectedTab?<Typography sx={{overflowWrap:"anywhere",whiteSpace:"pre-line"}}>{item.text}</Typography>:null}</Box>;
    })}
  </Box>;
}

function VisualWidget({widget,siteId,pageTitle,viewportWidth,demoteH1}:{widget:WidgetNode;siteId:number|null;pageTitle:string;viewportWidth:number;demoteH1:boolean}):ReactNode {
  if (widget.style?.hidden) return null;
  const resolved = resolveWidgetPresentation(widget.style, widget.responsive, viewportWidth);
  // Flex rows follow the widget's alignment, which text-align alone cannot position.
  const justify = resolved.align === "center" ? "center" : resolved.align === "end" ? "flex-end" : "flex-start";
  let body:ReactNode;
  switch(widget.type) {
    case "site_title":body=<SiteTitleWidget/>;break;
    case "site_logo":body=<SiteLogoWidget/>;break;
    case "menu":body=<MenuWidget menu_code={widget.props.menu_code}/>;break;
    case "document_list":body=<DocumentListWidget {...widget.props}/>;break;
    case "loop_grid":case "blog":body=<LoopGridWidget {...widget.props}/>;break;
    case "recent_posts":body=<LoopGridWidget {...widget.props} presentation="list"/>;break;
    case "post_carousel":case "loop_carousel":body=<LoopGridWidget {...widget.props} carousel/>;break;
    case "taxonomy":body=<TaxonomyWidget {...widget.props}/>;break;
    case "breadcrumbs":body=<BreadcrumbsWidget pageTitle={pageTitle}/>;break;
    case "table_of_contents":body=<TableOfContents {...widget.props}/>;break;
    case "lottie_player":body=<ApprovedAnimation {...widget.props}/>;break;
    case "taxonomy_filter":body=<TaxonomyFilterWidget {...widget.props}/>;break;
    case "post_title":body=<PostTitleWidget/>;break;
    case "post_excerpt":body=<PostExcerptWidget/>;break;
    case "featured_image":body=<FeaturedImageWidget/>;break;
    case "contact_form":body=<ContactFormWidget {...widget.props}/>;break;
    case "headline":body=<BlockView block={{type:"heading",...widget.props}} siteId={siteId}/>;break;
    case "editor":body=<BlockView block={{type:"paragraph",html:widget.props.html}} siteId={siteId}/>;break;
    case "hero_image":body=<HeroView nodeId={widget.id} props={widget.props} siteId={siteId} width={viewportWidth} demoteH1={demoteH1}/>;break;
    case "image":body=<ImageWidget props={widget.props} siteId={siteId}/>;break;
    case "image_slider":body=<ContentCarousel label="Image slider" items={widget.props.items.map(item=>({id:item.id,content:<Box component="figure" sx={{m:0,"& img":{width:"100%",maxHeight:560,objectFit:"cover",borderRadius:2}}}><BlockView block={{type:"image",ref:`sites/${siteId}/assets/${item.asset_id}`,alt:item.alt}} siteId={siteId}/>{item.caption?<Typography component="figcaption" sx={{mt:1,color:"text.secondary"}}>{item.caption}</Typography>:null}</Box>}))}/>;break;
    case "image_grid":body=<BlockView block={{type:"gallery",images:widget.props.items}} siteId={siteId}/>;break;
    case "button":body=<PresentationLink {...widget.props} textColor={widget.style?.text_color}/>;break;
    case "button_grid":body=<Box sx={{display:"flex",gap:2,flexWrap:"wrap",justifyContent:justify}}>{widget.props.items.map(item=><PresentationLink key={item.id} label={item.label} href={item.href} variant="solid" textColor={widget.style?.text_color}/>)}</Box>;break;
    case "social_media_buttons":body=<SocialLinks items={widget.props.items} justify={justify}/>;break;
    case "layout_slider":case "anything_carousel":body=<ContentCarousel frameHeight={widget.type==="layout_slider"?widget.props.height??widget.props.items.flatMap(slide=>slide.children).find(node=>node.type==="hero_image")?.props.height??"medium":undefined} frameStacked={widget.type==="layout_slider"} heroMotion={widget.type==="layout_slider"} navigation={widget.props.navigation} autoplaySeconds={widget.props.autoplay_seconds} items={widget.props.items.map(item=>({id:item.id,thumbnail:(()=>{const image=item.children.find(child=>child.type==="image"||child.type==="hero_image");return image&&(image.type==="image"||image.type==="hero_image")?<BlockView block={{type:"image",ref:`sites/${siteId}/assets/${image.props.asset_id}`,alt:""}} siteId={siteId}/>:undefined;})(),content:<Box sx={{display:"grid",gap:2,alignContent:"center"}}>{item.children.map(child=><VisualWidget key={child.id} widget={child.type==="hero_image"?{...child,props:{...child.props,height:widget.props.height??widget.props.items.flatMap(slide=>slide.children).find(node=>node.type==="hero_image")?.props.height??"medium"}}:child} siteId={siteId} pageTitle={pageTitle} viewportWidth={viewportWidth} demoteH1={demoteH1}/>)}</Box>}))}/>;break;
    case "simple_masonry":body=<Box data-widget="simple_masonry" sx={{columns:viewportWidth>=900?3:viewportWidth>=600?2:1,columnGap:2}}>{widget.props.items.map(item=><Box key={item.id} sx={{breakInside:"avoid",mb:2,display:"grid",gap:2}}>{item.children.map(child=><VisualWidget key={child.id} widget={child} siteId={siteId} pageTitle={pageTitle} viewportWidth={viewportWidth} demoteH1={demoteH1}/>)}</Box>)}</Box>;break;
    case "tabs":body=<TabsWidget items={widget.props.items}/>;break;
    case "accordion":body=<CollapsibleWidget items={widget.props.items} open_first expand_mode="multiple"/>;break;
    case "collapsible":body=<CollapsibleWidget {...widget.props}/>;break;
    case "faq":body=<FaqWidget {...widget.props}/>;break;
    case "call_to_action":body=<CallToActionWidget props={widget.props}/>;break;
    case "author_box":body=<AuthorBoxWidget props={widget.props}/>;break;
    case "features": {
      const props=widget.props;
      const mediaBackground=props.asset_id
        ? <BlockView block={{type:"image",ref:`sites/${siteId}/assets/${props.asset_id}`,alt:""}} siteId={siteId}/>
        : null;
      body=props.presentation==="statistics"
        ? <Statistics config={props} width={viewportWidth} background={mediaBackground}/>
        : <FeaturesShowcase config={props} siteId={siteId} width={viewportWidth} background={mediaBackground}/>;
      break;
    }
    case "testimonials":body=<TestimonialWidget props={widget.props}/>;break;
    case "page_title":body=<Typography variant="h2">{pageTitle}</Typography>;break;
    case "alert":body=<AlertWidget props={widget.props}/>;break;
    case "menu_anchor":body=<Box id={widget.props.anchor} data-menu-anchor="" sx={{scrollMarginTop:96}}/>;break;
    case "countdown":body=<Countdown {...widget.props}/>;break;
    case "video_player":body=<VideoPlayer {...widget.props}/>;break;
    case "video_showcase":body=<VideoShowcase {...widget.props} siteId={siteId}/>;break;
    case "google_maps":body=<LocationMap {...widget.props}/>;break;
    case "icon":body=<ApprovedIcon {...widget.props}/>;break;
    case "shape":body=<ShapeView props={widget.props}/>;break;
    case "people":body=<People config={widget.props} siteId={siteId} width={viewportWidth}/>;break;
    case "price_table":body=<PriceTableWidget props={widget.props}/>;break;
    default:{const unreachable:never=widget;throw new Error(`Missing widget renderer: ${String(unreachable)}`);}
  }
  return <Box
    data-node-id={widget.id}
    data-widget-type={widget.type}
    data-resolved-breakpoint={resolved.breakpoint}
    data-resolved-gap={resolved.gap}
    data-content-width={widget.style?.content_width ? normalizePageWidthToken(widget.style.content_width) : undefined}
    sx={{minWidth:0,...presentationStyle(resolved,!widget.style?.align),...decorativeStyle(widget.style),...placementStyle(widget.style,viewportWidth)}}
  >{body}</Box>;
}
