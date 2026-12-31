"use client";

import {createContext, useCallback, useContext, useEffect, useRef, useState} from "react";
import type {ReactNode, FormEvent} from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import Link from "@mui/material/Link";
import {usePublicSiteBranding, publicLogoSource, SiteBrandingMark} from "./site-branding";
import { documentsCopy } from "@uog/types";
import { fetchSiteWidgetData, SiteWidgetRequestError } from "@uog/api-client";
import type { SiteWidgetEnvelope } from "@uog/api-client";
import {HorizontalCards,containedImageHover,newsCardHover} from "./horizontal-cards";
import {ContentCarousel} from "./visual-presentation";
import { menusFromResponse, SiteNavigation } from "./site-navigation";

export interface WidgetPost {
  id:string;
  site:number;
  title:string;
  slug:string;
  excerpt:string;
  featured_media:string;
  featured_alt?:string;
  published_at?:string;
}
type WidgetEnvelope = SiteWidgetEnvelope;
interface WidgetScope {
  siteId:number|null;
  pageId?:string;
  preview:boolean;
  mediaBase?:string;
  filters:{category:string;tag:string};
  setFilter:(key:"category"|"tag",value:string)=>void;
  selectPost:(post:WidgetPost|null)=>void;
  load:(query:Record<string,string>)=>Promise<WidgetEnvelope>;
}
const ScopeContext=createContext<WidgetScope|null>(null);
const PostContext=createContext<WidgetPost|null>(null);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function WidgetRuntimeProvider(props:{siteId:number|null;pageId?:string;preview?:boolean;mediaBase?:string;children:ReactNode}) {
  return <WidgetScopeProvider key={`${props.siteId}:${props.pageId}:${Boolean(props.preview)}`} {...props}/>;
}

function WidgetScopeProvider({siteId,pageId,preview=false,mediaBase,children}:{siteId:number|null;pageId?:string;preview?:boolean;mediaBase?:string;children:ReactNode}) {
  const inheritedPost=useContext(PostContext);
  const branding=usePublicSiteBranding();
  const identityRevision=branding.id===siteId
    ? branding.brandingRevision ?? JSON.stringify([branding.displayName,branding.theme,branding.logoUrl]) : "";
  const [filters,setFilters]=useState({category:"",tag:""});
  const [post,setPost]=useState<WidgetPost|null>(null);
  const pending=useRef(new Map<string,Promise<WidgetEnvelope>>());
  const controllers=useRef(new Set<AbortController>());
  useEffect(()=>()=>{controllers.current.forEach(controller=>controller.abort());pending.current.clear();},[]);
  const load=useCallback((query:Record<string,string>)=>{
    const params=new URLSearchParams(query).toString();
    const key=JSON.stringify([identityRevision,params]);
    const existing=pending.current.get(key);
    if(existing)return existing;
    const controller=new AbortController();
    controllers.current.add(controller);
    const request=(async()=>{
      if(siteId===null)throw new Error("Choose a Site to load this content.");
      let endpoint="/api/v1/site-context/widgets/";
      if(preview){
        if(!pageId || !uuid.test(pageId))throw new Error("Reload the Page to load preview data.");
        const prefix=mediaBase?.split(`/sites/${siteId}/`)[0];
        if(prefix===undefined)throw new Error("Preview data is unavailable.");
        endpoint=`${prefix}/sites/${siteId}/pages/${pageId}/widget-data`;
      }
      return await fetchSiteWidgetData(fetch,endpoint,query,siteId,controller.signal);
    })();
    pending.current.set(key,request);
    void request.finally(()=>{pending.current.delete(key);controllers.current.delete(controller);}).catch(()=>{});
    return request;
  },[siteId,pageId,preview,mediaBase,identityRevision]);
  return <ScopeContext.Provider value={{siteId,pageId,preview,mediaBase,filters,
    setFilter:(key,value)=>setFilters(current=>({...current,[key]:value})),selectPost:setPost,load}}>
    <PostContext.Provider value={post??inheritedPost}>{children}</PostContext.Provider>
  </ScopeContext.Provider>;
}

function useWidgetData(query:Record<string,string>,enabled=true) {
  const scope=useContext(ScopeContext);
  const key=JSON.stringify(query);
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<{key:string;data:WidgetEnvelope|null;error:string|null}>({key:"",data:null,error:null});
  useEffect(()=>{
    let active=true;
    if(!scope||!enabled)return;
    setState({key,data:null,error:null});
    void scope.load(JSON.parse(key)).then(data=>{if(active)setState({key,data,error:null});})
      .catch(error=>{if(active)setState({key,data:null,error:error instanceof SiteWidgetRequestError?error.kind:error instanceof Error?error.message:"invalid_response"});});
    return ()=>{active=false;};
  },[key,scope?.load,attempt,enabled]);
  return {data:state.key===key?state.data:null,error:state.key===key?state.error:null,retry:()=>setAttempt(value=>value+1)};
}

