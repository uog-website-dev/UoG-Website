"use client";

import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import Box from "@mui/material/Box";
import useMediaQuery from "@mui/material/useMediaQuery";
import CloseRounded from "@mui/icons-material/CloseRounded";
import AddRounded from "@mui/icons-material/AddRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import LocationOnOutlined from "@mui/icons-material/LocationOnOutlined";
import PeopleOutline from "@mui/icons-material/PeopleOutline";
import MusicNoteOutlined from "@mui/icons-material/MusicNoteOutlined";
import SportsSoccerOutlined from "@mui/icons-material/SportsSoccerOutlined";
import PaletteOutlined from "@mui/icons-material/PaletteOutlined";
import ScienceOutlined from "@mui/icons-material/ScienceOutlined";
import AccountBalanceOutlined from "@mui/icons-material/AccountBalanceOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import Button from "@mui/material/Button";
import LandscapeOutlined from "@mui/icons-material/LandscapeOutlined";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import ArrowOutwardRounded from "@mui/icons-material/ArrowOutwardRounded";
import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded";
import type {Theme} from "@mui/material/styles";
import { uogColors } from "./theme";
import Typography from "@mui/material/Typography";
import type { LayoutStyle, WidgetPropsMap } from "@uog/types";
import { BlockView } from "./public-page";
import { contentWidthStyle } from "./page-width";
import { safeWidgetHref } from "./site-navigation";

type HeroCard = NonNullable<WidgetPropsMap["hero_image"]["items"]>[number];
type HeroChipIcon = NonNullable<HeroCard["chip_icon"]>;

const heroChipIcons: Record<HeroChipIcon, typeof AddRounded> = {
  plus: AddRounded,
  school: SchoolOutlined,
  book: MenuBookOutlined,
  calendar: CalendarMonthOutlined,
  location: LocationOnOutlined,
  people: PeopleOutline,
  music: MusicNoteOutlined,
  sports: SportsSoccerOutlined,
  arts: PaletteOutlined,
  research: ScienceOutlined,
  building: AccountBalanceOutlined,
  globe: PublicOutlined,
  info: InfoOutlined,
};

const sizes = {
  sm:"clamp(1rem,2cqi,1.5rem)", md:"clamp(1.25rem,3cqi,2rem)",
  lg:"clamp(1.5rem,4cqi,3rem)", xl:"clamp(2rem,5cqi,4rem)", display:"clamp(2.25rem,6cqi,5rem)",
};

const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/u;
type HeroDesign = NonNullable<WidgetPropsMap["hero_image"]["design"]>;
/** Catalog looks for Hero Image / Layout Slider slides. Custom keeps explicit fields. */
const HERO_DESIGNS: Record<Exclude<HeroDesign, "custom">, {
  layout: NonNullable<WidgetPropsMap["hero_image"]["layout"]>;
  mask: NonNullable<WidgetPropsMap["hero_image"]["mask"]>;
  media_inset: NonNullable<WidgetPropsMap["hero_image"]["media_inset"]>;
  panel_tone: NonNullable<WidgetPropsMap["hero_image"]["panel_tone"]>;
}> = {
  classic: {layout: "split", mask: "none", media_inset: "none", panel_tone: "inherit"},
  rounded_panel: {layout: "split", mask: "rounded", media_inset: "md", panel_tone: "light"},
  oval_panel: {layout: "split", mask: "oval", media_inset: "md", panel_tone: "light"},
  circle_panel: {layout: "split", mask: "circle", media_inset: "lg", panel_tone: "mist"},
  diagonal_panel: {layout: "split", mask: "diagonal", media_inset: "none", panel_tone: "light"},
  circle_dark: {layout: "split", mask: "circle", media_inset: "lg", panel_tone: "dark"},
  rounded_dark: {layout: "split", mask: "rounded", media_inset: "md", panel_tone: "dark"},
  overlay_circle: {layout: "overlay", mask: "circle", media_inset: "lg", panel_tone: "dark"},
};
const INSET_PAD = {none: 0, sm: 2, md: 3.5, lg: 5} as const;
const SHAPED_MASKS = new Set(["circle", "oval", "rounded", "soft"]);
/** Approved custom colours are stored as #rrggbb and pass straight through. */
const customColour = (value: unknown): string | undefined =>
  typeof value === "string" && HEX_COLOUR.test(value) ? value : undefined;
/** Pick white or the dark brand ink for readable text on a custom panel colour. */
function readableText(hex: string) {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance <= 0.183 ? "#ffffff" : luminance < 0.26 ? "#000000" : "#172536";
}

