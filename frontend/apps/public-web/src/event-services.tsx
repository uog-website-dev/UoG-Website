"use client";

import { revealOnScroll } from "./event-reveal";

import {useEffect, useState} from "react";
import {Box, Button, MenuItem, TextField, Typography} from "@mui/material";
import {publicFetchInit} from "@uog/ui";
import type {SiteEventRecord} from "@uog/types";
import {PublicEventRegistrationForm} from "./public-event-registration";
import {BadgeLookupForm} from "./public-event-badge";

import { EventPhotoViewer, type PublicGalleryImage } from "./event-photo-viewer";
const section = {scrollMarginTop:150, py:{xs:3,md:5}, borderTop:"1px solid",borderColor:"divider",minWidth:0,overflowWrap:"anywhere"};

function Gallery({event}:{event:SiteEventRecord}) {
  const [photos,setPhotos]=useState<PublicGalleryImage[]>();
  const [index,setIndex]=useState<number|null>(null);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  const path="/events/"+encodeURIComponent(event.slug);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/v1/site-context"+path+"/gallery/",{...publicFetchInit(),signal:controller.signal})
      .then(async response=>{
        if(!response.ok) throw Error();
        const rows=await response.json();
        if(!Array.isArray(rows)) throw Error();
        if(!controller.signal.aborted) setPhotos(rows.slice(0,6));
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[path,retry]);
  if(failed)return <Box role="alert">Gallery unavailable. <Button onClick={()=>{setFailed(false);setRetry(n=>n+1)}}>Retry</Button></Box>;
  if(!photos)return <Typography role="status">Loading gallery...</Typography>;
  if(!photos.length)return <Typography>No published photos yet.</Typography>;
  return <>
    <Box sx={{display:"grid",gap:{xs:1.5,sm:2.5},gridTemplateColumns:{xs:"repeat(2,minmax(0,1fr))",md:"repeat(3,minmax(0,1fr))"}}}>
      {photos.map((photo,i)=><Box component="figure" ref={revealOnScroll} key={photo.id} sx={{m:0,minWidth:0}}>
        <Box component="button" type="button" aria-label={"Open photo "+(i+1)+" of "+photos.length+": "+(photo.alt_text||photo.caption||event.title)}
          onClick={()=>setIndex(i)}
          sx={{display:"block",width:"100%",p:0,border:0,borderRadius:2,overflow:"hidden",cursor:"zoom-in",
            "&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:3},
            "@media (prefers-reduced-motion: no-preference)":{"& img":{transition:"transform .3s"},"&:hover img":{transform:"scale(1.05)"}}}}>
          <Box component="img" src={photo.thumbnail_url} alt={photo.alt_text||""} loading="lazy" sx={{width:"100%",aspectRatio:"4/3",objectFit:"cover",display:"block"}}/>
        </Box>
        <Typography variant="overline" color="primary.main" sx={{display:"block",fontSize:{xs:10,sm:12},lineHeight:1.4,mt:1}}>{photo.session_title||event.category_name}</Typography>
        <Typography component="figcaption" fontWeight={650} sx={{fontSize:{xs:14,sm:16},lineHeight:1.35,mt:.5}}>{photo.caption||event.title}</Typography>
      </Box>)}
    </Box>
    <EventPhotoViewer visibleGallery={photos} lightboxIndex={index} setLightboxIndex={setIndex}/>
    <Button href={path+"?tab=gallery"}>View full gallery</Button>
  </>;
}

function Picker({events,label,onSelect,value}:{events:SiteEventRecord[];label:string;onSelect:(id:string)=>void;value:string}){
  return <TextField select fullWidth label={label} value={value} onChange={e=>onSelect(e.target.value)} sx={{my:2,maxWidth:580,"& .MuiSelect-select":{whiteSpace:"normal",overflowWrap:"anywhere"}}}>
    {events.map(event=><MenuItem sx={{whiteSpace:"normal",overflowWrap:"anywhere"}} key={event.id} value={event.id}>{event.title}</MenuItem>)}
  </TextField>;
}

export function EventServices({events}:{events:SiteEventRecord[]}) {
  const galleries=events.filter(e=>e.sections?.gallery);
  const tickets=events.filter(e=>e.registration_required);
  const [photoId,setPhotoId]=useState("");
  const [eventId,setEventId]=useState("");
  const [badgeId,setBadgeId]=useState("");
  const gallery=galleries.find(e=>e.id===photoId)??galleries[0];
  const selected=tickets.find(e=>e.id===eventId)??tickets.find(e=>e.accepts_registration)??tickets[0];
  const badge=tickets.find(e=>e.id===badgeId)??selected;
  return <>
    <Box component="section" id="gallery" sx={section}>
      <Typography color="primary.main" variant="overline">Photo archive</Typography>
      <Typography component="h2" ref={revealOnScroll} variant="h4" fontWeight={750}>Event gallery</Typography>
      {gallery?<>
        <Picker events={galleries} label="Gallery event" value={gallery.id} onSelect={setPhotoId}/>
        <Gallery key={gallery.id} event={gallery}/>
      </>:<Typography>No photo galleries for these results. <Button href="/events?tab=past#gallery">Browse past events</Button></Typography>}
    </Box>
    <Box component="section" id="registration" ref={revealOnScroll} sx={section}>
      <Typography component="h2" variant="h4" fontWeight={750}>Participant registration</Typography>
      {selected?<Box sx={{display:"grid",gap:3,gridTemplateColumns:{xs:"minmax(0,1fr)",md:"minmax(0,3fr) minmax(0,2fr)"}}}>
        <Box sx={{minWidth:0}}>
          <Picker events={tickets} label="Registration event" value={selected.id} onSelect={id=>{setEventId(id);setBadgeId(id)}}/>
          <PublicEventRegistrationForm key={selected.id} event={selected}/>
        </Box>
        <Box sx={{alignSelf:"start",mt:2,p:3,bgcolor:"action.hover",borderRadius:2}}>
          <Typography variant="overline">Selected event</Typography>
          <Typography variant="h5" component="h3">{selected.title}</Typography>
          <Typography>{selected.venue}</Typography>
          {selected.sections?.schedule && <Button href={"/events/"+encodeURIComponent(selected.slug)+"?tab=schedule"}>View session schedule</Button>}
          <Typography sx={{mt:2}}>After confirmation, save your private badge code. Use it with your registration email to retrieve your QR badge.</Typography>
        </Box>
      </Box>:<Typography>No events in these results require registration.</Typography>}
    </Box>
    <Box id="badges" ref={revealOnScroll} component="section" sx={{...section,maxWidth:720,mx:"auto",width:"100%"}}>
      <Typography component="h2" variant="h4" fontWeight={750}>Find your badge</Typography>
      <Typography>Choose your event from these results. For an earlier event, <a href="/events?tab=past">browse past events</a>.</Typography>
      {badge && <>
        <Picker events={tickets} label="Badge event" value={badge.id} onSelect={setBadgeId}/>
        <BadgeLookupForm key={badge.id} slug={badge.slug}/>
      </>}
    </Box>
  </>;
}
