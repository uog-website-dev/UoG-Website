"use client";
import {useEffect,useRef,useState} from "react";
import {Alert,Box,Button,Chip,CircularProgress,Paper,Typography,MenuItem,TextField} from "@mui/material";
import {APP_BASE_PATH} from "@/base-path";
import {HeroPreviewMedia, VisualLayoutView} from "@uog/ui";
import type {VisualLayout} from "@uog/types";
import {loadHomepageTemplates,prepareHomepageTemplate,applyHomepageTemplate} from "@/app/sites/homepage-template-actions";
import type {HomepageTemplate} from "@/app/sites/homepage-template-actions";
import {LazyMediaPickerDialog} from "./lazy-media-picker";
import {getSitePage,loadSitePages} from "@/app/sites/page-actions";
import type {SitePageRecord} from "@/app/sites/page-actions";
import type {MediaPickerResult} from "./media-picker-model";

function trimmedAlt(value:string|undefined){return (value??"").trim();}
function missingMediaSlots(slots:{code:string;label:string}[]|undefined,assets:Record<string,{asset_id:string;alt:string}>){
 return (slots??[]).filter(slot=>!assets[slot.code]?.asset_id||!trimmedAlt(assets[slot.code]?.alt));
}
function suggestedAlt(slotLabel:string,asset:MediaPickerResult){
 return trimmedAlt(asset.altText).slice(0,255)||slotLabel.slice(0,255)||trimmedAlt(asset.originalFilename).slice(0,255)||"Homepage image";
}
function explainActionError(error:{message?:string;details?:unknown}|undefined,fallback:string){
 const parts:string[]=[];
 if(error?.message)parts.push(error.message);
 const walk=(value:unknown)=>{
  if(typeof value==="string"&&value.trim())parts.push(value);
  else if(Array.isArray(value))value.forEach(walk);
  else if(value&&typeof value==="object")Object.values(value as Record<string,unknown>).forEach(walk);
 };
 walk(error?.details);
 return [...new Set(parts)].join(" ")||fallback;
}

export function HomepageTemplateCatalogue({siteId,canEdit,onChoose,onApplied}:{siteId:number;canEdit:boolean;onChoose?:(layout:VisualLayout,name:string)=>void;onApplied?:(page:SitePageRecord)=>void}){
 if(!canEdit)return <Alert severity="info">Page editing permission is required to browse homepage templates.</Alert>;
 return <Catalogue key={siteId} siteId={siteId} onChoose={onChoose} onApplied={onApplied}/>;
}
function SelectedPhoto({src,alt}:{src:string;alt:string}) {
 const [failed,setFailed]=useState(false);
 if(failed)return <Alert severity="warning">Photo preview unavailable. Choose another image.</Alert>;
 return <Box component="img" src={src} alt={alt} onError={()=>setFailed(true)}
   sx={{display:"block",width:"100%",height:"100%",objectFit:"cover"}}/>;
}

function TemplateCover({item}:{item:HomepageTemplate}) {
 const rows = item.available ? item.layout?.rows : undefined;
 const first = rows?.[0]?.columns[0]?.children[0];
 const cover = first?.type === "layout_slider" ? first.props.items[0]?.children[0] : first;
 const hero = cover?.type === "hero_image" ? cover.props : undefined;
 const reverse = hero?.layout === "split_reverse";
 const light = hero?.panel_tone === "mist" || hero?.panel_tone === "light";
 const surface = light ? "#edf3f7" : hero?.panel_tone === "brand" ? "#164b35" : "#102a43";
 return <Box aria-hidden="true" sx={{p:2,bgcolor:"action.hover"}}>
   <Box sx={{borderRadius:1.5,overflow:"hidden",bgcolor:"background.paper",height:140}}>
     {rows?.length ? <>
       <Box sx={{display:"flex",height:94,flexDirection:reverse?"row-reverse":"row",bgcolor:surface,color:light?"#102a43":"white"}}>
         <Box sx={{width:(hero?.media_ratio ?? 50)+"%",flexShrink:0,background:"linear-gradient(150deg, transparent 54%, #237a70 54%), linear-gradient(35deg,#316393 50%,#dcecf6 50%)",
           borderRadius:hero?.mask==="curve"?(reverse?"50% 0 0 50%":"0 50% 50% 0"):hero?.mask==="rounded"?2:0,
           clipPath:hero?.mask==="diagonal"?"polygon(0 0,100% 0,84% 100%,0 100%)":undefined}}/>
         <Box sx={{px:1.5,alignSelf:"center",fontSize:13,fontWeight:700,lineHeight:1.2,overflowWrap:"anywhere"}}>
           {hero?.title ?? item.name}
           <Box sx={{mt:1,width:36,height:4,bgcolor:"#eac466"}}/>
         </Box>
       </Box>
       <Box sx={{display:"grid",gap:0.6,p:1}}>
         {rows.slice(1,4).map(row=><Box key={row.id} sx={{display:"grid",gridTemplateColumns:row.ratios.map(n=>n+"fr").join(" "),gap:0.75}}>
           {row.columns.map(col=><Box key={col.id} sx={{bgcolor:row.style?.background==="mist"?"#98bcb7":"#ccd9e4",borderRadius:1,height:6}}/>)}
         </Box>)}
       </Box>
     </> : <Box sx={{height:"100%",border:"1px dashed",borderColor:"divider",display:"grid",placeItems:"center",color:"text.secondary"}}>{item.available?"Empty layout":"Preview unavailable"}</Box>}
   </Box>
 </Box>;
}

