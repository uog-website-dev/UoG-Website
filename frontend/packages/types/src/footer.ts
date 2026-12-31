/** Footer content is Site-owned; links come from its published Footer menu. */
export const FOOTER_SOCIAL_PLATFORMS=["x","youtube","facebook","linkedin","telegram","tiktok","instagram"] as const;
export type FooterSocialPlatform=typeof FOOTER_SOCIAL_PLATFORMS[number];
export const FOOTER_SOCIAL_FLOAT_SIDES=["left","right"] as const;
export type FooterSocialFloatSide=typeof FOOTER_SOCIAL_FLOAT_SIDES[number];
export const FOOTER_SOCIAL_FLOAT_ALIGNS=["top","middle","bottom"] as const;
export type FooterSocialFloatAlign=typeof FOOTER_SOCIAL_FLOAT_ALIGNS[number];
export const FOOTER_CTA_LIMIT=6;
export interface FooterColumn {
 /** Site-owned menu that supplies the links; null keeps an empty column. */
 menu:string|null;
 /** Public heading, independent of the internal menu name. */
 heading:string;
 description:string;
}
export interface FooterLegalLink {label:string;url:string;}
export interface FooterCtaLink {label:string;url:string;}
export interface SiteFooterSettings {
 legal_links:FooterLegalLink[];
 cta_links:FooterCtaLink[];
 newsletter_label:string;newsletter_url:string;support_label:string;support_url:string;
 description:string;address:string;email:string;phone:string;links_heading:string;
 highlight_label:string;highlight_url:string;copyright_text:string;
 /** Optional footer background; blank inherits theme primary.dark. */
 background_color:string;
 social_links:{platform:FooterSocialPlatform;url:string}[];
 social_float_enabled:boolean;
 social_float_side:FooterSocialFloatSide;
 social_float_align:FooterSocialFloatAlign;
 columns:FooterColumn[];
}
const HEX_COLOUR=/^#[0-9A-Fa-f]{6}$/;
const COLUMN_MENU=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CTA_PATH=/^\/(?!\/)(?!\\)[A-Za-z0-9\-._~%!$&'()*+,;=:@/?#]*$/;
export function defaultSiteFooter():SiteFooterSettings {
 return {legal_links:[],cta_links:[],newsletter_label:"",newsletter_url:"",support_label:"",support_url:"",description:"",address:"",email:"",phone:"",links_heading:"Explore",highlight_label:"",highlight_url:"",copyright_text:"\u00a9 {year} {site}. All rights reserved.",background_color:"",social_links:[],social_float_enabled:true,social_float_side:"left",social_float_align:"middle",columns:[]};
}
export function safeFooterUrl(value:unknown,httpsOnly=false):string|null {
 if(typeof value!=="string"||value.length>2048||!value||/[\u0000-\u0020\u007f\\]/.test(value)||/%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|25)/i.test(value)||/%(?![0-9a-f]{2})/i.test(value))return null;
 try{const url=new URL(value);return (!url.username&&!url.password&&(httpsOnly?url.protocol==="https:":["https:","http:"].includes(url.protocol)))?value:null;}catch{return null;}
}
/** CTA destinations: a same-site path, or a safe HTTP/HTTPS URL. */
export function safeFooterCtaUrl(value:unknown):string|null {
 if(typeof value!=="string")return null;
 const href=value.trim();
 if(!href||href.length>2048||/[\u0000-\u0020\u007f\\]/.test(href)||/%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|25)/i.test(href)||/%(?![0-9a-f]{2})/i.test(href))return null;
 if(href.startsWith("/"))return CTA_PATH.test(href)?href:null;
 return safeFooterUrl(href);
}
function parseCtaLinks(value:unknown):FooterCtaLink[] {
 if(!Array.isArray(value))return [];
 const seen=new Set<string>();
 return value.slice(0,FOOTER_CTA_LIMIT).flatMap(item=>{
  if(!item||typeof item!=="object")return [];
  const link=item as {label?:unknown;url?:unknown};
  if(typeof link.label!=="string"||!link.label.trim()||link.label.length>80)return [];
  const url=safeFooterCtaUrl(link.url);if(!url)return [];
  const label=link.label.trim();const key=label.toLowerCase();
  if(seen.has(key))return [];
  seen.add(key);return [{label,url}];
 });
}
export function footerSettingsFrom(value:unknown):SiteFooterSettings {
 const result=defaultSiteFooter();if(!value||typeof value!=="object")return result;
 const row=value as Record<string,unknown>;
 for(const [key,max] of Object.entries({newsletter_label:120,newsletter_url:2048,support_label:120,support_url:2048,description:600,address:300,email:254,phone:48,links_heading:80,highlight_label:80,highlight_url:2048,copyright_text:300})){
  const content=row[key];if(typeof content==="string"&&content.length<=max)(result as unknown as Record<string,unknown>)[key]=content;
 }
 if(typeof row.background_color==="string"&&(row.background_color===""||HEX_COLOUR.test(row.background_color))){
  result.background_color=row.background_color?row.background_color.toUpperCase():"";
 }
 result.newsletter_url=safeFooterUrl(result.newsletter_url,true)??"";result.support_url=safeFooterUrl(result.support_url,true)??"";
 result.highlight_url=safeFooterUrl(result.highlight_url)??safeFooterCtaUrl(result.highlight_url)??"";
 result.cta_links=parseCtaLinks(row.cta_links);
 // Older publications stored one featured/radio link. Surface it as the first CTA
 // until the Site saves the new button list.
 if(!Array.isArray(row.cta_links)&&result.highlight_label.trim()&&result.highlight_url){
  result.cta_links=[{label:result.highlight_label.trim(),url:result.highlight_url}];
 }
 if(typeof row.social_float_enabled==="boolean")result.social_float_enabled=row.social_float_enabled;
 if(typeof row.social_float_side==="string"&&(FOOTER_SOCIAL_FLOAT_SIDES as readonly string[]).includes(row.social_float_side))result.social_float_side=row.social_float_side as FooterSocialFloatSide;
 if(typeof row.social_float_align==="string"&&(FOOTER_SOCIAL_FLOAT_ALIGNS as readonly string[]).includes(row.social_float_align))result.social_float_align=row.social_float_align as FooterSocialFloatAlign;
 const seenLegal=new Set<string>();
 result.legal_links=Array.isArray(row.legal_links)?row.legal_links.slice(0,10).flatMap(item=>{
  if(!item||typeof item!=="object")return [];
  const link=item as {label?:unknown;url?:unknown};
  if(typeof link.label!=="string"||!link.label.trim()||link.label.length>80||typeof link.url!=="string")return [];
  const url=safeFooterUrl(link.url);if(!url||seenLegal.has(link.label))return [];
  seenLegal.add(link.label);return [{label:link.label.trim(),url}];
 }):[];
 result.columns=Array.isArray(row.columns)?row.columns.slice(0,4).flatMap(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))return [];
  const column=item as {menu?:unknown;heading?:unknown;description?:unknown};
  if(typeof column.heading!=="string"||column.heading.length>80||typeof column.description!=="string"||column.description.length>300)return [];
  return [{menu:typeof column.menu==="string"&&COLUMN_MENU.test(column.menu)?column.menu:null,heading:column.heading,description:column.description}];
 }):[];
 const seen=new Set<string>();
 result.social_links=Array.isArray(row.social_links)?row.social_links.slice(0,7).flatMap(item=>{
  if(!item||typeof item!=="object")return [];
  const link=item as {platform:FooterSocialPlatform;url:unknown};const url=safeFooterUrl(link.url,true);
  if(!FOOTER_SOCIAL_PLATFORMS.includes(link.platform)||seen.has(link.platform)||!url)return [];
  seen.add(link.platform);return [{platform:link.platform,url}];
 }):[];
 return result;
}