function DataState({error,retry}:{error:string|null;retry:()=>void}) {
  if(error)return <Alert severity="warning" action={<Button onClick={retry}>Retry</Button>}>{error==="unavailable"?"This content source is unavailable for this Site.":error==="invalid_response"?"This content could not be shown.":"Content could not be loaded. Try again."}</Alert>;
  return <Typography role="status">Loading content…</Typography>;
}

export function SiteTitleWidget() {
  const scope=useContext(ScopeContext);
  const state=useWidgetData({source:"identity"});
  if(scope?.siteId===null)return <Typography component="p" variant="h4" color="text.secondary" sx={{fontWeight:700,overflowWrap:"anywhere",my:0}}>Site title placeholder</Typography>;
  if(!state.data)return <DataState {...state}/>;
  return <Typography component="p" variant="h4" sx={{fontWeight:700,overflowWrap:"anywhere",my:0}}>{String(state.data.results[0]?.name??"")}</Typography>;
}

export function MenuWidget({menu_code}:{menu_code:string}) {
  const scope=useContext(ScopeContext);
  const state=useWidgetData({source:"menu",menu_code});
  if(scope?.siteId===null)return <Typography role="status" color="text.secondary">Site navigation placeholder · uses this Site’s published menu</Typography>;
  if(!state.data)return <DataState {...state}/>;
  const menu=menusFromResponse(200,{locations:{header:state.data.results}}).header;
  if(!menu.length)return <Typography role="status">No published navigation links are available.</Typography>;
  return <SiteNavigation items={menu} label="Page navigation" dropdown/>;
}

export function DocumentListWidget({categories,limit,display,sort,title}:{categories:string[];limit:number;display:"grid"|"list";sort:"newest"|"oldest"|"title";title?:string}) {
  const scope=useContext(ScopeContext);
  const branding=usePublicSiteBranding();
  const copy=documentsCopy(branding.languages?.[0]);
  const state=useWidgetData({
    source:"documents",limit:String(limit),document_sort:sort,
    ...(categories.length ? {document_categories:categories.join(",")} : {}),
  },scope?.siteId!==null);
  if(scope?.siteId===null)return <Typography role="status" color="text.secondary">{copy.sectionLabel}</Typography>;
  if(!state.data)return state.error?<Alert severity="warning" action={<Button onClick={state.retry}>{copy.retry}</Button>}>{copy.loadError}</Alert>:<Typography role="status">{copy.loading}</Typography>;
  const rows=state.data.results.filter(row=>typeof row.id==="string"&&typeof row.title==="string"&&typeof row.download_url==="string"&&row.download_url.startsWith("/api/v1/site-context/documents/"));
  return <Box component="section" aria-label={title||copy.sectionLabel} sx={{display:"grid",gap:2,minWidth:0}}>
    {title?<Typography component="h2" variant="h5">{title}</Typography>:null}
    {rows.length?<Box component="ul" sx={{listStyle:"none",m:0,p:0,display:"grid",gridTemplateColumns:display==="grid"?{xs:"minmax(0,1fr)",sm:"repeat(2,minmax(0,1fr))",lg:"repeat(3,minmax(0,1fr))"}:"minmax(0,1fr)",gap:2}}>
      {rows.map(row=><Box component="li" key={String(row.id)} sx={{minWidth:0,p:2,border:1,borderColor:"divider",borderRadius:2,display:"grid",gap:1,alignContent:"start"}}>
        <Typography component="h3" variant="subtitle1" sx={{overflowWrap:"anywhere",m:0}}>{String(row.title)}</Typography>
        {typeof row.description==="string"&&row.description?<Typography variant="body2" color="text.secondary">{row.description}</Typography>:null}
        <Link href={String(row.download_url)}>{row.require_login_to_download?copy.signInDownload:copy.download}{typeof row.file_type==="string"&&fileTypeLabel(row.file_type)?` · ${fileTypeLabel(row.file_type)}`:""}</Link>
      </Box>)}
    </Box>:<Typography role="status" color="text.secondary">{copy.empty}</Typography>}
  </Box>;
}

/** Short, readable format name for a document MIME type (e.g. DOCX, not the full Office type). */
const FILE_TYPE_LABELS:Record<string,string>={
  "application/pdf":"PDF","application/msword":"DOC","application/vnd.openxmlformats-officedocument.wordprocessingml.document":"DOCX",
  "application/vnd.ms-excel":"XLS","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"XLSX",
  "application/vnd.ms-powerpoint":"PPT","application/vnd.openxmlformats-officedocument.presentationml.presentation":"PPTX",
  "application/vnd.oasis.opendocument.text":"ODT","application/vnd.oasis.opendocument.spreadsheet":"ODS","application/vnd.oasis.opendocument.presentation":"ODP",
  "text/plain":"TXT","text/csv":"CSV","application/rtf":"RTF","application/zip":"ZIP",
};
export function fileTypeLabel(mime:string):string {
  const type=mime.split(";")[0]!.trim().toLowerCase();
  if(FILE_TYPE_LABELS[type])return FILE_TYPE_LABELS[type]!;
  const subtype=type.split("/")[1]??"";
  return /^[a-z0-9]{1,5}$/.test(subtype)?subtype.toUpperCase():"";
}