export function decorativeStyle(style:LayoutStyle={}) {
  const background=(theme:Theme)=>customColour(style.background) ?? ({none:'transparent',paper:theme.palette.background.paper,mist:theme.palette.action.hover,navy:theme.palette.primary.dark,blue:uogColors.blue,gold:theme.palette.secondary.main,blue_gradient:`linear-gradient(120deg,${uogColors.blue},${uogColors.sky})`,navy_gradient:`linear-gradient(120deg,${theme.palette.primary.dark},${theme.palette.primary.main})`})[style.background??'none'];
  const height={natural:"auto",compact:200,medium:360,tall:520}[style.image_height??"natural"];
  return {
    height:style.height ? style.height+"px" : undefined,
    overflow:style.height ? "auto" : undefined,
    minHeight:style.min_height !== undefined ? style.min_height+"px" : undefined,
    mt:style.margin_top ? {none:0,sm:1,md:2,lg:4,xl:8}[style.margin_top] : undefined,
    mb:style.margin_bottom ? {none:0,sm:1,md:2,lg:4,xl:8}[style.margin_bottom] : undefined,
    ...(style.content_width?contentWidthStyle(style.content_width):{}),
    p:{none:0,sm:1.5,md:3,lg:5,xl:8}[style.padding??"none"],
    color:(theme:Theme)=>customColour(style.text_color) ?? ({default:"inherit",brand:theme.palette.primary.dark,inverse:"#ffffff",muted:theme.palette.text.secondary})[style.text_color??"default"],
    ...(style.background ? {background} : {}),
    borderRadius:{none:0,sm:1,md:2,lg:4,pill:12}[style.radius??"none"],
    border:style.border && style.border!=="none"?"1px solid":undefined,
    borderColor:style.border==="brand"?"primary.main":"divider",
    boxShadow:{none:0,sm:1,md:3,lg:6}[style.shadow??"none"],
    ...(style.text_size ? {"& h2,& h3,& h4":{fontSize:sizes[style.text_size],lineHeight:1.15}} : {}),
    ...(style.image_fit || style.image_height || style.image_position ? {
      "& picture":{display:"block"},
      "& img":{display:"block",width:"100%",height,objectFit:style.image_fit==="contain"?"contain":"cover",objectPosition:style.image_position??"center"},
    } : {}),
  };
}

export function PresentationLink({href,label,variant="text",inverse=false,showArrow=false,textColor}:{href:string;label:string;variant?:"text"|"solid"|"outline";inverse?:boolean;showArrow?:boolean;textColor?:LayoutStyle["text_color"]}) {
  const safe=safeWidgetHref(href);
  if(!safe)return <Typography component="span">{label}</Typography>;
  return <Button component="a" href={safe} variant={variant==="solid"?"contained":variant==="outline"?"outlined":"text"} endIcon={showArrow?<ArrowOutwardRounded sx={{fontSize:18}}/>:undefined}
    sx={{...(inverse?{bgcolor:variant==="solid"?"white":"transparent",color:variant==="solid"?"primary.dark":"white",borderColor:"white","&:hover":{color:variant==="solid"?"primary.dark":"white",bgcolor:variant==="solid"?"grey.100":"rgba(255,255,255,.12)",borderColor:"white"}}:{}),...(textColor&&textColor!=="default"?{color:"inherit","&:hover":{color:"inherit"}}:{}),minHeight:44,maxWidth:"100%",overflowWrap:"anywhere",textAlign:"inherit","&:focus-visible":{outline:"3px solid currentColor",outlineOffset:3}}}>{label}</Button>;
}

// Calls to action lift and nudge their arrow on hover, as in the Events and Who's Who heroes.
const HERO_ACTION_MOTION={
  "@media (prefers-reduced-motion: no-preference)":{
    "& a":{transition:"transform .25s ease, box-shadow .25s ease"},
    "& a .MuiButton-endIcon":{transition:"transform .25s ease"},
    "@media (hover:hover) and (pointer:fine)":{
      "& a:hover":{transform:"translateY(-2px)",boxShadow:"0 10px 24px rgba(0,22,52,.22)"},
      "& a:hover .MuiButton-endIcon":{transform:"translate(3px,-3px)"},
    },
  },
} as const;

// Catalogue media stays outside the document until the server approves the binding.
/** Follow nested slide selection on the builder canvas without changing the saved layout. */
export const HeroSlidePreview = createContext<string | undefined>(undefined);
export const HeroPreviewMedia = createContext<ReadonlyMap<string, ReactNode>>(new Map());

function heroFrameHeight(size: WidgetPropsMap["hero_image"]["height"], narrow: boolean) {
  const token = size ?? "medium";
  return narrow
    ? {compact:600, medium:640, tall:720, screen:"max(640px, 85svh)"}[token]
    : {compact:320, medium:480, tall:640, screen:"min(800px,85vh)"}[token];
}

