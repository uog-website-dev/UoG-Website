"use client";
import {APP_BASE_PATH} from "@/base-path";
import {useState} from "react";
import {useSiteQuery,useInvalidateSite} from "@/data/query-cache";
import {ApiError} from "@uog/api-client";
import {Alert,Box,Button,Checkbox,FormControlLabel,TextField,Typography} from "@mui/material";
import {loadMenuLocations,saveMenuLocation,publishMenuLocation,saveLocationMenus} from "@/app/sites/menu-actions";
import type {MenuRecord,MenuLocationRecord} from "@/app/sites/menu-actions";
import {unwrap} from "@/organizations/contract";

const MAX_LOCATION_MENUS = 12;
const MULTI_MENU_LOCATIONS = new Set(["header", "footer"]);

function locationError(error:unknown):string {
 if(error instanceof ApiError){
  if(error.status===409)return "Someone else changed this location. Reload and confirm your choice before trying again.";
  const details=error.details as {fields?:Record<string,unknown>}|null;
  if(details?.fields){const messages=Object.entries(details.fields).flatMap(([field,value])=>(Array.isArray(value)?value:[value]).filter((text):text is string=>typeof text==="string").map(text=>`${field}: ${text}`));if(messages.length)return messages.join(" ");}
 }
 return error instanceof Error?error.message:"The menu could not be placed here.";
}