function libraryBase(scope:WidgetScope) {
  return scope.mediaBase?.split("/pages/")[0];
}

export function SiteLogoWidget() {
  const branding=usePublicSiteBranding();
  const scope=useContext(ScopeContext);
  const state=useWidgetData({source:"identity"});
  const [failed,setFailed]=useState(false);
  const identityKey=JSON.stringify(state.data?.results[0] ?? null);
  useEffect(()=>setFailed(false),[branding,identityKey]);
  if(scope?.siteId===null)return <Box role="img" aria-label="Site logo placeholder" sx={{minHeight:56,minWidth:96,p:1,border:"1px dashed",borderColor:"divider",display:"grid",placeItems:"center",color:"text.secondary",textAlign:"center",fontSize:"0.8rem"}}>Site logo placeholder</Box>;
  if(!state.data)return <DataState {...state}/>;
  const identity=state.data.results[0];
  const name=String(identity?.name??"");
  const asset=identity?.logo_asset_id;
  let src=typeof identity?.logo_url==="string" && identity.logo_url==="/api/v1/site-context/identity/logo/" ? identity.logo_url:null;
  if(!scope?.preview && branding.id===scope?.siteId && src)src=publicLogoSource(branding);
  if(scope?.preview && typeof asset==="string" && uuid.test(asset)){
    const base=libraryBase(scope);
    src=base?`${base.endsWith("/media")?base:`${base}/media`}/${asset}/image?variant=display`:null;
  }
  if(!src || failed)return <SiteBrandingMark site={{...branding,displayName:name,logoUrl:null}} width={100} size={75}/>;
  return <Box component="img" src={src} alt={name} onError={()=>setFailed(true)} sx={{display:"block",width:100,minWidth:80,height:75,maxWidth:"100%",objectFit:"contain"}}/>;
}

export function VisualPostProvider({post,siteId,children}:{post:WidgetPost|null;siteId:number|null;children:ReactNode}) {
  return <PostContext.Provider value={post?.site===siteId?post:null}>{children}</PostContext.Provider>;
}

// Standalone Page bindings share one published article. An enclosing article always wins.
export function PublishedPostScope({enabled,children}:{enabled:boolean;children:ReactNode}) {
  const scope=useContext(ScopeContext);
  const inherited=useCurrentPost();
  const active=enabled && !!scope?.siteId && !inherited;
  const state=useWidgetData({source:"posts",limit:"1"},active);
  const first=state.data?.results[0];
  const post=active && first ? asPost(first,scope?.siteId??null) : null;
  return <PostContext.Provider value={inherited??post}>{children}</PostContext.Provider>;
}

function useCurrentPost() {
  const post=useContext(PostContext);
  const scope=useContext(ScopeContext);
  return post && (!scope || post.site===scope.siteId)?post:null;
}

export function PostTitleWidget({id,level=3}:{id?:string;level?:1|3}={}) {
  const post=useCurrentPost();
  const scope=useContext(ScopeContext);
  if (!post && scope && !scope.preview) return null;
  return <Typography id={id} variant={level===1?"h1":"h3"} component={level===1?"h1":"h3"}>{post?post.title:"Choose a Post to preview its title."}</Typography>;
}

export function PostExcerptWidget() {
  const post=useCurrentPost();
  const scope=useContext(ScopeContext);
  if (!post && scope && !scope.preview) return null;
  return <Typography>{post?post.excerpt:"Choose a Post to preview its excerpt."}</Typography>;
}

export function FeaturedImageWidget({compact=false,variant="inline"}:{compact?:boolean;variant?:"inline"|"hero"}={}) {
  const post=useCurrentPost();
  const scope=useContext(ScopeContext);
  const reference=post?.featured_media??"";
  const match=/^sites\/([1-9][0-9]*)\/assets\/([0-9a-f-]{36})$/.exec(reference);
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[reference]);
  const omitMissing=compact || variant==="hero";
  if(!post || !match || Number(match[1])!==post.site || !uuid.test(match[2]!) || failed){
    return omitMissing || (!post && scope && !scope.preview)?null:<Typography role="status">{post?"This Post has no available featured image.":"Choose a Post to preview its featured image."}</Typography>;
  }
  let base="/api/v1/site-context/media";
  if(scope?.preview){
    const library=libraryBase(scope);
    if(!library)return null;
    base=library.endsWith("/media")?library:`${library}/media`;
  }
  const src=scope?.preview?`${base}/${match[2]}/image?variant=display`:`${base}/${match[2]}/?variant=display`;
  return <Box
    component="img"
    src={src}
    alt={post.featured_alt || post.title}
    onError={()=>setFailed(true)}
    loading="lazy"
    sx={variant==="hero"
      ? {width:"100%",aspectRatio:{xs:"16/10",md:"16/9"},maxHeight:{xs:280,sm:380,md:480},objectFit:"cover",display:"block"}
      : {maxWidth:"100%",height:"auto"}}
  />;
}

/** Sort orders each directory accepts; an order meant for the other source is not sent. */
const JOB_SORTS=new Set(["CLOSING_SOONEST","PUBLISHED_DESC","TITLE_ASC","DEPARTMENT_ASC"]);
const STAFF_SORTS=new Set(["NAME_ASC","NAME_DESC","TITLE_ASC","DEPARTMENT_ASC"]);