function Catalogue({siteId,onChoose,onApplied}:{siteId:number;onChoose?: (layout:VisualLayout,name:string)=>void;onApplied?:(page:SitePageRecord)=>void}){
 const [entries,setEntries]=useState<HomepageTemplate[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [selected,setSelected]=useState<string|null>(null),[width,setWidth]=useState(1200),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
 const [mode,setMode]=useState<"new"|"replace">("new"),[title,setTitle]=useState(""),[targetId,setTargetId]=useState(""),[drafts,setDrafts]=useState<SitePageRecord[]>([]);
 const [assets,setAssets]=useState<Record<string,{asset_id:string;alt:string}>>({}),[picking,setPicking]=useState<string|null>(null);
 const sequence=useRef(0),previewRef=useRef<HTMLDivElement>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;sequence.current++;};},[]);
 async function load(){const ticket=++sequence.current;setLoading(true);setError("");setEntries([]);setSelected(null);setConfirm(false);
 try{const result=await loadHomepageTemplates(siteId);if(!alive.current||ticket!==sequence.current)return;if(!result.ok)throw new Error(result.error.message);setEntries([...result.data].sort((a,b)=>Number(!!b.recommended)-Number(!!a.recommended)));}
 catch(e){if(alive.current&&ticket===sequence.current)setError(e instanceof Error?e.message:"Templates could not be loaded.");}
 finally{if(alive.current&&ticket===sequence.current)setLoading(false);}}
 useEffect(()=>{void load();if(onApplied){void Promise.all([loadSitePages(siteId,{status:"DRAFT",page:1,page_size:100,ordering:"title"}),loadSitePages(siteId,{status:"UNPUBLISHED",page:1,page_size:100,ordering:"title"})]).then(([draftResult,unpublishedResult])=>{if(!alive.current)return;if(!draftResult.ok||!unpublishedResult.ok){setError(!draftResult.ok?draftResult.error.message:unpublishedResult.ok?"":unpublishedResult.error.message);return;}setDrafts([...draftResult.data.results,...unpublishedResult.data.results].filter(page=>page.site===siteId&&!page.is_homepage));});}},[siteId]);
 async function choose(){const entry=entries.find(item=>item.id===selected);if(!entry||!entry.available||!onChoose)return;setBusy(true);setError("");
 try{const result=await ((entry.media_slots??[]).length?prepareHomepageTemplate(siteId,entry.id,entry.version,assets):prepareHomepageTemplate(siteId,entry.id,entry.version));if(!alive.current)return;if(!result.ok)throw new Error(explainActionError(result.error,"The template could not be prepared."));onChoose(result.data,entry.name);setConfirm(false);}
 catch(e){if(alive.current)setError(e instanceof Error?e.message:"The template could not be prepared.");}finally{if(alive.current)setBusy(false);}}
 async function apply(){const entry=entries.find(item=>item.id===selected);if(!entry||!entry.available||!onApplied)return;const replacing=mode==="replace";const draft=replacing?drafts.find(page=>page.id===targetId):undefined;if(replacing&&!draft){setError("Select an eligible draft to replace.");return;}setBusy(true);setError("");
 try{let ifMatch=replacing?draft?.etag:undefined;if(replacing&&draft&&!ifMatch&&draft.revision_number!==undefined)ifMatch=`"cms-content-${draft.id}-r${draft.revision_number}"`;if(replacing&&draft&&!ifMatch){const current=await getSitePage(siteId,draft.id);if(!current.ok)throw new Error(explainActionError(current.error,"The selected draft could not be loaded."));ifMatch=current.data.etag||(current.data.revision_number!==undefined?`"cms-content-${draft.id}-r${current.data.revision_number}"`:undefined);}if(replacing&&draft&&!ifMatch)throw new Error("The selected draft has no current revision tag. Reload the Page list and retry.");const result=await applyHomepageTemplate(siteId,{template_id:entry.id,version:entry.version,...((entry.media_slots??[]).length?{assets}:{}),mode,...(mode==="new"&&title?{title}:{}),...(replacing&&draft?{page_id:draft.id}:{})},globalThis.crypto.randomUUID(),ifMatch);if(!alive.current)return;if(!result.ok)throw new Error(explainActionError(result.error,"The template could not be applied."));onApplied(result.data);setConfirm(false);}
 catch(e){if(alive.current)setError(e instanceof Error?e.message:"The template could not be applied.");}finally{if(alive.current)setBusy(false);}}
 const entry=entries.find(item=>item.id===selected);
 const missingSlots=missingMediaSlots(entry?.media_slots,assets);
 const applyBlocked=busy||(mode==="replace"&&!targetId)||missingSlots.length>0;
 const applyHint=missingSlots.length?`Choose an image and keep alternative text for ${missingSlots.map(slot=>slot.label).join(" and ")} before applying.`:(mode==="replace"&&!targetId?(drafts.length?"Select an eligible draft to replace.":"No unpublished draft is available to replace. Create a new draft instead."):"");
 return <Box component="section" aria-label="Homepage starting templates" sx={{display:"grid",gap:2,minWidth:0}}>
 <Box><Typography variant="overline" color="primary">A starting point for your Site</Typography><Typography component="h2" variant="h5" fontWeight={800}>Homepage templates</Typography>
 <Typography color="text.secondary">Start from a ready-made layout. Previewing a template doesn't change anything.</Typography></Box>
 {loading?<Box role="status"><CircularProgress size={20}/> Loading templates...</Box>:null}
 {error?<Alert severity="error" action={<Button disabled={busy} onClick={()=>void load()}>Retry catalogue</Button>}>{error}</Alert>:null}
 <Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:"repeat(3,minmax(0,1fr))"},gap:2}}>
 {entries.map(item=><Paper key={item.id} variant="outlined" sx={{overflow:"hidden",borderRadius:3,borderColor:selected===item.id?"primary.main":"divider",display:"flex",flexDirection:"column"}}>
 <TemplateCover item={item}/>
 <Box sx={{p:2,display:"grid",gap:1,flex:1}}><Typography component="h3" variant="h6">{item.name}</Typography><Typography variant="body2" color="text.secondary">{item.description}</Typography>
 <Typography variant="caption">Version {item.version} {item.available && item.layout?.rows.length ? <> &middot; {item.layout.rows.length} sections &middot; {item.media_slots?.length ?? 0} images</> : null}</Typography>
 {item.recommended && <Typography color="primary" variant="body2" fontWeight={700}>Recommended for this Site</Typography>}
 <Chip size="small" label={item.available?"Compatible":"Unavailable"} color={item.available?"success":"default"} sx={{justifySelf:"start"}}/>
 {item.unavailable_reasons.map(reason=><Typography key={reason} variant="body2" color="error">{reason}</Typography>)}
 <Button variant={selected===item.id?"contained":"outlined"} disabled={!item.available||!item.layout||busy} onClick={()=>{if(selected!==item.id)setAssets({});setSelected(item.id);setConfirm(false);requestAnimationFrame(()=>previewRef.current?.focus());}}>Preview {item.name}</Button></Box></Paper>)}
 </Box>
 {entry?.layout&&entry.available?<Paper ref={previewRef} tabIndex={-1} variant="outlined" aria-label={`${entry.name} template preview`} sx={{p:{xs:1.5,md:3},borderRadius:3,minWidth:0,"&:focus-visible":{outline:"3px solid",outlineColor:"primary.main"}}}>
 <Box sx={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:1,mb:2}}><Box><Typography component="h3" variant="h6">{entry.name} preview</Typography><Typography variant="body2">Sample content only. Replace it with approved Site content before publishing.</Typography></Box><Box aria-label="Preview width" sx={{display:"flex",gap:1}}>{[[1200,"Desktop"],[390,"Mobile"]].map(([value,label])=><Button key={value} aria-pressed={width===value} onClick={()=>setWidth(Number(value))}>{label}</Button>)}</Box></Box>
 <Box sx={{maxWidth:width,width:"100%",mx:"auto",p:2,bgcolor:"background.default",border:"1px solid",borderColor:"divider",borderRadius:2,overflowWrap:"anywhere"}} onClickCapture={event=>{if((event.target as HTMLElement).closest("a"))event.preventDefault();}}>
 {entry.layout.rows.length?<HeroPreviewMedia.Provider value={new Map((entry.media_slots??[]).flatMap(slot=>{
   const asset=assets[slot.code];
   if(!asset)return [];
   const src=APP_BASE_PATH+"/sites/"+siteId+"/media/"+encodeURIComponent(asset.asset_id)+"/image?variant=display";
   return slot.node_ids.map(id=>[id,<SelectedPhoto key={src} src={src} alt={asset.alt}/>] as const);
 }))}>
   <VisualLayoutView layout={entry.layout} siteId={null} pageTitle={entry.name} viewportWidth={width}/>
 </HeroPreviewMedia.Provider>:<Box sx={{py:8,textAlign:"center"}}><Typography variant="h6">Your blank canvas</Typography><Typography color="text.secondary">An empty, valid layout ready for your first row.</Typography></Box>}</Box>
 {(entry.media_slots??[]).length?<Box sx={{mt:3,display:'grid',gap:2}}><Typography component="h4" variant="h6">Choose images from this Site</Typography><Typography variant="body2">Select a ready Site-owned image and describe it for each slot. The same asset can be reused without copying it.</Typography>{entry.media_slots!.map(slot=><Box key={slot.code} sx={{display:'flex',gap:2,alignItems:'start',flexWrap:'wrap'}}><Button variant="outlined" onClick={()=>setPicking(slot.code)}>{assets[slot.code]?`Change ${slot.label}`:`Choose ${slot.label}`}</Button>{assets[slot.code]?<TextField label={`${slot.label} alternative text`} value={assets[slot.code]!.alt??""} onChange={event=>setAssets(previous=>({...previous,[slot.code]:{...previous[slot.code]!,alt:event.target.value}}))} helperText="Required. A starting description is filled in when the library has none." inputProps={{maxLength:255}} sx={{flex:1,minWidth:220}}/>:null}</Box>)}</Box>:null}
 <LazyMediaPickerDialog open={picking!==null} siteId={siteId} title="Choose a homepage image" onCancel={()=>setPicking(null)} onConfirm={asset=>{if(picking){const slot=entry.media_slots?.find(item=>item.code===picking);setAssets(previous=>({...previous,[picking]:{asset_id:asset.assetId,alt:suggestedAlt(slot?.label??"",asset)}}));}setPicking(null);}}/>
 {onChoose?<Box sx={{mt:2}}>{confirm?<Alert severity="warning">Replace the current canvas with {entry.name}? Existing content remains recoverable through undo until save. Publication is unchanged.<Box sx={{display:"flex",gap:1,mt:1}}><Button variant="contained" disabled={busy||missingSlots.length>0} onClick={()=>void choose()}>{busy?"Preparing...":"Confirm template selection"}</Button><Button disabled={busy} onClick={()=>setConfirm(false)}>Cancel</Button></Box>{missingSlots.length?<Typography variant="body2" sx={{mt:1}}>Choose an image and keep alternative text for {missingSlots.map(slot=>slot.label).join(" and ")} before using this template.</Typography>:null}</Alert>:<Button variant="contained" disabled={busy} onClick={()=>setConfirm(true)}>Use {entry.name} in this draft</Button>}</Box>:onApplied?<Box sx={{mt:2,display:"grid",gap:1}}>{confirm?<Alert severity="warning">Apply {entry.name} as an editable Page draft? The published homepage will remain unchanged.<Box sx={{display:"grid",gap:1,mt:1}}><TextField select label="Draft action" value={mode} onChange={event=>{const next=event.target.value as "new"|"replace";setMode(next);if(next==="new")setTargetId("");else if(!targetId&&drafts.length===1)setTargetId(drafts[0]!.id);}}><MenuItem value="new">Create a new draft</MenuItem><MenuItem value="replace">Replace an existing draft</MenuItem></TextField>{mode==="new"?<TextField label="Draft title" value={title} onChange={event=>setTitle(event.target.value)} inputProps={{maxLength:255}}/>:<TextField select label="Draft to replace" value={targetId} onChange={event=>setTargetId(event.target.value)} helperText={drafts.length?undefined:"No unpublished draft is available to replace."}>{drafts.map(page=><MenuItem key={page.id} value={page.id}>{page.title}</MenuItem>)}</TextField>}{applyHint?<Typography variant="body2">{applyHint}</Typography>:null}<Box sx={{display:"flex",gap:1,flexWrap:"wrap"}}><Button variant="contained" disabled={applyBlocked} onClick={()=>void apply()}>{busy?"Applying...":"Confirm and open draft"}</Button><Button disabled={busy} onClick={()=>setConfirm(false)}>Cancel</Button></Box></Box></Alert>:<Button variant="contained" disabled={busy} onClick={()=>{setMode("new");setTargetId("");setConfirm(true);}}>Apply {entry.name} as draft</Button>}</Box>:<Typography sx={{mt:2}} variant="body2">Open an existing Page's Visual Builder to insert this template into an editable draft.</Typography>}
 </Paper>:null}
 </Box>;
}