function Slot({site,row,menus,enabled,canWrite,canPublish,onChanged,serverError}:{site:number;row:MenuLocationRecord;menus:MenuRecord[];enabled:boolean;canWrite:boolean;canPublish:boolean;onChanged:(updated:MenuLocationRecord,error?:string)=>void;serverError?:string}) {
 const multi=MULTI_MENU_LOCATIONS.has(row.location);
 const [selected,setSelected]=useState(row.draft_menu ?? ""),[replace,setReplace]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const initialColumns=row.draft_menus?.length?row.draft_menus:row.draft_menu?[row.draft_menu]:[];
 const [columns,setColumns]=useState<string[]>(initialColumns);
 const unsavedColumns=multi&&JSON.stringify(columns)!==JSON.stringify(initialColumns);
 const columnSelection=columns.filter(Boolean);
 const replacement=Boolean(
  multi
   ? columnSelection[0] && (row.draft_menu??row.published_menu) && columnSelection[0]!==(row.draft_menu??row.published_menu)
   : selected && (row.draft_menu??row.published_menu) && selected!==(row.draft_menu??row.published_menu),
 );
 async function run(publish:boolean){
  setBusy(true);setError("");
  let saved:MenuLocationRecord|undefined;
  try{
   let confirmed=row;
   if(multi&&publish){
    if(!row.version||JSON.stringify(columnSelection)!==JSON.stringify(row.draft_menus??[])){
     confirmed=unwrap(await saveLocationMenus(site,row.location as "header"|"footer",row.version,columnSelection,replace));
     // Preserve a successful save even if publication subsequently fails.
     saved=confirmed;
    }
    confirmed=unwrap(await publishMenuLocation(site,row.location,confirmed.version));
   }else{
    confirmed=unwrap(await (publish
     ? publishMenuLocation(site,row.location,row.version)
     : (multi
       ? saveLocationMenus(site,row.location as "header"|"footer",row.version,columnSelection,replace)
       : saveMenuLocation(site,row.location,row.version,selected||null,replace))));
   }
   onChanged(confirmed);
  }catch(e){const message=locationError(e);if(saved)onChanged(saved,message);else setError(message);}finally{setBusy(false);}
 }

 const name=(id:string|null)=>id?menus.find(m=>m.id===id)?.name ?? "Unavailable menu":"Unassigned";
 const publicLabel=multi&&row.published_menus?.length?row.published_menus.map(id=>name(id)).join(", "):name(row.published_menu);
 const slotNoun=row.location==="footer"?"column":"menu";
 return <Box component="section" aria-label={row.label} sx={{border:1,borderColor:"divider",borderRadius:2,p:2,display:"grid",gap:1.5,minWidth:0,alignContent:"start"}}>
  <Typography component="h3" variant="subtitle1">{row.label}</Typography>
  <Typography variant="body2" color="text.secondary">Public: {publicLabel}{row.is_published?"":" (default navigation)"}</Typography>
  {multi?<Box sx={{display:"grid",gap:1.5}}>
   <Typography variant="body2" color="text.secondary">
    {row.location==="footer"
      ? `Add up to ${MAX_LOCATION_MENUS} menus. Each menu becomes an equal-width column. Edit public headings on the Footer screen. Columns stack on mobile.`
      : `Add up to ${MAX_LOCATION_MENUS} menus. Top-level links from each menu appear in order in the site header.`}
   </Typography>
   {columns.map((id,index)=><Box key={index} sx={{display:"flex",gap:1,alignItems:"center",flexWrap:"wrap"}}>
    <TextField select label={`${row.label} ${slotNoun} ${index+1}`} size="small" value={id} onChange={event=>{const next=[...columns];next[index]=event.target.value;setColumns(next);setSelected(next[0]??"");setReplace(false);}} disabled={!enabled||!canWrite||busy} sx={{flex:"1 1 220px"}} slotProps={{select:{native:true},inputLabel:{shrink:true}}}>
     <option value="">Choose a menu</option>{id&&!menus.some(m=>m.id===id)?<option value={id}>Unavailable menu</option>:null}
     {menus.map(m=><option key={m.id} value={m.id} disabled={columns.includes(m.id)&&m.id!==id}>{m.name}{m.is_active?" (published)":" (not published)"}</option>)}
    </TextField>
    {canWrite?<><Button aria-label={`Move ${row.label} ${slotNoun} ${index+1} left`} disabled={!enabled||busy||index===0} onClick={()=>{const next=[...columns];[next[index-1],next[index]]=[next[index],next[index-1]];setColumns(next);setSelected(next[0]??"");setReplace(false);}}>Move left</Button><Button aria-label={`Remove ${row.label} ${slotNoun} ${index+1}`} disabled={!enabled||busy} onClick={()=>{const next=columns.filter((_,i)=>i!==index);setColumns(next);setSelected(next[0]??"");setReplace(false);}}>Remove</Button></>:null}
   </Box>)}
   {canWrite?<Button variant="outlined" sx={{justifySelf:"start"}} disabled={!enabled||busy||columns.length>=MAX_LOCATION_MENUS} onClick={()=>setColumns([...columns,""])}>Add {row.location==="footer"?"footer column":"header menu"}</Button>:null}
  </Box>:<>
  {row.location==="whoswho"?<Typography variant="body2" color="text.secondary">Links in the Who&apos;s Who portal header and footer. Leave unassigned to show Home, Directory, About, Apply and Track.</Typography>:null}
  <TextField select label={`${row.label} draft menu`} size="small" value={selected} onChange={event=>{setSelected(event.target.value);setReplace(false);}} disabled={!enabled||!canWrite||busy} slotProps={{select:{native:true},inputLabel:{shrink:true}}}>
   <option value="">Unassigned</option>{selected && !menus.some(m=>m.id===selected)?<option value={selected}>Unavailable menu</option>:null}
   {menus.map(m=><option key={m.id} value={m.id}>{m.name}{m.is_active?" (published)":" (not published)"}</option>)}
  </TextField>
  </>}
  {replacement?<FormControlLabel control={<Checkbox checked={replace} onChange={event=>setReplace(event.target.checked)} disabled={busy||!enabled||!canWrite}/>} label={`Replace current ${row.label} menu`}/>:null}
  <Box sx={{display:"flex",gap:1,flexWrap:"wrap"}}>
   {canWrite?<Button disabled={!enabled||busy||(replacement&&!replace)||(multi&&columns.some(id=>!id))} onClick={()=>void run(false)}>Save {row.label} draft</Button>:null}
   {canPublish?<Button variant="outlined" disabled={!enabled||busy||(multi?(columns.some(id=>!id)||(replacement&&!replace)||(unsavedColumns&&!canWrite)):!row.has_changes)} onClick={()=>void run(true)}>Publish {row.label}</Button>:null}
  </Box>
  {unsavedColumns?<Typography variant="caption">Publish {row.label} will save these changes and publish them.</Typography>:null}
  {multi&&!row.has_changes&&!unsavedColumns&&row.is_published?<Typography variant="caption">{row.label} is published. You can publish again to confirm the current assignment.</Typography>:null}
  {row.has_changes?<Typography variant="caption">This draft has not been published yet. Public navigation is unchanged.</Typography>:null}
  {error||serverError?<Alert severity="error">{error||serverError}</Alert>:null}
 </Box>;
}
export function MenuLocationPanel({site,menus,enabled,canWrite,canPublish}:{site:number;menus:MenuRecord[];enabled:boolean;canWrite:boolean;canPublish:boolean}){
 const invalidateSite=useInvalidateSite();
 const [slotErrors,setSlotErrors]=useState<Record<string,string>>({});
 const state=useSiteQuery(site,"menu-locations",{},async()=>({site,rows:unwrap(await loadMenuLocations(site))}),{enabled});
 const current=state.data?.site===site?state.data.rows:[];
 return <Box data-perf-pending={state.loading?"true":"false"} component="section" aria-label="Menu locations" sx={{display:"grid",gap:2}}>
  <Box sx={{display:"flex",gap:2,alignItems:{xs:"flex-start",sm:"center"},justifyContent:"space-between",flexWrap:"wrap"}}>
   <Box sx={{minWidth:0,flex:"1 1 320px"}}>
    <Typography component="h2" variant="h6">Menu locations</Typography>
    <Typography variant="body2" color="text.secondary">Choose which menus appear in each part of the public website. Save a draft, then publish it to update public navigation. Header and Footer accept several menus. Unassigning a location keeps the menu and its items.</Typography>
   </Box>
   <Box sx={{display:"flex",gap:1,flexWrap:"wrap"}}>
    {canWrite?<Button variant="outlined" component="a" href={enabled?`${APP_BASE_PATH}/sites/${site}/admin/menus/preview`:undefined} target="_blank" rel="noopener noreferrer" disabled={!enabled}>Preview draft navigation</Button>:null}
    <Button onClick={state.reload} disabled={state.loading||state.refreshing}>Refresh locations</Button>
   </Box>
  </Box>
  {state.refreshing?<Typography role="status" variant="caption" color="text.secondary">Refreshing menu locations…</Typography>:null}
  {state.loading?<Typography role="status" variant="body2" color="text.secondary">Loading menu locations…</Typography>:null}
  {state.error?<Alert severity="error">{state.error.message}</Alert>:null}
  {!state.loading && state.data?.site===site && current.length===0?<Typography variant="body2" color="text.secondary">This Site's template has no menu locations.</Typography>:null}
  <Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:"repeat(2,minmax(0,1fr))"},gap:2,alignItems:"start"}}>
   {current.map(row=><Slot key={`${site}:${row.location}:${row.version}`} site={site} row={row} menus={menus.filter(m=>m.site===site&&!m.is_global)} enabled={enabled&&!state.loading} canWrite={canWrite} canPublish={canPublish} serverError={slotErrors[`${site}:${row.location}`]} onChanged={(updated,error)=>{setSlotErrors(previous=>({...previous,[`${site}:${updated.location}`]:error??""}));state.setData(previous=>({site,rows:(previous?.site===site?previous.rows:[]).map(item=>item.location===updated.location?updated:item)}));invalidateSite(site,"menus");}}/>)}
  </Box>
 </Box>;
}