export function HeroView({props,siteId,width,demoteH1=false,nodeId}:{nodeId?:string;props:WidgetPropsMap["hero_image"];siteId:number|null;width:number;demoteH1?:boolean}) {
  const previewMedia = useContext(HeroPreviewMedia).get(nodeId ?? "");
  // Start closed so chip icons pulse for attention; visitors expand a card when ready.
  const [openCards,setOpenCards]=useState<Set<string>>(()=>new Set());
  const cardScope=useId();
  const root=useRef<HTMLDivElement>(null);
  const [available,setAvailable]=useState(width);
  useLayoutEffect(()=>{
    if(!root.current || typeof ResizeObserver==="undefined")return;
    const element=root.current;
    const measure=()=>setAvailable(element.clientWidth || width);
    measure();
    const observer=new ResizeObserver(measure);observer.observe(element);
    return ()=>observer.disconnect();
  },[width,props.layout]);
  const hasCards=Boolean(props.items?.length);
  const recipe=props.design && props.design!=="custom" ? HERO_DESIGNS[props.design] : undefined;
  const mode=hasCards?"overlay":recipe?.layout??props.layout??"stacked";
  const mask=recipe?.mask??props.mask??"none";
  const shaped=SHAPED_MASKS.has(mask);
  const inset=recipe?.media_inset??props.media_inset??(shaped?"md":"none");
  const split=mode==="split" || mode==="split_reverse" || (mode==="overlay" && shaped);
  const overlay=mode==="overlay" && !shaped;
  const wide=available>=(hasCards?1100:768);
  const height=heroFrameHeight(props.height, available < 768);
  const imageAnimation=props.image_animation??"none";
  const plainHero = !Object.entries(props).some(([key, value]) =>
    value !== undefined && !["title", "text", "alt", "asset_id"].includes(key));
  if (plainHero) return <>
    <BlockView block={{type:"image",ref:`sites/${siteId}/assets/${props.asset_id}`,alt:props.alt}} siteId={siteId}/>
    <Typography variant="h2">{props.title}</Typography>
    {props.text?<Typography>{props.text}</Typography>:null}
  </>;
  const ratio=props.media_ratio??50;
  // The Page title owns the H1 when it is visible, so a hero that requests H1
  // is demoted to H2 instead of publishing a second main heading.
  const headingComponent=props.heading_level===3?"h3":props.heading_level===4?"h4":props.heading_level===1&&!demoteH1?"h1":"h2";
  const stackedRows = available < 768 ? "280px minmax(0,1fr)" : "45% minmax(0,1fr)";
  const pattern=props.pattern??(split?"heritage":"none");
  const tone=recipe?.panel_tone??props.panel_tone??"inherit";
  const toneHex=hasCards && overlay ? undefined : customColour(tone);
  const toneText=toneHex?readableText(toneHex):undefined;
  const panelBackground={background:(theme:Theme)=>tone==="brand_gradient"?`linear-gradient(135deg,${theme.palette.primary.main},${theme.palette.primary.dark})`:tone==="dark_gradient"?"linear-gradient(135deg,#173B1B,#111827)":undefined,bgcolor:toneHex ?? (tone==="mist"?"#edf3f7":tone==="gold"?"#f8edce":tone==="brand"?"primary.dark":tone==="dark"?"#111827":tone==="light"?"background.paper":undefined)};
  const heritagePattern="url(\"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><path d="M8 0v24h32v16H24v32H0M56 0v16h24v32h16M96 72H64V56H48v32h40v8M8 40h8v16H8" fill="none" stroke="#76a6bd" stroke-width="9"/></svg>')+"\")";
  const inverse=(overlay && (hasCards || tone==="inherit"))||["brand","dark","brand_gradient","dark_gradient"].includes(String(tone))||toneText==="#ffffff";
  const curved=mask==="curve"&&wide&&split;
  const curve=mode==="split_reverse"?"ellipse(98% 100% at 100% 50%)":"ellipse(98% 100% at 0% 50%)";
  const diagonalClip=mode==="split_reverse"?"polygon(16% 0,100% 0,100% 100%,0 100%)":"polygon(0 0,100% 0,84% 100%,0 100%)";
  const shapeClip=mask==="circle"?"circle(50% at 50% 50%)":mask==="oval"?"ellipse(48% 46% at 50% 50%)":mask==="diagonal"?diagonalClip:undefined;
  const edge=props.curve_border??"none",edgeWidth=props.curve_border_width??8;
  const patterns:Record<string,string>={dots:"radial-gradient(currentColor 1.5px,transparent 1.5px)",diagonal:"repeating-linear-gradient(135deg,currentColor 0 1px,transparent 1px 18px)",waves:"repeating-radial-gradient(ellipse at 0 0,transparent 0 15px,currentColor 16px 17px,transparent 18px 32px)",diamonds:"repeating-linear-gradient(45deg,currentColor 0 1px,transparent 1px 28px),repeating-linear-gradient(-45deg,currentColor 0 1px,transparent 1px 28px)"};
  const patternImage=patterns[pattern]??(pattern==="heritage"?heritagePattern:"linear-gradient(currentColor 1px,transparent 1px),linear-gradient(90deg,currentColor 1px,transparent 1px)");
  const kenBurns=imageAnimation==="zoom_in"||imageAnimation==="zoom_out";
  const hoverZoom=imageAnimation==="hover";
  const mediaFill=<Box data-hero-animation={imageAnimation} data-hero-mask={mask} sx={{minWidth:0,minHeight:0,height:"100%",position:"relative",
    order:mode==="split_reverse" && wide?2:0,
    clipPath:curved?curve:mask==="diagonal"?diagonalClip:undefined,
    bgcolor:customColour(edge) ?? (edge==="white"?"white":edge==="gold"?"#FBD632":"primary.main"),
    ...(curved&&edge!=="none"?{"& > *":{clipPath:curve,transform:`translateX(${mode==="split_reverse"?edgeWidth:-edgeWidth}px)`}}:{}),
    borderRadius:mask==="rounded"?4:mask==="soft"?8:0,overflow:"hidden",
    "@keyframes heroZoomIn":{from:{transform:"scale(1)"},to:{transform:"scale(1.12)"}},
    "@keyframes heroZoomOut":{from:{transform:"scale(1.12)"},to:{transform:"scale(1)"}},
    "& > *":{...(curved&&edge!=="none"?{clipPath:curve,transform:`translateX(${mode==="split_reverse"?edgeWidth:-edgeWidth}px)`}:{}),position:"absolute",inset:0,width:"100%",height:"100%"},"& figure,& picture":{display:"block",m:0,height:"100%",width:"100%"},"& img":{
      display:"block",width:"100%",height:"100%",maxHeight:"none",objectFit:"cover",objectPosition:props.image_position??"center",
      transformOrigin:"center center",
      ...(kenBurns?{transform:imageAnimation==="zoom_out"?"scale(1.12)":"scale(1)","@media (prefers-reduced-motion: no-preference)":{animation:`${imageAnimation==="zoom_in"?"heroZoomIn":"heroZoomOut"} 18s ease-in-out infinite alternate`},"@media (prefers-reduced-motion: reduce)":{animation:"none",transform:"none"}}:{}),
      ...(hoverZoom?{transition:"transform 240ms ease",transform:"scale(1)","@media (prefers-reduced-motion: reduce)":{transition:"none"}}:{}),
    },
    ...(hoverZoom?{"@media (hover:hover) and (pointer:fine)":{"&:hover img":{transform:"scale(1.045)"}},"&:focus-within img":{transform:"scale(1.045)"},"@media (prefers-reduced-motion: reduce)":{"&:hover img,&:focus-within img":{transform:"none"}}}:{}),
  }}>{siteId===null?previewMedia ?? <Box role="img" aria-label="Site image preview placeholder" sx={{minHeight:280,height:'100%',display:'grid',alignContent:'center',justifyItems:'center',gap:2,p:3,background:'linear-gradient(135deg,#dce9ee,#b4ced9)',color:'#153951'}}><LandscapeOutlined sx={{fontSize:100,opacity:.5}}/><Typography>{props.alt}</Typography></Box>:<BlockView block={{type:"image",ref:`sites/${siteId}/assets/${props.asset_id}`,alt:props.alt}} siteId={siteId}/>}</Box>;
  const media=shaped||inset!=="none"?<Box data-hero-mask={mask} sx={{minWidth:0,minHeight:0,height:"100%",position:"relative",order:mode==="split_reverse" && wide?2:0,display:"grid",placeItems:"center",p:INSET_PAD[inset],bgcolor:"transparent"}}>
    <Box sx={{position:"relative",width:mask==="circle"||mask==="oval"?"min(92%, 420px)":"100%",height:mask==="circle"?"min(92%, 420px)":mask==="oval"?"min(100%, 460px)":"100%",maxHeight:"100%",aspectRatio:mask==="circle"?"1 / 1":mask==="oval"?"4 / 5":undefined,overflow:"hidden",clipPath:shapeClip,borderRadius:mask==="rounded"?4:mask==="soft"?8:mask==="circle"?"50%":mask==="oval"?"50%":0,boxShadow:shaped?3:0}}>
      {mediaFill}
    </Box>
  </Box>:mediaFill;
  const alignment = hasCards ? "center" : props.text_align ?? "left";
  const card=(item:HeroCard)=>{
    const open=openCards.has(item.id);
    const ChipIcon=heroChipIcons[item.chip_icon??"plus"]??AddRounded;
    const chipStyle=item.chip_style??"icon_title";
    const showTitle=!open && chipStyle==="icon_title";
    return <Box key={item.id} data-hero-chip-style={chipStyle} data-hero-chip-icon={item.chip_icon??"plus"} data-hero-chip-attention={open?"off":"pulse"} sx={{position:"relative",minWidth:0,alignSelf:"center"}}>
      <Button
        type="button"
        aria-label={`${open?"Hide":"Show"} ${item.title}`}
        aria-expanded={open}
        aria-controls={open?`${cardScope}-${item.id}`:undefined}
        onClick={()=>setOpenCards(current=>{const next=new Set(current);if(next.has(item.id))next.delete(item.id);else next.add(item.id);return next;})}
        startIcon={open?<CloseRounded/>:<ChipIcon/>}
        sx={{
          position:open?"absolute":"relative",
          right:open?8:undefined,
          top:open?8:undefined,
          zIndex:2,
          minWidth:44,
          minHeight:44,
          px:showTitle?1.5:0,
          bgcolor:"background.paper",
          color:"text.primary",
          borderRadius:showTitle?999:6,
          boxShadow:3,
          textTransform:"none",
          fontWeight:700,
          letterSpacing:0.2,
          transition:"transform 220ms ease, box-shadow 220ms ease, border-radius 220ms ease",
          "& .MuiButton-startIcon":{mr:showTitle?1:0,ml:0},
          // Soft pulse draws attention to closed info chips without fighting open cards.
          "@keyframes heroChipPulse":{
            "0%,100%":{transform:"scale(1)",boxShadow:"0 3px 10px rgba(16,42,67,.18)"},
            "50%":{transform:"scale(1.06)",boxShadow:"0 8px 22px rgba(16,42,67,.28)"},
          },
          "@keyframes heroChipIconNudge":{
            "0%,100%":{transform:"translateY(0)"},
            "50%":{transform:"translateY(-2px)"},
          },
          ...(!open?{
            "@media (prefers-reduced-motion: no-preference)":{
              animation:"heroChipPulse 2.4s ease-in-out infinite",
              "& .MuiButton-startIcon":{
                mr:showTitle?1:0,
                ml:0,
                animation:"heroChipIconNudge 1.6s ease-in-out infinite",
              },
            },
          }:{}),
          "&:hover":{bgcolor:"grey.50",boxShadow:5,animation:"none","& .MuiButton-startIcon":{animation:"none"}},
          "@media (hover:hover) and (pointer:fine) and (prefers-reduced-motion: no-preference)":{
            "&:hover":{transform:open?"scale(1.04)":"translateY(-2px)",animation:"none"},
          },
          "@media (prefers-reduced-motion: reduce)":{transition:"none",animation:"none","& .MuiButton-startIcon":{animation:"none"}},
          "&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:3,animation:"none"},
        }}
      >{showTitle?item.title:null}</Button>
      {open?<Box
        component="article"
        id={`${cardScope}-${item.id}`}
        data-hero-info-card={item.id}
        sx={{
          bgcolor:"background.paper",
          color:"text.primary",
          borderRadius:2.5,
          overflow:"hidden",
          boxShadow:6,
          minWidth:0,
          textAlign:"left",
          transformOrigin:"top right",
          "@keyframes heroCardIn":{
            from:{opacity:0,transform:"translateY(14px) scale(.96)"},
            to:{opacity:1,transform:"translateY(0) scale(1)"},
          },
          "@media (prefers-reduced-motion: no-preference)":{
            animation:"heroCardIn 320ms cubic-bezier(.22,1,.36,1)",
          },
        }}
      >
        <Box sx={{height:{xs:160,md:180},position:"relative","& figure,& picture":{m:0,height:"100%",display:"block"},"& img":{display:"block",width:"100%",height:"100%",objectFit:"cover"}}}>
          {siteId===null?<Box role="img" aria-label={item.alt} sx={{height:"100%",bgcolor:"action.hover"}}/>:<BlockView block={{type:"image",ref:`sites/${siteId}/assets/${item.asset_id}`,alt:item.alt}} siteId={siteId}/>}
        </Box>
        <Box sx={{p:2.5,display:"grid",gap:1.5}}>
          {item.eyebrow?<Typography variant="body2" color="primary.main" fontWeight={600}>{item.eyebrow}</Typography>:null}
          <Typography component="h3" variant="h5" fontWeight={700}>{item.title}</Typography>
          <Typography sx={{lineHeight:1.6,overflowWrap:"anywhere"}}>{item.text}</Typography>
          <Box><PresentationLink href={item.href} label={item.label} showArrow/></Box>
        </Box>
      </Box>:null}
    </Box>;
  };
  return <Box ref={root} data-hero-frame data-hero-height={props.height??"medium"} data-hero-animation={imageAnimation} data-hero-design={props.design??"custom"} data-hero-mask={mask} sx={{...(split||shaped?panelBackground:{}),position:"relative",display:"grid",height,
    // Let stacked information cards flow with the page outside fixed slider frames.
    ...(hasCards && !wide ? {
      '&:not([aria-roledescription="slide"] *)': {height:"auto",minHeight:height,gridTemplateRows:"max-content",pb:8},
    } : {}),
    gridTemplateRows:overlay||split&&wide?"minmax(0,1fr)":stackedRows,gridTemplateColumns:split&&wide?`minmax(0,${mode==="split_reverse"?100-ratio:ratio}fr) minmax(0,${mode==="split_reverse"?ratio:100-ratio}fr)`:"minmax(0,1fr)",isolation:"isolate",overflow:"hidden"}}>
    {overlay?<Box sx={{position:"absolute",inset:0}}>{media}</Box>:media}
    {overlay?<Box aria-hidden="true" sx={{position:"absolute",inset:0,background:"linear-gradient(90deg,rgba(0,25,50,.88),rgba(0,25,50,.64))"}}/>:null}
      {overlay && !hasCards && tone !== "inherit" && <Box aria-hidden sx={{...panelBackground,position:"absolute",inset:0,opacity:.92}}/>}
    <Box tabIndex={0} role="region" aria-label="Slide text and actions" sx={{"&:focus-visible":{outline:"3px solid",outlineColor:"secondary.main",outlineOffset:-4},position:"relative",zIndex:1,display:"flex",flexDirection:"column",justifyContent:"safe center",gap:3,p:{xs:3,md:5},pb:{xs:3,md:8},overflowY:"auto",textAlign:props.text_align??"left",color:toneText ?? (inverse?"white":["light","mist","gold"].includes(tone)?"#172536":"inherit"),...(split||overlay?{}:panelBackground),minWidth:0,minHeight:0}}>
      {pattern!=="none"?<Box aria-hidden="true" data-hero-pattern={pattern} sx={{position:"absolute",inset:0,pointerEvents:"none",backgroundImage:patternImage,backgroundSize:pattern==="grid"?"36px 36px":pattern==="dots"?"20px 20px":"88px 88px",opacity:pattern==="heritage"?.22:.075,maskImage:"linear-gradient(110deg,transparent 10%,black 100%)",zIndex:-1}}/>:null}
      {hasCards&&props.cards_label?<Typography sx={{alignSelf:"flex-start",bgcolor:"white",color:"#172536",px:2,py:1,fontWeight:700}}>{props.cards_label}</Typography>:null}
      <Box sx={hasCards?{display:"grid",gridTemplateColumns:wide?"minmax(0,1fr) minmax(0,1.3fr) minmax(0,1fr)":"minmax(0,1fr)",gap:3,alignItems:"center",width:"100%"}:undefined}>
      {hasCards&&wide?card(props.items![0]!):null}
      <Box sx={{display:"grid",gap:3,minWidth:0,textAlign:alignment,justifyItems:alignment==="right"?"end":alignment==="center"?"center":"start"}}>
      <Typography data-hero-title="" component={headingComponent} sx={{fontSize:props.heading_size?sizes[props.heading_size]:"clamp(1.75rem,4cqi,3.5rem)",fontWeight:{regular:400,medium:500,bold:700,heavy:800}[props.heading_weight??"bold"],color:customColour(props.heading_color) ?? (props.heading_color==="white"?"white":props.heading_color==="gold"?"#FBD632":props.heading_color==="brand"?"primary.main":props.heading_color==="dark"?"#172536":"inherit"),textTransform:props.heading_case==="uppercase"?"uppercase":"none",lineHeight:1.12,m:0,overflowWrap:"anywhere"}}>{props.title}</Typography>
      {props.text?<Typography data-hero-text="" sx={{maxWidth:"60ch",fontSize:{sm:".95rem",md:"1.1rem",lg:"1.3rem"}[props.body_size??"md"],lineHeight:1.7}}>{props.text}</Typography>:null}
      {props.actions?.length?<Box data-hero-actions="" sx={{display:"flex",gap:1.5,flexWrap:"wrap",justifyContent:alignment==="right"?"flex-end":alignment==="center"?"center":"flex-start",...HERO_ACTION_MOTION}}>{props.actions.map((action,index)=><PresentationLink key={action.id} {...action} inverse={inverse} showArrow variant={index===0?"solid":"outline"}/>)}</Box>:null}
      </Box>
      {hasCards&&!wide?card(props.items![0]!):null}
      {hasCards&&props.items![1]?card(props.items![1]):null}
      </Box>
    </Box>
  </Box>;
}