const EMPTY_LOOP_TEXT:Record<"posts"|"pages"|"events"|"staff"|"leadership"|"jobs"|"programs"|"courses",string>={
  posts:"No published posts match these filters.",
  pages:"No published pages match these filters.",
  events:"No upcoming events right now.",
  staff:"No staff profiles match these filters.",
  leadership:"No leadership roles to show right now.",
  jobs:"No vacancies are open right now.",
  programs:"No programs match these filters.",
  courses:"No courses match these filters.",
};

/** Loaded on the client only, so the visitor's locale is used without hydration risk. */
function formatWidgetDateTime(value:string) {
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"":date.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
}

function asPost(row:Record<string,unknown>,siteId:number|null):WidgetPost|null {
  if(row.site!==siteId || typeof row.id!=="string" || typeof row.title!=="string" || typeof row.slug!=="string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug))return null;
  return {id:row.id,site:row.site as number,title:row.title,slug:row.slug,
    published_at:typeof row.published_at==="string"&&!Number.isNaN(Date.parse(row.published_at))?row.published_at:undefined,featured_alt:typeof row.featured_alt==="string"?row.featured_alt:"",excerpt:typeof row.excerpt==="string"?row.excerpt:"",featured_media:typeof row.featured_media==="string"?row.featured_media:""};
}

function asEvent(row:Record<string,unknown>,siteId:number|null) {
  if(typeof row.id!=="string" || typeof row.title!=="string" || typeof row.slug!=="string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug))return null;
  if(typeof row.site==="number" && siteId!==null && row.site!==siteId && !row.href)return null;
  const href=typeof row.href==="string" && row.href.startsWith("/events/") ? row.href : `/events/${row.slug}`;
  return {
    id:row.id,
    title:row.title,
    slug:row.slug,
    href,
    summary:typeof row.summary==="string"?row.summary:"",
    venue:typeof row.venue==="string"?row.venue:"",
    category_name:typeof row.category_name==="string"?row.category_name:"",
    starts_at:typeof row.starts_at==="string"&&!Number.isNaN(Date.parse(row.starts_at))?row.starts_at:undefined,
    banner_url:typeof row.banner_url==="string"&&row.banner_url.startsWith("/")?row.banner_url:"",
  };
}

function asStaffCard(row:Record<string,unknown>,siteId:number|null) {
  if(row.site!==siteId || typeof row.id!=="string" || typeof row.display_name!=="string" || typeof row.href!=="string")return null;
  if(!row.href.startsWith("/staff/"))return null;
  return {
    id:row.id,
    href:row.href,
    display_name:row.display_name,
    professional_title:typeof row.professional_title==="string"?row.professional_title:"",
    role_title:typeof row.role_title==="string"?row.role_title:"",
    organization_name:typeof row.organization_name==="string"?row.organization_name:"",
    photo_url:typeof row.photo_url==="string"&&row.photo_url.startsWith("/")?row.photo_url:"",
    photo_alt_text:typeof row.photo_alt_text==="string"?row.photo_alt_text:"",
  };
}

function StaffFallbackAvatar({name}:{name:string}) {
  const initials=name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()??"").join("")||"?";
  return <Box aria-hidden sx={{width:"100%",height:"100%",display:"grid",placeItems:"center",bgcolor:"grey.400",color:"common.white",fontWeight:700}}>{initials}</Box>;
}

function asJobCard(row:Record<string,unknown>,siteId:number|null){
  if(siteId!=null && row.site!==siteId)return null;
  if(typeof row.id!=="string"||typeof row.title!=="string"||typeof row.href!=="string")return null;
  if(!row.href.startsWith("/"))return null;
  return {
    id:row.id,
    title:row.title,
    href:row.href,
    summary:typeof row.summary==="string"?row.summary:"",
    organization_name:typeof row.organization_name==="string"?row.organization_name:"",
    closes_at:typeof row.closes_at==="string"?row.closes_at:"",
    application_status:typeof row.application_status==="string"?row.application_status:"",
    is_featured:row.is_featured===true,
    cta:row.cta && typeof row.cta==="object" && !Array.isArray(row.cta)?row.cta as Record<string,unknown>:null,
  };
}

export function LoopGridWidget({source,limit,category,presentation="grid",carousel=false,display="grid",columns,image_hover="zoom",organization,degree_level,program,role,sort,profile_ids,featured,status}:{source:"posts"|"pages"|"events"|"staff"|"leadership"|"jobs"|"programs"|"courses";limit:number;category?:string;presentation?:"grid"|"list"|"featured";carousel?:boolean;display?:"grid"|"slider";columns?:number;image_hover?:"none"|"zoom";organization?:number;degree_level?:string;program?:string;role?:string;sort?:string;profile_ids?:string[];featured?:boolean;status?:string}) {
  const scope=useContext(ScopeContext);
  // Send only the filters each source accepts. Props left over after switching
  // source (e.g. a leadership role on a Jobs grid) would otherwise fail the request.
  const query:Record<string,string>={source,limit:String(limit)};
  if(source==="posts"){
    // The Taxonomy Filter widget lists Post terms, so it only narrows Post loops.
    if(category || scope?.filters.category)query.category=category || scope!.filters.category;
    if(scope?.filters.tag)query.tag=scope.filters.tag;
  }else if(category && (source==="events"||source==="staff"||source==="jobs")){
    query.category=category;
  }
  if(source==="events")query.lifecycle="upcoming";
  if(source==="jobs" && status)query.status=status;
  if(source==="jobs" && featured)query.featured="true";
  if(organization!=null && (source==="staff"||source==="leadership"||source==="programs"||source==="courses"))query.organization=String(organization);
  if(degree_level)query.degree_level=degree_level;
  if(program)query.program=program;
  if(role && source==="leadership")query.role=role;
  if(sort && ((source==="staff"&&STAFF_SORTS.has(sort))||(source==="jobs"&&JOB_SORTS.has(sort))||source==="programs"||source==="courses"))query.sort=sort;
  if(profile_ids?.length && (source==="staff"||source==="leadership"))query.profile_ids=profile_ids.join(",");
  const state=useWidgetData(query);
  if(scope?.siteId===null){
    const preview=source==="posts"?"Site news preview: published articles will appear here."
      :source==="events"?"Site events preview: published Events will appear here."
      :source==="staff"?"Staff Directory preview: published Staff will appear here."
      :source==="leadership"?"Leadership preview: current role holders will appear here."
      :source==="jobs"?"Job Notice Board preview: published vacancies will appear here."
      :source==="programs"?"Course Catalog preview: published Programs will appear here."
      :source==="courses"?"Course Catalog preview: published Courses will appear here."
      :"Site pages preview: published Pages will appear here.";
    return <Typography role="status" color="text.secondary">{preview}</Typography>;
  }
  if(!state.data)return <DataState {...state}/>;
  if(!state.data.results.length)return <Typography role="status" color="text.secondary">{EMPTY_LOOP_TEXT[source]}</Typography>;
  if(source==="programs"||source==="courses"){
    const label=source==="programs"?"Programs":"Courses";
    const cards=state.data.results.flatMap((row,index)=>{
      if(typeof row.id!=="string"||typeof row.title!=="string"||typeof row.href!=="string"||!row.href.startsWith("/"))return [];
      const compact=display!=="slider"&&(presentation==="list"||(presentation==="featured"&&index>0));
      return [{id:row.id,content:<Box component="article" sx={{...newsCardHover,display:"grid",alignContent:"start",gap:1,p:2.5,border:1,borderColor:"divider",borderRadius:2,height:"100%",minWidth:0}}>
        <Typography component="h3" variant={compact?"h6":"h5"} sx={{fontWeight:750}}><Link href={row.href} color="inherit" underline="hover">{row.title}</Link></Typography>
        {typeof row.code==="string"?<Typography variant="body2" color="text.secondary">{row.code}</Typography>:null}
        {typeof row.organization==="string"?<Typography variant="body2" color="text.secondary">{row.organization}</Typography>:null}
        {typeof row.owner==="string"?<Typography variant="body2" color="text.secondary">Owned by {row.owner}</Typography>:null}
        {!compact&&typeof row.summary==="string"&&row.summary?<Typography variant="body2">{row.summary}</Typography>:null}
      </Box>}];
    });
    if(display==="slider")return <HorizontalCards items={cards} columns={columns??3} label={`${label} slider`}/>;
    if(carousel)return <ContentCarousel items={cards} label={`${label} carousel`}/>;
    return <Box role="list" aria-label={label} sx={{display:"grid",gridTemplateColumns:presentation==="list"?"minmax(0,1fr)":{xs:"minmax(0,1fr)",md:`repeat(${presentation==="featured"?2:columns??2},minmax(0,1fr))`},gap:3}}>{cards.map(card=><Box role="listitem" key={card.id} sx={{minWidth:0}}>{card.content}</Box>)}</Box>;
  }
  const cards=state.data.results.flatMap((row,index)=>{
    if(source==="pages"){
      if(row.site!==scope?.siteId || typeof row.path!=="string" || !/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/?)*$/.test(row.path))return [];
      return [{id:String(row.id),content:<Box component="article" sx={{p:3,border:1,borderColor:'divider',borderRadius:2}}><Link href={row.path} sx={{fontWeight:700}}>{String(row.title)}</Link></Box>}];
    }
    if(source==="events"){
      const event=asEvent(row,scope?.siteId??null);if(!event)return [];
      const compact=display!=='slider'&&(presentation==='list'||(presentation==='featured'&&index>0));
      return [{id:event.id,content:
        <Box component="article" sx={{...newsCardHover,display:'grid',gridTemplateColumns:compact?{xs:'minmax(0,1fr)',sm:'minmax(100px,30%) minmax(0,1fr)'}:'minmax(0,1fr)',gap:2,pb:3,borderBottom:1,borderColor:'divider',height:'100%',minWidth:0}}>
          {event.banner_url?<Box data-image-hover={image_hover} sx={image_hover==='zoom'?containedImageHover:{overflow:'hidden',borderRadius:2}}><Link href={event.href} aria-label={`Open ${event.title}`} sx={{display:'block'}}><Box component="img" src={event.banner_url} alt="" loading="lazy" sx={{width:'100%',height:compact?140:220,objectFit:'cover',display:'block'}}/></Link></Box>:null}
          <Box sx={{display:'grid',alignContent:'start',gap:1,minWidth:0}}>
            <Typography component="h3" variant={compact?'h6':'h5'} sx={{lineHeight:1.4,fontWeight:750}}><Link href={event.href} color="inherit" underline="hover">{event.title}</Link></Typography>
            {event.starts_at?<Typography component="time" dateTime={event.starts_at} variant="body2" color="text.secondary">{formatWidgetDateTime(event.starts_at)}</Typography>:null}
            {event.venue?<Typography variant="body2" color="text.secondary">{event.venue}</Typography>:null}
            {!compact && event.summary?<Typography variant="body2">{event.summary}</Typography>:null}
          </Box>
        </Box>}];
    }
    if(source==="staff"||source==="leadership"){
      const person=asStaffCard(row,scope?.siteId??null);if(!person)return [];
      const compact=display!=='slider'&&(presentation==='list'||(presentation==='featured'&&index>0));
      const subtitle=source==="leadership"
        ? [person.role_title, person.organization_name].filter(Boolean).join(" · ")
        : person.professional_title;
      return [{id:person.id,content:
        <Box component="article" sx={{...newsCardHover,display:'grid',gridTemplateColumns:compact?{xs:'minmax(0,1fr)',sm:'minmax(96px,28%) minmax(0,1fr)'}:'minmax(0,1fr)',gap:2,pb:3,borderBottom:1,borderColor:'divider',height:'100%',minWidth:0}}>
          <Box data-image-hover={image_hover} sx={{...(image_hover==='zoom'?containedImageHover:{overflow:'hidden',borderRadius:2}),width:compact?96:140,height:compact?96:140,justifySelf:compact?'start':'stretch'}}>
            <Link href={person.href} aria-label={`Open profile for ${person.display_name}`} sx={{display:'block',width:'100%',height:'100%'}}>
              {person.photo_url
                ? <Box component="img" src={person.photo_url} alt={person.photo_alt_text || person.display_name} loading="lazy" sx={{width:'100%',height:'100%',objectFit:'cover',display:'block',borderRadius:2}}/>
                : <StaffFallbackAvatar name={person.display_name}/>}
            </Link>
          </Box>
          <Box sx={{display:'grid',alignContent:'start',gap:1,minWidth:0}}>
            <Typography component="h3" variant={compact?'h6':'h5'} sx={{lineHeight:1.4,fontWeight:750}}>
              <Link href={person.href} color="inherit" underline="hover">{person.display_name}</Link>
            </Typography>
            {subtitle?<Typography variant="body2" color="text.secondary">{subtitle}</Typography>:null}
          </Box>
        </Box>}];
    }
    if(source==="jobs"){
      const job=asJobCard(row,scope?.siteId??null);if(!job)return [];
      const compact=display!=='slider'&&(presentation==='list'||(presentation==='featured'&&index>0));
      const ctaLabel=typeof job.cta?.label==="string"?job.cta.label:null;
      const ctaUrl=typeof job.cta?.external_url==="string"&&/^https:\/\/[^\s]+$/i.test(job.cta.external_url)?job.cta.external_url:null;
      return [{id:job.id,content:
        <Box component="article" sx={{...newsCardHover,display:'grid',gap:1.25,pb:3,borderBottom:1,borderColor:'divider',height:'100%',minWidth:0}}>
          <Typography component="h3" variant={compact?'h6':'h5'} sx={{lineHeight:1.4,fontWeight:750}}>
            <Link href={job.href} color="inherit" underline="hover">{job.title}</Link>
          </Typography>
          {job.organization_name?<Typography variant="body2" color="text.secondary">{job.organization_name}</Typography>:null}
          {job.closes_at?<Typography component="time" dateTime={job.closes_at} variant="body2" color="text.secondary">Closes {formatWidgetDateTime(job.closes_at)}</Typography>:null}
          {!compact && job.summary?<Typography variant="body2">{job.summary}</Typography>:null}
          {ctaUrl && ctaLabel?(
            <Link href={ctaUrl} rel="noopener noreferrer" target="_blank" sx={{fontWeight:700}}>{ctaLabel}</Link>
          ):null}
        </Box>}];
    }
    const post=asPost(row,scope?.siteId??null);if(!post)return [];
    const compact=display!=='slider'&&(presentation==='list'||(presentation==='featured'&&index>0));
    return [{id:post.id,content:<VisualPostProvider post={post} siteId={scope?.siteId??null}>
      <Box component="article" sx={{...newsCardHover,display:'grid',gridTemplateColumns:compact?{xs:'minmax(0,1fr)',sm:'minmax(100px,30%) minmax(0,1fr)'}:'minmax(0,1fr)',gap:2,pb:3,borderBottom:1,borderColor:'divider',height:'100%',minWidth:0,'&:not(:has(img))':{gridTemplateColumns:'minmax(0,1fr)'},'& img':{width:'100%',height:compact?140:260,objectFit:'cover',borderRadius:2}}}>
        <Box data-image-hover={image_hover} sx={image_hover==='zoom'?containedImageHover:{overflow:'hidden',borderRadius:2}}><Link href={`/posts/${post.slug}`} aria-label={`Read ${post.title}`} sx={{display:'block'}}><FeaturedImageWidget compact/></Link></Box>
        <Box sx={{display:'grid',alignContent:'start',gap:1,minWidth:0}}><Typography component="h3" variant={compact?'h6':'h5'} sx={{lineHeight:1.4,fontWeight:750}}><Link href={`/posts/${post.slug}`} color="inherit" underline="hover">{post.title}</Link></Typography>
          {post.published_at?<Typography component="time" dateTime={post.published_at} variant="body2" color="text.secondary">{new Date(post.published_at).toLocaleDateString('en',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'})}</Typography>:null}
          {!compact?<PostExcerptWidget/>:null}
        </Box>
      </Box>
    </VisualPostProvider>}];
  });
  const label=source==='posts'?'News':source==='events'?'Events':source==='staff'?'Staff':source==='leadership'?'Leadership':source==='jobs'?'Jobs':'Pages';
  if(display==='slider')return <HorizontalCards items={cards} columns={columns??3} label={`${label} slider`}/>;
  if(carousel)return <ContentCarousel items={cards} label={`${label} carousel`}/>;
  return <Box role="list" aria-label={label} data-news-presentation={presentation} sx={{display:'grid',gridTemplateColumns:presentation==='list'?'minmax(0,1fr)':{xs:'minmax(0,1fr)',md:`repeat(${presentation==='featured'?2:columns??2},minmax(0,1fr))`},gap:3}}>{cards.map((card,index)=><Box role="listitem" key={card.id} sx={{minWidth:0,...(presentation==='featured'&&index===0?{gridRow:{md:`span ${Math.max(1,cards.length-1)}`}}:{})}}>{card.content}</Box>)}</Box>;
}

export function TaxonomyWidget({taxonomy_code,limit}:{taxonomy_code:string;limit:number}) {
 const scope=useContext(ScopeContext),state=useWidgetData({source:'taxonomy',taxonomy_code,limit:String(limit)});
 if(scope?.siteId===null)return <Typography>Categories from this Site appear here.</Typography>;
 if(!state.data)return <DataState {...state}/>;
 const terms=state.data.results.filter(row=>typeof row.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug));
 return <Box component="nav" aria-label={taxonomy_code==='tags'||taxonomy_code==='tag'?'Tags':'Categories'} sx={{display:'flex',gap:1,flexWrap:'wrap'}}>{terms.length?terms.map(term=><Link key={String(term.id)} href={taxonomy_code==='tags'||taxonomy_code==='tag'?`/posts?tag=${term.slug}`:`/posts/categories/${term.slug}`} underline="none" sx={{py:1,px:2,minHeight:44,display:'inline-flex',alignItems:'center',border:1,borderColor:'divider',borderRadius:999,fontWeight:600,transition:'background-color .2s ease, border-color .2s ease, color .2s ease','&:hover':{borderColor:'primary.main',bgcolor:'action.hover'},'&:focus-visible':{outline:'3px solid',outlineColor:'primary.main',outlineOffset:2}}}>{String(term.name)}</Link>):<Typography role="status" color="text.secondary">{taxonomy_code==='tags'||taxonomy_code==='tag'?'No published tags are available.':'No published categories are available.'}</Typography>}</Box>;
}

export function TaxonomyFilterWidget({taxonomy_code,limit}:{taxonomy_code:string;limit:number}) {
  const scope=useContext(ScopeContext);
  const key=taxonomy_code==="tags"||taxonomy_code==="tag"?"tag":"category";
  const state=useWidgetData({source:"taxonomy",taxonomy_code,limit:String(limit)},scope?.siteId!==null);
  if(scope?.siteId===null)return <Typography role="status" color="text.secondary">Filter by {key} · lists this Site’s published {key==="tag"?"tags":"categories"}</Typography>;
  if(!state.data)return <DataState {...state}/>;
  return <TextField select size="small" label={`Filter by ${key}`} value={scope?.filters[key]??""}
    onChange={event=>scope?.setFilter(key,event.target.value)}
    slotProps={{select:{native:true},inputLabel:{shrink:true}}} sx={{minWidth:{xs:"100%",sm:240},maxWidth:"100%"}}>
    <option value="">All {key==="tag"?"tags":"categories"}</option>
    {state.data.results.map(term=>typeof term.slug==="string"?<option key={String(term.id)} value={term.slug}>{String(term.name)}</option>:null)}
  </TextField>;
}

export function PostPreviewSelector() {
  const scope=useContext(ScopeContext);
  const current=useCurrentPost();
  const state=useWidgetData({source:"posts",limit:"20"});
  if(!state.data)return <DataState {...state}/>;
  const posts=state.data.results.map(row=>asPost(row,scope?.siteId??null)).filter((post):post is WidgetPost=>post!==null);
  return <TextField select size="small" slotProps={{select:{native:true},inputLabel:{shrink:true}}} label="Preview with post" value={current?.id??""} onChange={event=>scope?.selectPost(posts.find(post=>post.id===event.target.value)??null)}>
    <option value="">Choose a published Post</option>
    {posts.map(post=><option key={post.id} value={post.id}>{post.title}</option>)}
  </TextField>;
}

export function ContactFormWidget({form_code,submit_label}:{form_code:string;submit_label:string}) {
  const scope=useContext(ScopeContext);
  const [values,setValues]=useState({name:"",email:"",message:""});
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [sending,setSending]=useState(false);
  const [complete,setComplete]=useState(false);
  const [problem,setProblem]=useState("");
  const requestId=useRef<string|null>(null);
  const alive=useRef(true);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;controller.current?.abort();};},[]);
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(!scope?.pageId || scope.preview || sending)return;
    const invalid:Record<string,string>={};
    if(!values.name.trim())invalid.name="Enter your name.";
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))invalid.email="Enter a valid email address.";
    if(!values.message.trim())invalid.message="Enter a message.";
    setErrors(invalid);
    if(Object.keys(invalid).length)return;
    requestId.current??=crypto.randomUUID();
    controller.current=new AbortController();
    setSending(true);setProblem("");
    try{
      const response=await fetch(`/api/v1/site-context/contact/${scope.pageId}/${encodeURIComponent(form_code)}/`,{
        method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...values,request_id:requestId.current}),signal:controller.current.signal});
      if(!alive.current)return;
      if(response.status!==202)throw new Error(response.status===429?"Too many messages. Please try again later.":"Your message could not be accepted. Please retry.");
      setComplete(true);
    }catch(error){if(alive.current)setProblem(error instanceof Error?error.message:"The message could not be sent.");}
    finally{if(alive.current)setSending(false);}
  }
  if(complete)return <Alert severity="success" role="status">Your message has been received.</Alert>;
  const disabled=Boolean(scope?.preview || !scope?.pageId || sending);
  return <Box component="form" aria-label="Contact form" noValidate onSubmit={submit} sx={{display:"grid",gap:2}}>
    {([{key:"name",label:"Name",type:"text",max:200},{key:"email",label:"Email",type:"email",max:254},{key:"message",label:"Message",type:"text",max:5000}] as const).map(field=><TextField
      key={field.key} label={field.label} name={field.key} required type={field.type} value={values[field.key]}
      disabled={disabled} multiline={field.key==="message"} minRows={field.key==="message"?4:undefined}
      slotProps={{htmlInput:{maxLength:field.max}}} error={Boolean(errors[field.key])} helperText={errors[field.key]}
      onChange={event=>{requestId.current=null;setValues(current=>({...current,[field.key]:event.target.value}));}}/>)}
    {problem?<Alert severity="error">{problem}</Alert>:null}
    <Button type="submit" variant="contained" disabled={disabled}>{sending?"Sending…":submit_label}</Button>
    {scope?.preview?<Typography variant="caption">Messages are accepted from the published Page.</Typography>:null}
  </Box>;
}

