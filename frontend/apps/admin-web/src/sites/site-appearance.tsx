"use client";
import { PageHeader } from "@/page-header";

import {useEffect,useState} from "react";
import {Alert,Box,Button,CircularProgress,Divider,MenuItem,Paper,TextField,Typography,FormControl,FormControlLabel,FormHelperText,FormLabel,Radio,RadioGroup} from "@mui/material";
import {fieldErrorsFrom,FormErrorSummary,useConfirmDialog} from "@uog/ui";
import {PUBLIC_THEME_OPTIONS,publicThemeFor,presetColors,paletteError} from "@uog/ui/theme";
import {ThemeProvider} from "@mui/material/styles";
import type {SiteTheme, TitleBannerSettings, TitleBannerStyle} from "@uog/types";
import {getSite,updateSiteConfiguration} from "@/app/sites/actions";
import {deserializeApiError,unwrap} from "@/organizations/contract";
import {useSiteAdmin} from "./site-admin-frame";
import {useSiteDraftGuard} from "./site-draft-guard";
import {logoAssetId} from "./validation";
import {SiteImageField} from "./site-image-field";
import {TitleBannerFields} from "./title-banner-fields";
import {defaultTitleBannerSettings} from "./title-banner-defaults";

const colorLabels = {
  primary:"Primary buttons and links", dark:"Header, footer and hover",
  accent:"Accent buttons and highlights", background:"Page background", text:"Body text",
};
const bases = PUBLIC_THEME_OPTIONS.filter(o=>o.id!=="custom" && o.id!=="high-contrast");
type Values={colors:import("@uog/types").SiteColors;title:string;logo:string|null;theme:SiteTheme;banner:TitleBannerSettings};
function normalizeBanner(value:unknown):TitleBannerSettings {
  const fallback=defaultTitleBannerSettings();
  if(!value||typeof value!=="object")return fallback;
  const row=value as Partial<TitleBannerSettings>;
  const style=(input:unknown,base:TitleBannerStyle):TitleBannerStyle=>{
    if(!input||typeof input!=="object")return {...base};
    return {...base,...(input as TitleBannerStyle)};
  };
  return {
    scope:row.scope==="independent"?"independent":"shared",
    shared:style(row.shared,fallback.shared),
    page:style(row.page,fallback.page),
    post:style(row.post,fallback.post),
  };
}
export function SiteAppearancePanel() {
  const {site}=useSiteAdmin();
  return <AppearanceForm key={site.id} siteId={site.id} siteName={site.name}/>;
}
function AppearanceForm({siteId,siteName}:{siteId:number;siteName:string}) {
  const {confirm,dialog:confirmDialog}=useConfirmDialog();
  const [values,setValues]=useState<Values>({colors:presetColors("institutional"),title:"",logo:null,theme:"institutional",banner:defaultTitleBannerSettings()});
  const [saved,setSaved]=useState<Values|null>(null);
  const [etag,setEtag]=useState<string|null>(null);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
  const [attempt,setAttempt]=useState(0),[error,setError]=useState("");
  const [fields,setFields]=useState<Record<string,string>>({});
  const [message,setMessage]=useState("");
  const colorError=values.theme==="custom"?paletteError(values.colors):"";
  const dirty=saved!==null&&JSON.stringify(values)!==JSON.stringify(saved);
  useSiteDraftGuard(dirty);
  useEffect(()=>{
    if(!dirty)return;
    const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",guard);
    return ()=>window.removeEventListener("beforeunload",guard);
  },[dirty]);
  useEffect(()=>{
    let active=true;setLoading(true);setError("");setMessage("");
    void getSite(siteId).then(result=>{
      const current=unwrap(result);if(!active)return;
      if(current.data.id!==siteId)throw new Error("Appearance does not belong to this Site.");
      const config=current.data.configuration;
      const next={colors:config.presentation.colors??presetColors(config.presentation.theme==="high-contrast"?"institutional":config.presentation.theme),title:config.identity.display_name??"",logo:logoAssetId(config.identity.logo_ref),theme:config.presentation.theme,banner:normalizeBanner(config.presentation.banner)};
      setValues(next);setSaved(next);setEtag(current.etag);
    }).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Appearance could not be loaded.");})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[siteId,attempt]);
  async function save(event:React.FormEvent) {
    event.preventDefault();if(saving||colorError)return;
    setSaving(true);setError("");setFields({});setMessage("");
    const changes={
      identity:{display_name:values.title.trim()||null,logo_ref:values.logo},
      presentation:{theme:values.theme,...(values.theme==="custom"?{colors:values.colors}:{}),banner:values.banner},
    };
    try {
      // Fresh strong ETag at write time — same pattern as Site form — so a long
      // edit session does not fail against the ETag from the initial page load.
      const fresh=unwrap(await getSite(siteId));
      if(fresh.data.id!==siteId)throw new Error("Appearance does not belong to this Site.");
      let writeEtag=fresh.etag ?? etag;
      if(!writeEtag)throw new Error("Could not confirm the latest version of these settings. Reload the page and try again.");
      setEtag(writeEtag);

      let result=await updateSiteConfiguration(siteId,writeEtag,changes);
      if(!result.ok && [409,412,428].includes(result.error.status)){
        const again=unwrap(await getSite(siteId));
        writeEtag=again.etag ?? null;
        if(!writeEtag)throw new Error("Could not confirm the latest version of these settings. Reload the page and try again.");
        setEtag(writeEtag);
        result=await updateSiteConfiguration(siteId,writeEtag,changes);
      }
      if(!result.ok){
        setFields(fieldErrorsFrom(deserializeApiError(result.error)));
        throw new Error([409,412,428].includes(result.error.status)
          ? "Appearance changed in another session. Your edits are preserved. Reload current settings before saving again."
          : result.error.message);
      }
      const current=result.data;if(current.data.id!==siteId)throw new Error("Unexpected Site response.");
      const config=current.data.configuration;
      const next={colors:config.presentation.colors??presetColors(config.presentation.theme==="high-contrast"?"institutional":config.presentation.theme),title:config.identity.display_name??"",logo:logoAssetId(config.identity.logo_ref),theme:config.presentation.theme,banner:normalizeBanner(config.presentation.banner)};
      setValues(next);setSaved(next);setEtag(current.etag);
      setMessage("Appearance saved for this Site. Public pages and posts update on reload or when their tab returns to the foreground.");
    } catch(cause){setError(cause instanceof Error?cause.message:"Save failed. Your edits are preserved; try again.");}
    finally{setSaving(false);}
  }
  if(loading)return <Box role="status" sx={{display:"flex",gap:2,alignItems:"center"}}><CircularProgress size={24}/>Loading appearance…</Box>;
  if(!saved)return <Alert severity="error" action={<Button onClick={()=>setAttempt(v=>v+1)}>Retry</Button>}>{error}</Alert>;
  const editingStyle=values.banner.scope==="shared"?"shared":"page";
  return <>
  <Paper component="form" variant="outlined" onSubmit={save} sx={{p:{xs:2,md:4},maxWidth:960,display:"grid",gap:3}}>
    <PageHeader title="Appearance" description={`Site title, logo and colours of the public website for ${siteName}.`}/>
    {error?<Alert severity="error">{error}</Alert>:null}
    <FormErrorSummary errors={fields}/>
    {message?<Alert severity="success" role="status">{message}</Alert>:null}
    <TextField id="site-appearance-title" label="Public Site title" value={values.title} disabled={saving} onChange={e=>setValues(v=>({...v,title:e.target.value}))} error={Boolean(fields["identity.display_name"])} helperText={fields["identity.display_name"]??"Leave blank to use the Site name."}/>
    <SiteImageField siteId={siteId} label="Site logo" optional canUpload editAltText={false} disabled={saving} value={{assetId:values.logo,alt:values.title||siteName}} onChange={next=>setValues(v=>({...v,logo:next.assetId}))} helperText={fields["identity.logo_ref"]??"Choose a ready image from this Site’s Media Library. Without a logo, the approved University of Gondar logo is used."}/>
    <FormControl error={Boolean(fields["presentation.theme"])} disabled={saving}>
      <FormLabel id="site-appearance-theme">Public website theme</FormLabel>
      <RadioGroup aria-labelledby="site-appearance-theme" value={values.theme} onChange={e=>setValues(v=>({...v,theme:e.target.value as SiteTheme}))} sx={{display:"grid",gridTemplateColumns:{xs:"1fr",sm:"1fr 1fr"},gap:1.5,mt:1}}>
        {PUBLIC_THEME_OPTIONS.map(option=><Paper key={option.id} variant="outlined" sx={{p:1.5,borderWidth:values.theme===option.id?2:1,borderColor:values.theme===option.id?"primary.main":"divider"}}>
          <FormControlLabel value={option.id} control={<Radio/>} sx={{m:0,alignItems:"flex-start",width:"100%"}} label={<Box>
            <Typography fontWeight={700}>{option.label}</Typography><Typography variant="body2" color="text.secondary">{option.description}</Typography>
            <Box aria-hidden sx={{display:"flex",gap:.75,mt:1}}>{(option.id==="custom"?Object.values(values.colors):option.colours).map((colour,index)=><Box key={index} sx={{width:24,height:24,bgcolor:colour,border:"1px solid #c5cbd1",borderRadius:1}}/>)}</Box>
          </Box>}/>
        </Paper>)}
      </RadioGroup>
      <FormHelperText>{fields["presentation.theme"]??"Applies to this Site’s public website, Builder canvas and preview. Administration appearance stays unchanged."}</FormHelperText>
    </FormControl>
    {values.theme==="custom" && <Paper component="fieldset" variant="outlined" disabled={saving} sx={{p:2,minWidth:0,m:0}}>
      <Typography component="legend" fontWeight={700}>Custom colors</Typography>
      <Box sx={{display:"flex",alignItems:"center",gap:1,flexWrap:"wrap",mb:2}}>
        <Typography variant="body2">Start from</Typography>
        {bases.map(option=><Button type="button" variant="outlined" size="small" key={option.id}
          onClick={()=>setValues(v=>({...v,colors:presetColors(option.id)}))}>{option.label.split(" \u00b7 ").pop()}</Button>)}
      </Box>
      <Box sx={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,210px),1fr))",gap:2}}>
        {(Object.keys(colorLabels) as Array<keyof typeof colorLabels>).map(key=>
          <Box key={key} component="label" sx={{display:"flex",alignItems:"center",gap:1.5,cursor:"pointer"}}>
            <input type="color" aria-label={colorLabels[key]} value={values.colors[key]} list={"palette-"+key}
              style={{height:46,width:52,border:0,padding:0,background:"transparent",cursor:"pointer"}}
              onChange={event=>{const color=event.target.value.toUpperCase();setValues(v=>({...v,colors:{...v.colors,[key]:color}}));}}/>
            <datalist id={"palette-"+key}>{bases.map(o=><option key={o.id} value={presetColors(o.id)[key]}>{o.label}</option>)}</datalist>
            <Box><Typography variant="body2">{colorLabels[key]}</Typography><Typography variant="caption" color="text.secondary">{values.colors[key]}</Typography></Box>
          </Box>)}
      </Box>
      {colorError && <Alert severity="warning" sx={{mt:2}}>{colorError} The preview uses Forest Green until contrast is restored.</Alert>}
    </Paper>}
    <ThemeProvider theme={publicThemeFor(values.theme, values.colors)}>
      <Paper component="section" aria-label="Public theme preview" variant="outlined" sx={{overflow:"hidden",bgcolor:"background.default",color:"text.primary"}}>
        <Box sx={{p:2,bgcolor:"primary.dark",color:"#ffffff",borderBottom:3,borderColor:"secondary.main"}}><Typography fontWeight={700}>{values.title||siteName}</Typography></Box>
        <Box sx={{p:2,display:"flex",gap:2,flexWrap:"wrap",alignItems:"center"}}><Typography>Public content preview</Typography><Button type="button" variant="contained">Primary action</Button><Button type="button" variant="contained" color="secondary">{values.theme==="custom"?"Accent action":"Gold accent"}</Button><Button type="button">Example link</Button></Box>
      </Paper>
    </ThemeProvider>
    <Divider/>
    <Box>
      <Typography component="h2" variant="h5">Content title banners</Typography>
      <Typography color="text.secondary" sx={{mt:0.5}}>Default banner for published pages and posts. Individual items can override this.</Typography>
    </Box>
    <TextField
      select
      label="Page and post banner settings"
      value={values.banner.scope}
      disabled={saving}
      onChange={(event)=>setValues((current)=>({
        ...current,
        banner:{
          ...current.banner,
          scope:event.target.value as TitleBannerSettings["scope"],
        },
      }))}
      helperText="Shared applies one style to both. Independent lets pages and posts differ."
    >
      <MenuItem value="shared">Shared global settings</MenuItem>
      <MenuItem value="independent">Independent page and post settings</MenuItem>
    </TextField>
    {values.banner.scope==="shared" ? (
      <TitleBannerFields
        siteId={siteId}
        heading="Shared banner"
        disabled={saving}
        value={values.banner.shared}
        onChange={(shared)=>setValues((current)=>({...current,banner:{...current.banner,shared,page:shared,post:shared}}))}
      />
    ) : (
      <>
        <TitleBannerFields
          siteId={siteId}
          heading="Page banner"
          disabled={saving}
          value={values.banner.page}
          onChange={(page)=>setValues((current)=>({...current,banner:{...current.banner,page}}))}
        />
        <TitleBannerFields
          siteId={siteId}
          heading="Post banner"
          disabled={saving}
          value={values.banner.post}
          onChange={(post)=>setValues((current)=>({...current,banner:{...current.banner,post}}))}
        />
      </>
    )}
    <Box sx={{display:"flex",flexWrap:"wrap",gap:2}}>
      <Button type="submit" variant="contained" disabled={saving||!!colorError||!dirty||!etag}>{saving?"Saving…":"Save appearance"}</Button>
      <Button disabled={saving} onClick={()=>{void (async()=>{if(!dirty||await confirm({title:"Discard unsaved changes?",description:"Discard unsaved appearance changes and reload?",confirmLabel:"Reload",confirmColor:"error"}))setAttempt(v=>v+1);})();}}>Reload current settings</Button>
    </Box>
    <Typography variant="caption" color="text.secondary">Editing {editingStyle} defaults. Existing published content using the global banner updates automatically after save.</Typography>
  </Paper>
  {confirmDialog}
  </>;
}
