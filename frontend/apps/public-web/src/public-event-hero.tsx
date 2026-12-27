"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { publicFetchInit } from "@uog/ui";
import type { SiteEventRecord } from "@uog/types";
import { EventCountdown } from "@/public-event-countdown";
import {
  ArrowIcon, MOTION, PointerLight, ScrollCue, SlideProgress, carouselControls, ctaOnDark, rise,
  useHeroPointer, usePrefersReducedMotion,
} from "@/public-motion";

const ROTATE_MS = 7000;

function safeRows(value: unknown): SiteEventRecord[] {
  if (!value || typeof value !== "object") return [];
  const rows = (value as { results?: unknown }).results;
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is SiteEventRecord => (
    !!row && typeof row === "object"
    && typeof (row as SiteEventRecord).id === "string"
    && typeof (row as SiteEventRecord).slug === "string"
    && typeof (row as SiteEventRecord).title === "string"
    && !("organizer_email" in (row as object))
  ));
}

export function heroWhen(event: SiteEventRecord): string {
  if (!event.starts_at) return "Date to be announced";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: event.timezone || undefined,
    }).format(new Date(event.starts_at));
  } catch {
    return new Date(event.starts_at).toLocaleString();
  }
}

/** Featured Events slider. Falls back to the next upcoming Events when none are featured. */
export function PublicEventHeroSlider() {
  const theme = useTheme();
  const [slides, setSlides] = useState<SiteEventRecord[] | null>(null);
  const [featured, setFeatured] = useState(true);
  const [index, setIndex] = useState(0);
  const [manualPause,setManualPause] = useState(false);
  const [hover,setHover] = useState(false);
  const [focused,setFocused] = useState(false);
  const paused = manualPause || hover || focused;
  const reducedMotion = usePrefersReducedMotion();
  const pointer = useHeroPointer<HTMLElement>(reducedMotion);

  useEffect(() => {
    const controller = new AbortController();
    const base = "/api/v1/site-context/events/?lifecycle=directory_upcoming&page=1";
    async function load() {
      try {
        const featuredResponse = await fetch(`${base}&featured=1&page_size=6`, { ...publicFetchInit(), signal: controller.signal });
        const featuredRows = featuredResponse.ok ? safeRows(await featuredResponse.json()) : [];
        if (featuredRows.length) {
          setFeatured(true);
          setSlides(featuredRows);
          return;
        }
        const upcomingResponse = await fetch(`${base}&page_size=3`, { ...publicFetchInit(), signal: controller.signal });
        const upcomingRows = upcomingResponse.ok ? safeRows(await upcomingResponse.json()) : [];
        setFeatured(false);
        setSlides(upcomingRows);
      } catch {
        if (!controller.signal.aborted) setSlides([]);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const count = slides?.length ?? 0;
  // The progress bar advances slides; this timer only covers browsers that
  // never fire animationend.
  useEffect(() => {
    if (count < 2 || paused || reducedMotion) return;
    const id = window.setTimeout(() => setIndex((value) => (value + 1) % count), ROTATE_MS + 1500);
    return () => window.clearTimeout(id);
  }, [count, paused, reducedMotion, index]);

  if (!slides || slides.length === 0) return null;

  const go = (next: number) => setIndex((next + slides.length) % slides.length);
  const accent = theme.palette.primary.main;
  const controls = carouselControls((delta) => go(index + delta));

  return (
    <Box
      component="section"
      aria-roledescription="carousel"
      aria-label={featured ? "Featured events" : "Coming up"}
      ref={pointer.ref}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); pointer.handlers.onPointerLeave(); }}
      onPointerMove={pointer.handlers.onPointerMove}
      {...controls}
      onFocus={() => setFocused(true)}
      onBlur={(blur) => { if (!blur.currentTarget.contains(blur.relatedTarget as Node)) setFocused(false); }}
      sx={{
        position: "relative",
        gridTemplateColumns:"minmax(0,1fr)",
        borderRadius: 0,
        overflow: "hidden",
        display: "grid",
        alignItems: "start",
        color: "#fff",
        bgcolor: accent,
        isolation: "isolate",
        touchAction: "pan-y",
        ...MOTION,
      }}
    >
      {slides.map((slide, slideIndex) => (
        <Box
          key={slide.id}
          aria-hidden
          sx={{
            position: "absolute",
            inset: 0,
            zIndex: -1,
            opacity: slideIndex === index ? 1 : 0,
            transition: reducedMotion ? "none" : "opacity .7s ease",
            "@media (prefers-reduced-motion: no-preference)": {
              "@keyframes eventBannerZoom": {
                from: { transform: "scale(1)" },
                to: { transform: "scale(1.055)" },
              },
              animation: slide.banner_url && slideIndex === index
                ? `eventBannerZoom ${ROTATE_MS}ms ease-out forwards`
                : "none",
              animationPlayState: manualPause ? "paused" : "running",
            },
            backgroundImage: slide.banner_url
              ? `linear-gradient(90deg, rgba(10,18,32,0.92) 0%, rgba(10,18,32,0.65) 50%, rgba(10,18,32,0.40) 100%), url("${slide.banner_url.replace(/"/g, "%22")}")`
              : `repeating-radial-gradient(circle at 88% 100%, transparent 0 31px, rgba(255,255,255,.07) 32px 33px), linear-gradient(135deg, color-mix(in srgb, ${accent} 62%, #000) 0%, color-mix(in srgb, ${accent} 55%, #000) 100%)`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        />
      ))}
      <Box aria-hidden sx={{ position: "absolute", inset: 0, zIndex: -1 }}><PointerLight /></Box>
      {/* Overlap slides in a shared grid track so the longest copy sets the height. */}
      {slides.map((active,position)=>{
      const enter = (step: number) => (position === index ? rise(step) : {});
      return (
      <Box
        key={active.id}
        inert={position!==index}
        role="group"
        aria-roledescription="slide"
        aria-label={`${position + 1} of ${slides.length}: ${active.title}`}
        aria-hidden={position!==index}
        sx={{
          display: "flex",
          gridArea:"1 / 1",
          visibility:position===index?"visible":"hidden",
          overflowWrap:"anywhere",
          flexDirection: "column",
          gap: { xs: 1.75, md: 2 },
          px: { xs: 2, sm: 3, md: 5 },
          pt: { xs: 2, md: 3 },
          ml:"max(0px, (100vw - 1520px) / 2)",
          pb: { xs: "calc(168px + env(safe-area-inset-bottom))", sm: 12 },
          maxWidth: 900,
          minWidth: 0,
          "@media (prefers-reduced-motion: no-preference)": {
            transform: "translate(calc(var(--mx, 0) * -10px), calc(var(--my, 0) * -6px))",
            transition: "transform .4s ease-out",
          },
        }}
      >
        <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: ".12em", color: "rgba(255,255,255,.85)", ...enter(0) }}>
          {featured ? "Featured event" : "Coming up"}
          {active.category_name ? ` · ${active.category_name}` : ""}
        </Typography>
        <Typography
          component="h2"
          sx={{ fontSize:"clamp(2.5rem, 5vw, 4.2rem)", fontWeight: 800, lineHeight: 1.12, my: {xs: .5, md: 1}, wordSpacing: ".04em", textWrap: "balance", overflowWrap: "anywhere", ...enter(1) }}
        >
          {active.title}
        </Typography>
        <Box sx={enter(2)}><EventMetadata date={heroWhen(active)} venue={active.venue}/></Box>
        {active.summary ? (
          <Typography sx={{ color: "rgba(255,255,255,.85)", display: { xs: "none", sm: "block" }, maxWidth: 600, ...enter(3) }}>
            {active.summary}
          </Typography>
        ) : null}
        {active.status !== "CANCELLED" ? (
          <Box sx={{minHeight:96, ...enter(4)}}>
            {position===index && <EventCountdown startsAt={active.starts_at} endsAt={active.ends_at} tone="dark" />}
          </Box>
        ) : null}
        <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap", mt: 0.5, ...enter(5) }}>
          {active.registration_required && active.accepts_registration && active.status !== "CANCELLED" && (
            <Button href={`/events/${encodeURIComponent(active.slug)}#register`} variant="contained" sx={{...ctaOnDark.primary, color: accent}}>
              Register<ArrowIcon />
            </Button>
          )}
          <Button href={`/events/${encodeURIComponent(active.slug)}`} variant="outlined" sx={ctaOnDark.secondary}>
            View event<ArrowIcon />
          </Button>
          {active.sections?.schedule && <Button href={"/events/"+encodeURIComponent(active.slug)+"?tab=schedule"} variant="outlined"
            sx={{...ctaOnDark.secondary,bgcolor:"rgba(20,43,66,.7)",borderColor:"#cedae5",
              "&:hover, &:focus-visible":{bgcolor:"#244967",color:"#fff",borderColor:"#fff"},
              "&:focus-visible":{outline:"3px solid #fff",outlineOffset:3}}}>View schedule</Button>}
        </Box>
      </Box>
      );})}
      {slides.length > 1 && (
        <Box sx={{
          position:"absolute",right:{xs:12,sm:"calc(156px + env(safe-area-inset-right))"},
          bottom:{xs:"calc(96px + env(safe-area-inset-bottom))",sm:20},
          display:"flex",alignItems:"center",gap:0,maxWidth:"calc(100% - 24px)",bgcolor:"rgba(30,54,76,.94)",
          borderRadius:999,boxShadow:"0 4px 16px #0003",p:{xs:.25,sm:.75},
          "& button":{color:"#fff","&:hover":{bgcolor:"rgba(255,255,255,.15)"},
            "&:focus-visible":{outline:"2px solid #fff",outlineOffset:-3}},
          "& .MuiIconButton-root":{width:44,height:44}
        }}>
          {!reducedMotion && <IconButton
            aria-label={manualPause?"Resume slideshow":"Pause slideshow"}
            onClick={()=>setManualPause(v=>!v)} sx={{flexShrink:0}}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d={manualPause?"M6 3v18l15-9Z":"M5 4h5v16H5zM14 4h5v16h-5z"}/>
            </svg>
          </IconButton>}
          <Box role="group" aria-label="Choose a slide" sx={{
            display:"flex",alignItems:"center",minWidth:0,
          }}>
            <IconButton aria-label="Previous event" onClick={()=>go(index-1)}><SlideArrow previous/></IconButton>
            {slides.map((slide,i)=>(
              <Box key={slide.id} component="button" type="button" aria-label={`Show ${slide.title}`}
                aria-current={i===index?"true":undefined} onClick={()=>go(i)}
                sx={{width:{xs:36,sm:48},minWidth:24,height:44,p:0,border:0,borderRadius:999,
                  display:"grid",placeItems:"center",bgcolor:"transparent",cursor:"pointer",
                  "&::after":{content:'""',width:i===index?{xs:21,sm:27}:10,height:10,borderRadius:999,
                    bgcolor:i===index?"#fff":"#b2c1ce",transition:reducedMotion?"none":"width .2s ease"}}}/>
            ))}
            <IconButton aria-label="Next event" onClick={()=>go(index+1)}><SlideArrow/></IconButton>
          </Box>
          <Box role="status" sx={{position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden",clipPath:"inset(50%)"}}>
            {(paused || reducedMotion) && `${index+1} of ${count}: ${slides[index]?.title}`}
          </Box>
        </Box>
      )}
      {slides.length > 1 && !reducedMotion && (
        <SlideProgress slideKey={`${slides[index]?.id}-${index}`} paused={paused} durationMs={ROTATE_MS} onDone={() => go(index + 1)} />
      )}
      <ScrollCue href="#program" label="Browse all events" />
    </Box>
  );
}

function SlideArrow({previous=false}:{previous?:boolean}) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={previous?"M21 12H3m8-8-8 8 8 8":"M3 12h18m-8-8 8 8-8 8"}/>
  </svg>;
}

export function EventMetadata({date,venue}:{date:string;venue?:string|null}) {
  return <Box sx={{display:"flex",flexWrap:"wrap",columnGap:3,rowGap:1,color:"#fff",fontWeight:600}}>
    {[[date,"M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"],
      [venue,"M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0"]
    ].map(([text,path],i)=>text && <Box key={i} sx={{display:"flex",gap:1,alignItems:"flex-start",minWidth:0}}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,marginTop:2}}>
        <path d={path ?? ""}/>
      </svg>
      <span>{text}</span>
    </Box>)}
  </Box>;
}