export function BreadcrumbsWidget({pageTitle}:{pageTitle:string}) {
 const scope=useContext(ScopeContext),enabled=!!scope?.pageId&&uuid.test(scope.pageId)&&!scope.preview&&scope.siteId!==null;
 const state=useWidgetData({source:'breadcrumbs',...(scope?.pageId?{page_id:scope.pageId}:{})},enabled);
 const rows=state.data?.results.filter(row=>row.site===scope?.siteId&&typeof row.title==='string'&&typeof row.path==='string'&&/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/?)*$/.test(row.path))??[];
 const ancestors=rows.slice(0,-1).filter(row=>row.path!=='/');
 return (
  <Box
    component="nav"
    aria-label="Breadcrumb"
    sx={{
      display: "flex",
      alignItems: "center",
      gap: 0.75,
      flexWrap: "wrap",
      fontSize: "0.875rem",
      fontWeight: 500,
      letterSpacing: "0.01em",
      color: "text.secondary",
    }}
  >
    <Link href="/" underline="hover" color="inherit" sx={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>Home</Link>
    {ancestors.map((row) => (
      <Box key={String(row.path)} sx={{ display: "inline-flex", gap: 0.75, alignItems: "center", minWidth: 0 }}>
        <Box component="span" aria-hidden sx={{ opacity: 0.7, lineHeight: 1 }}>›</Box>
        <Link href={String(row.path)} underline="hover" color="inherit" sx={{ minHeight: 44, display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }}>{String(row.title)}</Link>
      </Box>
    ))}
    <Box component="span" aria-hidden sx={{ opacity: 0.7, lineHeight: 1 }}>›</Box>
    <Typography component="span" aria-current="page" color="text.primary" sx={{ m: 0, font: "inherit", fontWeight: 600, maxWidth: { xs: 180, sm: 360 }, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pageTitle}</Typography>
  </Box>
 );
}
