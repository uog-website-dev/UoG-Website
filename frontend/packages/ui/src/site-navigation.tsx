"use client";
import {MAX_MENU_DEPTH} from "@uog/types";

/** Shared host-scoped navigation for public output and authenticated previews. */
import {useEffect,useId,useRef,useState} from "react";
import type {KeyboardEvent as ReactKeyboardEvent,ReactNode} from "react";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import MenuIcon from "@mui/icons-material/Menu";
import CloseIcon from "@mui/icons-material/Close";
import {PUBLIC_CHROME_MAX_WIDTH} from "./page-width";

export type MenuPresentation = "links" | "featured" | "cta";
export interface PublicMenuNode {
  label:string;
  href:string;
  children?:PublicMenuNode[];
  unavailable?:boolean;
  column?:boolean;
  description?:string;
  image?:string;
  presentation?:MenuPresentation|string;
  menu?:string;
}
const HOVER_OPEN_MS=160;
const HOVER_CLOSE_MS=220;
const SAFE_PATH=/^\/(?!\/)(?!\\)[A-Za-z0-9\-._~%!$&'()*+,;=:@/?#]*$/;
const MEGA_COLUMN_WIDTH=220;
const MEGA_FEATURED_WIDTH=260;
const MEGA_PANEL_PAD=48;
const PRESENTATIONS = new Set(["links", "featured", "cta"]);
const PUBLIC_MEDIA=/^\/api\/v1\/site-context\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?(\?variant=(display|thumbnail))?$/i;

export function safeMenuHref(value:string):string|null {
 if(typeof value!=="string")return null;
 const href=value.trim();
 if(!href||/[\u0000-\u0020\u007f\\]/.test(href)||/%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|25)/i.test(href)||/%(?![0-9a-f]{2})/i.test(href))return null;
 if(/^#[a-z][a-z0-9-]{0,63}$/.test(href))return href;
 if(href.startsWith("/"))return SAFE_PATH.test(href)?href:null;
 try {const url=new URL(href);return !url.username&&!url.password&&["http:","https:"].includes(url.protocol)?url.toString():null;}catch{return null;}
}

const MAILTO=/^mailto:[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/;

/** Widget links: the menu policy plus a plain mailto: address, which the layout schema permits. */
export function safeWidgetHref(value:string):string|null {
 if(typeof value!=="string")return null;
 const href=value.trim();
 if(href.length<=320&&MAILTO.test(href))return href;
 return safeMenuHref(href);
}

/** Allow only public site-context media paths or absolute http(s) image URLs. */
export function safeMenuImage(value:string):string|null {
 if(typeof value!=="string")return null;
 const src=value.trim();
 if(!src||/[\u0000-\u001f\u007f]/.test(src))return null;
 if(PUBLIC_MEDIA.test(src))return src.endsWith("/")||src.includes("?")?src:`${src}/`;
 if(src.startsWith("/"))return null;
 try{const url=new URL(src);return !url.username&&!url.password&&["http:","https:"].includes(url.protocol)?url.toString():null;}catch{return null;}
}

export function menusFromResponse(status:number,body:unknown):{header:PublicMenuNode[];footer:PublicMenuNode[];utility?:PublicMenuNode[];whoswho?:PublicMenuNode[]} {
 if(status<200||status>=300||!body||typeof body!=="object")return {header:[],footer:[]};
 const locations=(body as {locations?:unknown}).locations;
 const record=locations&&typeof locations==="object"?locations as Record<string,unknown>:{};
 return {...(Array.isArray(record.secondary)?{utility:normalizeNodes(record.secondary)}:{}),...(Array.isArray(record.whoswho)?{whoswho:normalizeNodes(record.whoswho)}:{}),header:normalizeNodes(record.header),footer:normalizeNodes(record.footer)};
}
function normalizeNodes(value:unknown,depth=1,budget={remaining:1000}):PublicMenuNode[] {
 if(!Array.isArray(value)||depth>MAX_MENU_DEPTH)return [];
 const nodes:PublicMenuNode[]=[];
 for(const entry of value){
  if(budget.remaining--<=0)break;
  if(!entry||typeof entry!=="object")continue;
  const row=entry as {label?:unknown;href?:unknown;children?:unknown;destination_status?:unknown;column?:unknown;description?:unknown;image?:unknown;presentation?:unknown;menu?:unknown};
  if(typeof row.label!=="string"||!row.label.trim())continue;
  const description=typeof row.description==="string"?row.description.trim():"";
  const image=typeof row.image==="string"?safeMenuImage(row.image):null;
  const presentation=typeof row.presentation==="string"&&PRESENTATIONS.has(row.presentation.trim())?row.presentation.trim() as MenuPresentation:"";
  nodes.push({
   label:row.label.trim(),
   href:typeof row.href==="string"?safeMenuHref(row.href)??"":"",
   children:normalizeNodes(row.children,depth+(row.column===true&&depth===1?0:1),budget),
   ...(description?{description}:{}),
   ...(image?{image}:{}),
   ...(presentation?{presentation}:{}),
   ...(row.column===true&&depth===1?{column:true,...(typeof row.menu==="string"?{menu:row.menu}:{})}:{}),
   ...(row.destination_status==="unavailable"?{unavailable:true}:{}),
  });
}
 return nodes;
}

function newTab(href:string, context:LinkContext) {
 return context.openLinksInNewTab || /^\/events\/?(?:[?#]|$)/.test(href);
}
interface LinkContext {currentPath:string;siteOrigin?:string;openLinksInNewTab?:boolean;onNavigate?:()=>void;}
function destination(value:string,origin?:string,path="/"):string|null {
 const safe=safeMenuHref(value);if(!safe)return null;
 if(origin&&(safe.startsWith("/")||safe.startsWith("#"))){try{return new URL(safe,new URL(path||"/",origin)).toString();}catch{return null;}}
 return safe;
}
function current(href:string,path:string,origin?:string):boolean {
 if(!path)return false;
 try {
  const base=origin??(typeof window!=="undefined"?window.location.origin:"https://invalid.local");
  const page=new URL(path,base),link=new URL(href,page);
  const clean=(value:string)=>value.replace(/\/+$/,"")||"/";
  return link.origin===page.origin&&clean(link.pathname)===clean(page.pathname)&&(!link.search||link.search===page.search)&&(!link.hash||link.hash===page.hash);
 }catch{return false;}
}
function NavigationLink({item,context,children,rootTrigger=false,rootIndex,chrome=false}:{item:PublicMenuNode;context:LinkContext;children?:ReactNode;rootTrigger?:boolean;rootIndex?:number;chrome?:boolean}){
 const href=item.unavailable?null:destination(item.href,context.siteOrigin,context.currentPath);
 if(!href)return <Box component="span" aria-disabled={item.unavailable||undefined} sx={{overflowWrap:"anywhere"}}>{children??item.label}{item.unavailable?" (unavailable)":""}</Box>;
 const active=current(href,context.currentPath,context.siteOrigin);
 // Header chrome uses a single bottom border for active/hover — never stack text-decoration underlines.
 return <Link data-nav-index={rootIndex} data-nav-trigger={rootTrigger||undefined} href={href} aria-current={active?"page":undefined} target={newTab(href,context)?"_blank":undefined} rel={newTab(href,context)?"noopener noreferrer":undefined} onClick={()=>context.onNavigate?.()} color="inherit" underline="none" sx={{display:"inline-flex",alignItems:"center",minHeight:44,maxWidth:"100%",overflowWrap:"anywhere",fontWeight:active?700:600,px:chrome?0:0.75,textDecoration:"none",...(chrome?{}:{textUnderlineOffset:"5px",textDecorationThickness:"2px","&:hover":{textDecoration:"underline"},...(active?{textDecoration:"underline"}:{})}),"&:focus-visible":{outline:"3px solid currentColor",outlineOffset:2,borderRadius:0.5}}}>{children??item.label}</Link>;
}
function MenuBranch({item,context,depth,collapsible}:{item:PublicMenuNode;context:LinkContext;depth:number;collapsible:boolean}) {
 const [expanded,setExpanded]=useState(false);
 const id=useId();
 const toggle=useRef<HTMLButtonElement|null>(null);
 const subtree=useRef<HTMLElement|null>(null);
 const children=Boolean(item.children?.length)&&depth<MAX_MENU_DEPTH-1;
 return <Box component="li" sx={{minWidth:0,overflowWrap:"anywhere"}}
  onKeyDown={event=>{if(!collapsible||!children)return;
   if(event.key==="Escape"&&expanded){event.preventDefault();event.stopPropagation();setExpanded(false);toggle.current?.focus();}
   if(event.key==="ArrowLeft"&&expanded){event.preventDefault();event.stopPropagation();setExpanded(false);toggle.current?.focus();}
  }}>
  <Box sx={{display:"flex",alignItems:"center",gap:.5,minWidth:0}}>
   <Box sx={{flex:1,minWidth:0}}>
    <NavigationLink item={item} context={context}/>
    {item.description?.trim()?<Typography variant="body2" color="text.secondary" sx={{px:.75,pb:.5,lineHeight:1.4}}>{item.description.trim()}</Typography>:null}
   </Box>
   {children&&collapsible?<IconButton ref={toggle} size="small" aria-label={`${expanded?"Hide":"Show"} ${item.label} submenu`} aria-expanded={expanded} aria-controls={expanded?id:undefined}
    onClick={()=>setExpanded(!expanded)} onKeyDown={event=>{if(event.key==="ArrowRight"){event.preventDefault();event.stopPropagation();setExpanded(true);requestAnimationFrame(()=>subtree.current?.querySelector<HTMLElement>("a[href],button")?.focus());}}}
    sx={{width:44,height:44,flexShrink:0,color:"primary.main",borderRadius:1,"&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:-3}}}>
    <ChevronRightRoundedIcon sx={{fontSize:19,transform:expanded?"rotate(90deg)":"none",transition:"transform 150ms ease","@media (prefers-reduced-motion:reduce)":{transition:"none"}}}/>
   </IconButton>:null}
  </Box>
  {children&&(!collapsible||expanded)?<Box ref={subtree} id={id} sx={collapsible?{ml:1.25,pl:1.5,mb:1,borderLeft:2,borderColor:"divider"}:undefined}>
   <MenuLinks items={item.children??[]} context={context} depth={depth+1} collapsible={collapsible}/>
  </Box>:null}
 </Box>;
}
function MenuLinks({items,context,depth=0,horizontal=false,collapsible=false}:{items:PublicMenuNode[];context:LinkContext;depth?:number;horizontal?:boolean;collapsible?:boolean}){
 if(depth>=MAX_MENU_DEPTH)return null;
 return <Box component="ul" sx={{listStyle:"none",m:0,p:0,pl:depth&&!collapsible?1:0,minWidth:0,display:horizontal?"flex":"block",flexWrap:"wrap",alignItems:"center",columnGap:3}}>
  {items.slice(0,1000).map((item,index)=><MenuBranch key={`${index}-${item.href}`} item={item} context={context} depth={depth} collapsible={collapsible}/>)}
 </Box>;
}
const OPEN_EVENT="uog:site-navigation-open";

function isMegaMenu(item:PublicMenuNode):boolean {
 const children=item.children??[];
 // Nested groups or dedicated promo columns are mega; many flat leaves also qualify.
 return children.some(child=>Boolean(child.children?.length)||resolvePresentation(child)!=="links")||children.length>=6;
}

/** Resolve column chrome. Auto never promotes a populated link group to featured. */
export function resolvePresentation(item:PublicMenuNode):MenuPresentation {
 const explicit=typeof item.presentation==="string"?item.presentation.trim():"";
 if(explicit==="featured"||explicit==="cta"||explicit==="links")return explicit;
 const hasChildren=Boolean(item.children?.length);
 // Dedicated promo leaf with media → featured card.
 if(item.image&&!hasChildren)return "featured";
 // Description + destination leaf with no children → CTA card.
 if(item.description?.trim()&&safeMenuHref(item.href)&&!hasChildren)return "cta";
 return "links";
}

function isExternalHref(href:string):boolean {
 try{const url=new URL(href,typeof window!=="undefined"?window.location.origin:"https://invalid.local");return url.protocol==="http:"||url.protocol==="https:"?(typeof window!=="undefined"?url.origin!==window.location.origin:true):false;}catch{return false;}
}

function megaColumnCount(item:PublicMenuNode):number {
 const children=item.children??[];
 const groups=children.filter(child=>Boolean(child.children?.length)||resolvePresentation(child)!=="links");
 if(groups.length||children.some(child=>resolvePresentation(child)!=="links")){
  let count=0;let openLeaf=false;
  for(const child of children){
   if(child.children?.length||resolvePresentation(child)!=="links"){count+=1;openLeaf=false;}
   else if(!openLeaf){count+=1;openLeaf=true;}
  }
  return Math.min(4,Math.max(1,count));
 }
 if(children.length>=6)return Math.min(4,Math.max(2,Math.ceil(children.length/4)));
 return 1;
}

function megaPanelWidth(item:PublicMenuNode,viewport:number):number {
 const children=item.children??[];
 const featured=children.filter(child=>resolvePresentation(child)!=="links").length;
 const columns=megaColumnCount(item);
 const linkCols=Math.max(0,columns-featured);
 const content=linkCols*MEGA_COLUMN_WIDTH+featured*MEGA_FEATURED_WIDTH+MEGA_PANEL_PAD;
 return Math.min(Math.max(content,320),PUBLIC_CHROME_MAX_WIDTH,Math.max(280,viewport-32));
}

function chunkColumns(items:PublicMenuNode[],columns=3):PublicMenuNode[][] {
 if(items.length<=columns)return items.map(item=>[item]);
 const size=Math.ceil(items.length/columns);
 const result:PublicMenuNode[][]=[];
 for(let index=0;index<items.length;index+=size)result.push(items.slice(index,index+size));
 return result;
}

/** Conventional disclosure navigation: native buttons/links, not an application menubar. */
function DropdownNavigation({items,label,context}:{items:PublicMenuNode[];label:string;context:LinkContext}) {
 const id=useId();
 const root=useRef<HTMLElement|null>(null);
 const [active,setActive]=useState<number|null>(null);
 const [left,setLeft]=useState(0);
 const [panelWidth,setPanelWidth]=useState(360);
 const [height,setHeight]=useState(640);
 const focusEdge=useRef<"first"|"last"|null>(null);
 const hoverOpened=useRef(false);
 const openTimer=useRef<number|null>(null);
 const closeTimer=useRef<number|null>(null);
 const triggerAt=(index:number)=>root.current?.querySelector<HTMLElement>(`[data-nav-index="${index}"]`);
 function clearTimers(){
  if(openTimer.current!=null){window.clearTimeout(openTimer.current);openTimer.current=null;}
  if(closeTimer.current!=null){window.clearTimeout(closeTimer.current);closeTimer.current=null;}
 }
 function activate(index:number) {
  const bounds=root.current?.getBoundingClientRect();
  const trigger=triggerAt(index)?.getBoundingClientRect();
  const item=items[index]??{label:"",href:""};
  const mega=isMegaMenu(item);
  const width=mega?megaPanelWidth(item,window.innerWidth):Math.min(360,window.innerWidth-32);
  const header=root.current?.closest("[data-site-header]") as HTMLElement|null;
  const headerBottom=header?.getBoundingClientRect().bottom??bounds?.bottom??0;
  setPanelWidth(width);
  // Align under the trigger; clamp so the panel stays in the viewport.
  setLeft(bounds&&trigger?Math.max(16-bounds.left,Math.min(trigger.left-bounds.left,Math.min(bounds.right,window.innerWidth-16)-bounds.left-width)):0);
  setHeight(Math.min(640,Math.max(180,window.innerHeight-headerBottom-16)));
  document.dispatchEvent(new CustomEvent(OPEN_EVENT,{detail:id}));
  setActive(index);
 }
 function hoverDelay(ms:number){
  if(typeof window!=="undefined"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)return 0;
  return ms;
 }
 function scheduleOpen(index:number){
  clearTimers();
  openTimer.current=window.setTimeout(()=>{hoverOpened.current=true;activate(index);},hoverDelay(HOVER_OPEN_MS));
 }
 function scheduleClose(){
  clearTimers();
  closeTimer.current=window.setTimeout(()=>{hoverOpened.current=false;setActive(null);},hoverDelay(HOVER_CLOSE_MS));
 }
 useEffect(()=>()=>clearTimers(),[]);
 useEffect(()=>{
  const outside=(event:PointerEvent)=>{
   const target=event.target as Node;
   if(root.current?.contains(target))return;
   const panel=document.querySelector(`[data-nav-panel][data-nav-owner="${id}"]`);
   if(panel?.contains(target))return;
   setActive(null);
  };
  const another=(event:Event)=>{if((event as CustomEvent<string>).detail!==id)setActive(null);};
  const resize=()=>setActive(null);
  document.addEventListener("pointerdown",outside);document.addEventListener(OPEN_EVENT,another);window.addEventListener("resize",resize);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener(OPEN_EVENT,another);window.removeEventListener("resize",resize);};
 },[id]);
 useEffect(()=>{setActive(null);},[items,context.currentPath]);
 useEffect(()=>{
  if(active===null||!focusEdge.current)return;
  const links=document.querySelectorAll<HTMLElement>(`[data-nav-panel][data-nav-owner="${id}"] a[href]`);
  const target=focusEdge.current==="last"?links[links.length-1]:links[0];focusEdge.current=null;target?.focus();
 },[active,id]);
 const panelContext={...context,onNavigate:()=>{clearTimers();setActive(null);context.onNavigate?.();}};
 function topKey(event:ReactKeyboardEvent,index:number) {
  if(event.altKey||event.ctrlKey||event.metaKey)return;
  hoverOpened.current=false;
  if(event.key==="ArrowRight"||event.key==="ArrowLeft"){
   event.preventDefault();const step=event.key==="ArrowRight"?1:-1;let next=index;
   for(let count=0;count<items.length;count++){next=(next+step+items.length)%items.length;if(triggerAt(next))break;}
   triggerAt(next)?.focus();if(active!==null){if(items[next]?.children?.length)activate(next);else setActive(null);}
  } else if((event.key==="ArrowDown"||event.key==="ArrowUp")&&items[index]?.children?.length){
   event.preventDefault();focusEdge.current=event.key==="ArrowUp"?"last":"first";
   if(active===index){
    const links=document.querySelectorAll<HTMLElement>(`[data-nav-panel][data-nav-owner="${id}"] a[href]`);
    (event.key==="ArrowUp"?links[links.length-1]:links[0])?.focus();focusEdge.current=null;
   } else activate(index);
  }
 }
 const triggerSx={
  minHeight:44,px:{lg:.75,xl:1.25},gap:.5,color:"inherit",font:"inherit",fontWeight:650,
  borderBottom:"3px solid",borderColor: "transparent" as const,
  bgcolor:"transparent","&:hover":{bgcolor:"action.hover"},
  "&:focus-visible":{outline:"3px solid",outlineColor:"secondary.main",outlineOffset:-4},
 };
 return <Box component="nav" ref={root} aria-label={label}
  onPointerLeave={event=>{if(event.pointerType==="mouse")scheduleClose();}}
  onPointerEnter={()=>{if(closeTimer.current!=null){window.clearTimeout(closeTimer.current);closeTimer.current=null;}}}
  onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null)){clearTimers();setActive(null);}}}
  onKeyDown={event=>{if(event.key==="Escape"&&active!==null){event.preventDefault();event.stopPropagation();const index=active;clearTimers();setActive(null);triggerAt(index)?.focus();}}}
  sx={{position:"relative",minWidth:0,overflowWrap:"anywhere","& [data-nav-trigger]":{minHeight:44,px:{lg:.75,xl:1.25},borderBottomWidth:3,"&:focus-visible":{outlineColor:"secondary.main",outlineOffset:-4}}}}>
  <Box component="ul" sx={{display:"flex",flexWrap:"wrap",gap:0,listStyle:"none",m:0,p:0}}>
   {items.map((item,index)=>{
    const expanded=active===index;
    const mega=isMegaMenu(item);
    const hasHref=Boolean(safeMenuHref(item.href));
    return <Box component="li" key={`${index}-${item.label}`} sx={{minWidth:0,maxWidth:"100%"}}
     onPointerEnter={event=>{if(event.pointerType==="mouse"){if(item.children?.length)scheduleOpen(index);else{clearTimers();setActive(null);}}}}>
     {item.children?.length?<>
      <Box sx={{display:"inline-flex",alignItems:"stretch",borderBottom:"3px solid",borderColor:expanded?"secondary.main":"transparent",bgcolor:expanded?"action.selected":"transparent","&:hover":{borderColor:expanded?"secondary.main":"rgba(255,255,255,.55)"}}}>
       {hasHref?(
        <NavigationLink item={item} context={panelContext} chrome>
         <Box component="span" sx={{display:"inline-flex",alignItems:"center",minHeight:44,px:{lg:.75,xl:1.25},fontWeight:650}}>{item.label}</Box>
        </NavigationLink>
       ):(
        <Box component="span" sx={{display:"inline-flex",alignItems:"center",minHeight:44,px:{lg:.75,xl:1.25},fontWeight:650}}>{item.label}</Box>
       )}
       <ButtonBase type="button" data-nav-trigger data-nav-index={index} aria-label={`${expanded?"Hide":"Show"} ${item.label} menu`} aria-expanded={expanded} aria-controls={expanded?`${id}-${index}`:undefined}
        onClick={()=>{clearTimers();if(hoverOpened.current){hoverOpened.current=false;activate(index);}else expanded?setActive(null):activate(index);}}
        onKeyDown={event=>topKey(event,index)}
        onFocus={()=>{if(active!==null&&active!==index)activate(index);}}
        sx={{...triggerSx,px:.75,borderBottom:0,minWidth:40}}>
        <ExpandMoreRoundedIcon aria-hidden sx={{fontSize:18,opacity:.85,transform:expanded?"rotate(180deg)":"none",transition:"transform 150ms ease","@media (prefers-reduced-motion: reduce)":{transition:"none"}}}/>
       </ButtonBase>
      </Box>
      {expanded?<Box id={`${id}-${index}`} data-nav-panel data-nav-owner={id} data-mega={mega||undefined} data-mega-columns={mega?megaColumnCount(item):undefined} role="region" aria-label={`${item.label} links`}
       onPointerEnter={()=>{if(closeTimer.current!=null){window.clearTimeout(closeTimer.current);closeTimer.current=null;}}}
       sx={{
        position:"absolute",top:"100%",left,width:mega?panelWidth:"max-content",minWidth:mega?undefined:220,maxWidth:"calc(100vw - 32px)",maxHeight:height,
        // Clip X always. Only Y scrolls when the panel is taller than the viewport.
        // Using overflowY:auto alone promotes overflow-x to auto (scrollbar catch).
        overflowX:"clip",overflowY:"auto",overscrollBehavior:"contain",zIndex:mega?1300:30,
        bgcolor:"background.paper",color:"text.primary",border:1,borderColor:"divider",borderTop:"3px solid",borderTopColor:"secondary.main",borderRadius:"0 0 12px 12px",
        boxShadow:"0 20px 48px rgba(0,25,50,.18),0 2px 8px rgba(0,25,50,.08)",p:{xs:2,md:2.5},boxSizing:"border-box",
        "& ul a":{display:"flex",minHeight:44,width:"100%",maxWidth:"100%",boxSizing:"border-box",fontWeight:400,px:1,py:.75,borderBottom:0,borderRadius:1,"&:hover":{bgcolor:"action.hover",color:"text.primary"}},
        "& .MuiButton-root":{width:"auto"},"& ul":{pl:0,minWidth:0},
       }}>
       <NavigationPanel item={item} context={panelContext} mega={mega}/>
      </Box>:null}
     </>:<Box onKeyDown={event=>topKey(event,index)} onFocus={()=>setActive(null)} sx={{display:"inline-flex",borderBottom:"3px solid",borderColor:"transparent","&:hover":{borderColor:"rgba(255,255,255,.55)"},"&:has([aria-current=page])":{borderColor:"secondary.main"}}}><NavigationLink item={item} context={panelContext} rootTrigger rootIndex={index} chrome/></Box>}
    </Box>;
   })}
  </Box>
 </Box>;
}

function PanelLink({item,context,withIcon=false}:{item:PublicMenuNode;context:LinkContext;withIcon?:boolean}) {
 const href=item.unavailable?null:destination(item.href,context.siteOrigin,context.currentPath);
 const external=Boolean(href&&isExternalHref(href));
 return <Box sx={{minWidth:0}}>
  <NavigationLink item={item} context={context}>
   {withIcon?(
    <Box component="span" sx={{display:"inline-flex",alignItems:"center",justifyContent:"space-between",gap:1,width:"100%",minWidth:0}}>
     <Box component="span" sx={{minWidth:0,overflowWrap:"anywhere"}}>{item.label}</Box>
     {external
      ?<NorthEastRoundedIcon aria-hidden sx={{fontSize:14,opacity:.55,flexShrink:0}}/>
      :<ArrowForwardRoundedIcon aria-hidden sx={{fontSize:16,opacity:.45,flexShrink:0}}/>}
    </Box>
   ):undefined}
  </NavigationLink>
  {item.description?.trim()?(
   <Typography variant="body2" color="text.secondary" sx={{px:1,pb:.75,lineHeight:1.45}}>{item.description.trim()}</Typography>
  ):null}
 </Box>;
}

function FeaturedCard({item,context}:{item:PublicMenuNode;context:LinkContext}) {
 const image=item.image?safeMenuImage(item.image):null;
 const href=item.unavailable?null:destination(item.href,context.siteOrigin,context.currentPath);
 const description=item.description?.trim()??"";
 return <Box component="section" data-mega-card="featured" sx={{minWidth:0,display:"flex",flexDirection:"column",gap:1.25,p:1.25,borderRadius:2,bgcolor:"action.hover",height:"100%",boxSizing:"border-box"}}>
  {image?(
   <Box sx={{position:"relative",borderRadius:1.5,overflow:"hidden",aspectRatio:"16 / 10",bgcolor:"grey.300"}}>
    <Box component="img" src={image} alt="" loading="lazy" decoding="async" sx={{display:"block",width:"100%",height:"100%",objectFit:"cover"}}/>
    <Box sx={{position:"absolute",inset:0,background:"linear-gradient(180deg,transparent 35%,rgba(0,20,40,.78) 100%)"}} aria-hidden/>
    <Typography component="p" sx={{position:"absolute",left:12,right:12,bottom:10,m:0,color:"#fff",fontWeight:800,fontSize:".72rem",letterSpacing:".08em",textTransform:"uppercase"}}>{item.label}</Typography>
   </Box>
  ):null}
  {/* With media, description is the card title; without media, label is the title and description is body copy. */}
  {image&&description?<Typography component="h3" variant="subtitle1" sx={{fontWeight:800,m:0,color:"primary.main",lineHeight:1.3}}>{description}</Typography>:null}
  {!image?<Typography component="h3" variant="subtitle1" sx={{fontWeight:800,m:0,color:"primary.main",lineHeight:1.3}}>{item.label}</Typography>:null}
  {!image&&description?<Typography variant="body2" color="text.secondary" sx={{lineHeight:1.5}}>{description}</Typography>:null}
  {href?(
   <Button component="a" href={href} target={newTab(href,context)?"_blank":undefined} rel={newTab(href,context)?"noopener noreferrer":undefined}
    onClick={()=>context.onNavigate?.()}
    variant="contained" color="primary" size="small" endIcon={<ArrowForwardRoundedIcon/>}
    sx={{alignSelf:"flex-start",mt:.5,textTransform:"none",fontWeight:700,px:1.75,borderRadius:1.5,"&:focus-visible":{outline:"3px solid",outlineColor:"secondary.main",outlineOffset:2}}}>
    Learn more
   </Button>
  ):null}
  {item.children?.length?(
   <Box component="ul" sx={{listStyle:"none",m:0,p:0,display:"flex",flexDirection:"column",gap:.25}}>
    {item.children.map((link,index)=><Box component="li" key={`${index}-${link.label}`}><PanelLink item={link} context={context} withIcon/></Box>)}
   </Box>
  ):null}
 </Box>;
}

function CtaCard({item,context}:{item:PublicMenuNode;context:LinkContext}) {
 const href=item.unavailable?null:destination(item.href,context.siteOrigin,context.currentPath);
 return <Box component="section" data-mega-card="cta" sx={{minWidth:0,display:"flex",flexDirection:"column",gap:1.25,p:2,borderRadius:2,bgcolor:"action.hover",height:"100%",boxSizing:"border-box"}}>
  <Typography component="h3" variant="subtitle1" sx={{fontWeight:800,m:0,color:"primary.main",lineHeight:1.3}}>{item.label}</Typography>
  {item.description?.trim()?<Typography variant="body2" color="text.secondary" sx={{lineHeight:1.5}}>{item.description.trim()}</Typography>:null}
  {href?(
   <Button component="a" href={href} target={newTab(href,context)?"_blank":undefined} rel={newTab(href,context)?"noopener noreferrer":undefined}
    onClick={()=>context.onNavigate?.()}
    variant="contained" color="primary" size="small" endIcon={<ArrowForwardRoundedIcon/>}
    sx={{alignSelf:"flex-start",mt:.5,textTransform:"none",fontWeight:700,px:1.75,borderRadius:1.5,"&:focus-visible":{outline:"3px solid",outlineColor:"secondary.main",outlineOffset:2}}}>
    Learn more
   </Button>
  ):null}
 </Box>;
}

function LinkColumn({heading,description,image,items,context,viewAll,showHeading=true}:{heading:string;description?:string;image?:string;items:PublicMenuNode[];context:LinkContext;viewAll?:PublicMenuNode|null;showHeading?:boolean}) {
 const thumb=image?safeMenuImage(image):null;
 return <Box component="section" data-mega-card="links" sx={{minWidth:0}}>
  {showHeading?(
   <Typography component="h3" variant="overline" sx={{display:"block",fontWeight:800,letterSpacing:".06em",mb:.75,pb:1,borderBottom:1,borderColor:"divider",color:"primary.main",fontSize:".75rem"}}>{heading}</Typography>
  ):<Typography component="h3" sx={{position:"absolute",width:"1px",height:"1px",padding:0,margin:-1,overflow:"hidden",clip:"rect(0,0,0,0)",whiteSpace:"nowrap",border:0}}>{heading}</Typography>}
  {thumb?<Box component="img" src={thumb} alt="" loading="lazy" decoding="async" sx={{display:"block",width:"100%",maxHeight:88,objectFit:"cover",borderRadius:1,mb:1}}/>:null}
  {description?.trim()?<Typography variant="body2" color="text.secondary" sx={{mb:1,lineHeight:1.45}}>{description.trim()}</Typography>:null}
  {items.some(link=>link.children?.length)?(
   <MenuLinks items={items} context={context} depth={2} collapsible/>
  ):(
   <Box component="ul" sx={{listStyle:"none",m:0,p:0,display:"flex",flexDirection:"column",gap:.25}}>
    {items.map((link,index)=><Box component="li" key={`${index}-${link.label}`}><PanelLink item={link} context={context} withIcon/></Box>)}
   </Box>
  )}
  {viewAll&&safeMenuHref(viewAll.href)?<NavigationLink item={viewAll} context={context}>View all {viewAll.label.toLowerCase()}</NavigationLink>:null}
 </Box>;
}

function NavigationPanel({item,context,mega=false}:{item:PublicMenuNode;context:LinkContext;mega?:boolean}) {
 const children=item.children??[];
 const columns:PublicMenuNode[]=[];
 let leafBucket:PublicMenuNode[]|null=null;
 for(const child of children){
  const kind=resolvePresentation(child);
  if(child.children?.length||kind!=="links"){
   leafBucket=null;
   columns.push(child);
  } else {
   if(!leafBucket){leafBucket=[];columns.push({label:"General",href:"",children:leafBucket});}
   leafBucket.push(child);
  }
 }
 // A lone synthetic "General" bucket of leaf links is still a flat mega menu — chunk it.
 const hasStructured=columns.some(col=>col.label!=="General"||resolvePresentation(col)!=="links");
 const flatColumns=(!hasStructured&&mega)?chunkColumns(children,Math.min(4,Math.max(2,Math.ceil(children.length/4)))):null;
 return <>
  {item.description?.trim()?<Typography variant="body2" color="text.secondary" sx={{mb:2,lineHeight:1.5}}>{item.description.trim()}</Typography>:null}
  {hasStructured?<Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:`repeat(${Math.min(4,columns.length)},minmax(${MEGA_COLUMN_WIDTH-40}px,1fr))`},gap:{xs:2,md:2.5},alignItems:"stretch"}}>
   {columns.map((column,index)=>{
    const kind=resolvePresentation(column);
    if(kind==="featured")return <FeaturedCard key={`${index}-${column.label}`} item={column} context={context}/>;
    if(kind==="cta")return <CtaCard key={`${index}-${column.label}`} item={column} context={context}/>;
    const links=column.children??[];
    const synthetic=column.label==="General";
    const viewAll=!synthetic&&safeMenuHref(column.href)&&column.href!==item.href?column:null;
    return <LinkColumn key={`${index}-${column.label}`} heading={column.label||"Links"} description={column.description} image={column.image} items={links} context={context} viewAll={viewAll} showHeading={!synthetic}/>;
   })}
  </Box>:flatColumns?<Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:`repeat(${flatColumns.length},minmax(${MEGA_COLUMN_WIDTH-40}px,1fr))`},gap:{xs:1.5,md:3},alignItems:"start"}}>
   {flatColumns.map((column,index)=><Box key={index} component="ul" sx={{listStyle:"none",m:0,p:0,display:"flex",flexDirection:"column",gap:.25}}>
    {column.map((link,linkIndex)=><Box component="li" key={`${linkIndex}-${link.label}`}><PanelLink item={link} context={context} withIcon={mega}/></Box>)}
   </Box>)}
  </Box>:<Box component="ul" sx={{listStyle:"none",m:0,p:0,display:"flex",flexDirection:"column",gap:.25}}>
   {children.map((link,index)=><Box component="li" key={`${index}-${link.label}`}><PanelLink item={link} context={context} withIcon={mega}/></Box>)}
  </Box>}
 </>;
}