const SLIDE_EASE="cubic-bezier(.22,1,.36,1)";
// Image motion belongs to each hero. Animate only its copy on slide changes.
const HERO_SLIDE_MOTION={
  "@keyframes heroSlideRise":{from:{opacity:0,translate:"0 22px"},to:{opacity:1,translate:"0 0"}},
  "@media (prefers-reduced-motion: no-preference)":{
    animation:"slideAppear 420ms ease-out",
    "& [data-hero-title]":{animation:`heroSlideRise .8s ${SLIDE_EASE} 120ms backwards`},
    "& [data-hero-text]":{animation:`heroSlideRise .8s ${SLIDE_EASE} 220ms backwards`},
    "& [data-hero-actions]":{animation:`heroSlideRise .8s ${SLIDE_EASE} 320ms backwards`},
    "& [data-hero-chip-style]":{animation:`heroSlideRise .8s ${SLIDE_EASE} 420ms backwards`},
  },
} as const;

function typingTarget(target:EventTarget|null){
  return target instanceof HTMLElement&&(target.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(target.tagName));
}

export function ContentCarousel({items,label="Content carousel",navigation="standard",autoplaySeconds=0,frameHeight,frameStacked=false,heroMotion=false}:{items:{id:string;content:ReactNode;thumbnail?:ReactNode}[];label?:string;navigation?:"standard"|"overlay"|"thumbnails";autoplaySeconds?:number;frameHeight?:"compact"|"medium"|"tall"|"screen";frameStacked?:boolean;heroMotion?:boolean}) {
  const [selected,setSelected]=useState(0),[paused,setPaused]=useState(false),[hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),[hidden,setHidden]=useState(false);
  // Match server markup during hydration, then apply the browser preference.
  const reducedMotion=useMediaQuery("(prefers-reduced-motion: reduce)");
  const panelId=useId();
  const carouselRoot=useRef<HTMLDivElement>(null);const [frameWidth,setFrameWidth]=useState(1024);
  useLayoutEffect(()=>{const root=carouselRoot.current;if(!root)return;const measure=()=>setFrameWidth(root.clientWidth||1024);measure();const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(measure):null;observer?.observe(root);return()=>observer?.disconnect();},[]);
  const fixedHeight=frameHeight ? heroFrameHeight(frameHeight, frameStacked && frameWidth < 768) : undefined;
  const identity=items.map(item=>item.id).join("|");
  useEffect(()=>{setSelected(0);},[identity]);
  useEffect(()=>{const change=()=>setHidden(document.hidden);change();document.addEventListener("visibilitychange",change);return()=>document.removeEventListener("visibilitychange",change);},[]);
  const interval=[5,8,10].includes(autoplaySeconds)?autoplaySeconds:0;
  const editingSlide = useContext(HeroSlidePreview);
  const previewIndex = heroMotion && editingSlide ? items.findIndex(item => item.id === editingSlide) : -1;
  useEffect(() => { if (previewIndex >= 0) setSelected(previewIndex); }, [previewIndex, identity]);
  const running=previewIndex < 0 && interval>0&&items.length>1&&!paused&&!hovered&&!focused&&!hidden&&!reducedMotion;
  const position=previewIndex >= 0 ? previewIndex : Math.min(selected,Math.max(0,items.length-1));
  // Restart the countdown on every slide change so manual navigation gets a full interval.
  useEffect(()=>{if(!running)return;const timer=setTimeout(()=>setSelected(index=>(index+1)%items.length),interval*1000);return()=>clearTimeout(timer);},[running,interval,items.length,position]);
  const swipeStart=useRef<number|null>(null);
  const go=(delta:number)=>setSelected(current=>{const index=Math.min(current,items.length-1)+delta;return interval?(index+items.length)%items.length:Math.max(0,Math.min(items.length-1,index));});
  if(!items.length)return <Typography role="status">No slides are available.</Typography>;
  const overlay=navigation==="overlay" && (!heroMotion || (frameWidth >= 768 && items.length * 52 + 150 <= frameWidth));
  const controlStyle={minWidth:44,minHeight:44,color:overlay?"white":undefined,borderColor:overlay?"rgba(255,255,255,.65)":undefined,"&:focus-visible":{outline:"3px solid currentColor",outlineOffset:2}};
  const heroHandlers=heroMotion&&previewIndex<0&&items.length>1?{
    onKeyDown:(event:ReactKeyboardEvent<HTMLElement>)=>{if(typingTarget(event.target)||event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==="ArrowLeft"){event.preventDefault();go(-1);}else if(event.key==="ArrowRight"){event.preventDefault();go(1);}},
    onPointerDown:(event:ReactPointerEvent<HTMLElement>)=>{swipeStart.current=event.pointerType==="mouse"?null:event.clientX;},
    onPointerUp:(event:ReactPointerEvent<HTMLElement>)=>{const start=swipeStart.current;swipeStart.current=null;if(start==null)return;const dx=event.clientX-start;if(Math.abs(dx)>50)go(dx<0?1:-1);},
    onPointerCancel:()=>{swipeStart.current=null;},
  }:{};
  const pointerLight=heroMotion&&!reducedMotion?{
    onPointerMove:(event:ReactPointerEvent<HTMLElement>)=>{if(event.pointerType!=="mouse")return;const box=event.currentTarget.getBoundingClientRect();event.currentTarget.style.setProperty("--mx",`${event.clientX-box.left}px`);event.currentTarget.style.setProperty("--my",`${event.clientY-box.top}px`);},
  }:{};
  return <Box ref={carouselRoot} component="section" aria-label={label} aria-roledescription="carousel" {...heroHandlers} onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false);}} sx={{display:"grid",gap:2,minWidth:0,position:"relative"}}>
    <Box key={items[position]!.id} tabIndex={fixedHeight?0:undefined} {...pointerLight} sx={{height:fixedHeight,minHeight:0,overflowY:fixedHeight?"auto":undefined,overflowX:"hidden","& > *":fixedHeight?{minHeight:"100%"}:undefined,"@keyframes slideAppear":{from:{opacity:.4},to:{opacity:1}},"@media (prefers-reduced-motion: no-preference)":{animation:"slideAppear 220ms ease-out"},
      ...(heroMotion?{...HERO_SLIDE_MOTION,position:"relative",touchAction:"pan-y","&:hover > [data-carousel-light]":{opacity:1}}:{})}} id={panelId} role="group" aria-roledescription="slide" aria-label={`${position+1} of ${items.length}`}>{items[position]!.content}
      {heroMotion&&!reducedMotion?<Box aria-hidden="true" data-carousel-light="" sx={{position:"absolute",inset:0,minHeight:0,pointerEvents:"none",zIndex:2,opacity:0,transition:"opacity .4s ease",mixBlendMode:"soft-light",background:"radial-gradient(420px circle at var(--mx,50%) var(--my,40%),rgba(255,255,255,.45),transparent 65%)"}}/>:null}
    </Box>
    {heroMotion&&previewIndex<0&&interval>0&&items.length>1&&!reducedMotion?<Box aria-hidden="true" data-carousel-progress="" sx={{height:3,borderRadius:2,overflow:"hidden",bgcolor:"action.hover",mt:-1}}>
      <Box key={`${position}-${running}`} sx={{height:"100%",bgcolor:"secondary.main",transformOrigin:"left center",transform:"scaleX(0)","@keyframes heroSlideProgress":{from:{transform:"scaleX(0)"},to:{transform:"scaleX(1)"}},...(running?{animation:`heroSlideProgress ${interval}s linear forwards`}:{})}}/>
    </Box>:null}
    {items.length>1 && previewIndex < 0?<Box sx={{display:"flex",gap:1,alignItems:"center",justifyContent:"center",flexWrap:"wrap",order:navigation==="thumbnails"?-1:undefined,...(overlay?{position:{xs:"static",md:"absolute"},bottom:12,right:12,left:{xs:12,md:"auto"},zIndex:2,bgcolor:"rgba(0,25,50,.78)",color:"white",p:0.5,borderRadius:8}:{} )}}>
      <Button type="button" variant="text" aria-controls={panelId} disabled={!interval&&position===0} onClick={()=>go(-1)} sx={controlStyle} aria-label="Previous slide"><ArrowBackRounded/></Button>
      <Box sx={{display:"flex",gap:1,flexWrap:"wrap",justifyContent:"center"}}>{items.map((item,index)=><Button key={item.id} type="button" aria-label={`Go to slide ${index+1}`} aria-current={position===index?"true":undefined} aria-controls={panelId} onClick={()=>{setSelected(index);setPaused(true);}} sx={{...controlStyle,minWidth:navigation==="thumbnails"?64:44,p:navigation==="thumbnails"?0.5:0,border:navigation==="thumbnails"?2:0,borderColor:position===index?"primary.main":"transparent",borderRadius:navigation==="thumbnails"?2:8}}>
       {navigation==="thumbnails"&&item.thumbnail?<Box aria-hidden sx={{width:56,height:56,overflow:"hidden","& picture":{display:"block",height:"100%"},"& img":{width:"100%",height:56,objectFit:"contain"}}}>{item.thumbnail}</Box>:<Box aria-hidden sx={{width:position===index?22:9,height:9,borderRadius:8,bgcolor:overlay?"white":position===index?"primary.main":"action.disabled",opacity:position===index?1:.55}}/>}
      </Button>)}</Box>
      <Typography sx={{position:"absolute",width:"1px",height:"1px",p:0,m:-1,overflow:"hidden",clipPath:"inset(50%)",whiteSpace:"nowrap"}} aria-live={running?"off":"polite"} aria-atomic="true">{position+1} of {items.length}</Typography>
      <Button type="button" variant="text" aria-controls={panelId} disabled={!interval&&position===items.length-1} onClick={()=>go(1)} sx={controlStyle} aria-label="Next slide"><ArrowForwardRounded/></Button>
      {interval>0?<Button type="button" aria-label={paused?"Play carousel":"Pause carousel"} disabled={reducedMotion} onClick={()=>setPaused(!paused)} sx={{...controlStyle,position:"absolute",width:"1px",height:"1px",minWidth:0,minHeight:0,p:0,m:-1,overflow:"hidden",clipPath:"inset(50%)","&:focus-visible":{position:"relative",width:44,height:44,m:0,clipPath:"none",outline:"3px solid currentColor"}}}>{paused?<PlayArrowRounded/>:<PauseRounded/>}</Button>:null}
    </Box>:null}
  </Box>;
}