function MobileMenuLinks({items,context,depth=0}:{items:PublicMenuNode[];context:LinkContext;depth?:number}) {
 const [active,setActive]=useState<number|null>(null);
 const id=useId();
 if(depth>=MAX_MENU_DEPTH)return null;
 return <Box component="ul" onKeyDown={event=>{if(event.key==="Escape"&&depth>0&&active!==null){event.preventDefault();event.stopPropagation();const button=event.currentTarget.querySelector<HTMLElement>(`[data-mobile-index="${active}"]`);setActive(null);button?.focus();}}} sx={{listStyle:"none",p:0,m:0,pl:depth?1.25:0,"& a":{width:"100%",boxSizing:"border-box",py:.75,borderBottom:0}}}>
  {items.map((item,index)=>{
   const kind=resolvePresentation(item);
   if(!item.children?.length&&(kind==="featured"||kind==="cta")){
    return <Box component="li" key={`${index}-${item.label}`} sx={{borderBottom:depth?0:1,borderColor:"divider",py:1}}>
     {kind==="featured"?<FeaturedCard item={item} context={context}/>:<CtaCard item={item} context={context}/>}
    </Box>;
   }
   return <Box component="li" key={`${index}-${item.label}`} sx={{borderBottom:depth?0:1,borderColor:"divider"}}>
    {item.children?.length?<>
     <ButtonBase data-mobile-index={index} type="button" aria-expanded={active===index} aria-controls={active===index?`${id}-${index}`:undefined} onClick={()=>setActive(active===index?null:index)}
      sx={{width:"100%",justifyContent:"space-between",textAlign:"start",gap:1,minHeight:48,px:1,font:"inherit",fontWeight:650,borderRadius:1,"&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:-3}}}>
      {item.label}<ExpandMoreRoundedIcon aria-hidden sx={{fontSize:20,transform:active===index?"rotate(180deg)":"none"}}/>
     </ButtonBase>
     {item.description?.trim()?<Typography variant="body2" color="text.secondary" sx={{px:1,pb:.5}}>{item.description.trim()}</Typography>:null}
     {active===index?<Box id={`${id}-${index}`} sx={{pb:1.5}}><MobileMenuLinks items={item.children} context={context} depth={depth+1}/></Box>:null}
    </>:<>
     <NavigationLink item={item} context={context}/>
     {item.description?.trim()?<Typography variant="body2" color="text.secondary" sx={{px:.75,pb:.75}}>{item.description.trim()}</Typography>:null}
    </>}
   </Box>;
  })}
 </Box>;
}

export interface DrawerSection {label:string;items:PublicMenuNode[];action?:{label:string;href:string}}
export function SiteNavigation({items,label,mobile=false,dropdown=false,drawerSections=[],currentPath,siteOrigin,openLinksInNewTab=false}:{items:PublicMenuNode[];label:string;mobile?:boolean;dropdown?:boolean;drawerSections?:DrawerSection[];currentPath?:string;siteOrigin?:string;openLinksInNewTab?:boolean}){
 const [open,setOpen]=useState(false),[browserPath,setBrowserPath]=useState("");
 const [drawerReady,setDrawerReady]=useState(false);
 const menuId=useId();
 useEffect(()=>{const update=()=>setBrowserPath(window.location.pathname+window.location.search+window.location.hash);update();window.addEventListener("popstate",update);window.addEventListener("hashchange",update);return()=>{window.removeEventListener("popstate",update);window.removeEventListener("hashchange",update);};},[]);
 // MUI Drawer portals mismatch SSR markup; mount only after hydration.
 useEffect(()=>{setDrawerReady(true);},[]);
 useEffect(()=>{setOpen(false);},[items,currentPath]);
 const context:LinkContext={currentPath:currentPath??browserPath,siteOrigin,openLinksInNewTab};
 if(!items.length)return null;
 if(dropdown)return <DropdownNavigation items={items} label={label} context={context}/>;
 return <Box component="nav" aria-label={label} sx={{px:2,py:mobile?1:0.5,minWidth:0,maxWidth:"100%"}}>
  {mobile?<>
   <Box sx={{display:{xs:"none",lg:"block"}}}><SiteNavigation items={items} label={`${label} desktop`} dropdown currentPath={context.currentPath} siteOrigin={siteOrigin} openLinksInNewTab={openLinksInNewTab}/></Box>
   <IconButton aria-label={`Open ${label.toLowerCase()}`} aria-expanded={open} aria-controls={drawerReady&&open?menuId:undefined} onClick={()=>setOpen(true)} sx={{color:"inherit",display:{xs:"inline-flex",lg:"none"},minWidth:44,minHeight:44,"&:focus-visible":{outline:"3px solid currentColor",outlineOffset:2}}}><MenuIcon/></IconButton>
   {drawerReady?<Drawer anchor="left" open={open} onClose={()=>setOpen(false)} ModalProps={{keepMounted:false}}><Box sx={{width:340,maxWidth:"calc(100vw - 16px)",boxSizing:"border-box",p:2,pb:"calc(16px + env(safe-area-inset-bottom))"}} id={menuId}>
    <Box sx={{display:"flex",alignItems:"center",justifyContent:"space-between",mb:2,pb:1,borderBottom:1,borderColor:"divider"}}><Typography component="h2" fontWeight={800} sx={{m:0}}>Navigation</Typography><IconButton aria-label={`Close ${label.toLowerCase()}`} onClick={()=>setOpen(false)} sx={{minWidth:44,minHeight:44,"&:focus-visible":{outline:"3px solid currentColor",outlineOffset:2}}}><CloseIcon/></IconButton></Box>
    <Box component="div" role="navigation" aria-label={label}><MobileMenuLinks items={items} context={{...context,onNavigate:()=>setOpen(false)}}/></Box>
    {drawerSections.filter(section=>section.items.length||section.action).map(section=><Box component="section" key={section.label} sx={{mt:2.5,pt:2,borderTop:1,borderColor:"divider"}}>
     <Typography component="h2" variant="overline" sx={{display:"block",fontWeight:800,letterSpacing:".06em",color:"text.secondary",mb:.5}}>{section.label}</Typography>
     {section.items.length?<Box role="navigation" aria-label={section.label}><MobileMenuLinks items={section.items} context={{...context,onNavigate:()=>setOpen(false)}}/></Box>:null}
     {section.action?<ButtonBase component="a" href={section.action.href} onClick={()=>{setOpen(false);context.onNavigate?.();}} sx={{display:"flex",alignItems:"center",width:"100%",minHeight:44,mt:1,px:1,fontWeight:700,textDecoration:"underline",textUnderlineOffset:"4px",borderRadius:1,"&:focus-visible":{outline:"3px solid currentColor",outlineOffset:2}}}>{section.action.label}</ButtonBase>:null}
    </Box>)}
   </Box></Drawer>:null}
  </>:<MenuLinks items={items} context={context} horizontal={label!=="Page sidebar"}/> }
 </Box>;
}

export function PublicMenuFrame({utility=[],header,footer,children,...context}:{header:PublicMenuNode[];footer:PublicMenuNode[];utility?:PublicMenuNode[];children:ReactNode;currentPath?:string;siteOrigin?:string;openLinksInNewTab?:boolean}){
 return <><SiteNavigation items={utility} label="Site utility" mobile {...context}/><SiteNavigation items={header} label="Site header" mobile {...context}/>{children}<SiteNavigation items={footer} label="Site footer" {...context}/></>;
}

