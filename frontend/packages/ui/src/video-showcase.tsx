"use client";
/** Cinematic campus-footage style video showcase (Stanford-like poster + overlay + controls). */
import {safeMenuHref} from "./site-navigation";
import {useEffect,useId,useRef,useState} from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";

import StopRoundedIcon from "@mui/icons-material/StopRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import type {WidgetPropsMap} from "@uog/types";
import {BlockView} from "./public-page";

type Props = WidgetPropsMap["video_showcase"] & { siteId: number | null };
type VideoProvider = "youtube" | "vimeo";
type ResolvedVideo = {provider: VideoProvider; videoId: string};

const HEIGHT = {
  compact: {xs: 220, md: 280},
  medium: {xs: 280, md: 420},
  tall: {xs: 360, md: 560},
  cinematic: {xs: 320, md: "min(68vh,720px)"},
  screen: {xs: "70vh", md: "85vh"},
} as const;

const TITLE_SIZE = {
  sm: {xs: "1.25rem", md: "1.5rem"},
  md: {xs: "1.5rem", md: "2rem"},
  lg: {xs: "1.85rem", md: "2.75rem"},
  xl: {xs: "2.1rem", md: "3.25rem"},
  display: {xs: "2.35rem", md: "3.75rem"},
} as const;

const RADIUS = {none: 0, sm: 8, md: 16, lg: 24} as const;
const focusRing = {"&:focus-visible": {outline: "3px solid", outlineColor: "secondary.main", outlineOffset: 3}};
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function withAlpha(hex: string, alpha: number) {
  const match = /^#([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!match) return `rgba(11,28,44,${alpha})`;
  const value = Number.parseInt(match[1]!, 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/** Accept a host video id or a full YouTube / Vimeo URL. */
export function resolveVideoSource(provider: VideoProvider, raw: string): ResolvedVideo | null {
  const value = raw.trim();
  if (!value) return null;
  if (provider === "vimeo" && ID_PATTERN.test(value) && !/^\d+$/.test(value)) return null;
  if (ID_PATTERN.test(value)) return {provider, videoId: value};
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0]?.split(/[?#]/)[0];
    return id && ID_PATTERN.test(id) ? {provider: "youtube", videoId: id} : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "m.youtube.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") {
      const id = parts[1]?.split(/[?#]/)[0];
      return id && ID_PATTERN.test(id) ? {provider: "youtube", videoId: id} : null;
    }
    const id = url.searchParams.get("v");
    return id && ID_PATTERN.test(id) ? {provider: "youtube", videoId: id} : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const id = (parts[0] === "video" ? parts[1] : parts[0])?.split(/[?#]/)[0];
    return id && /^\d{1,64}$/.test(id) ? {provider: "vimeo", videoId: id} : null;
  }
  return null;
}

function embedSrc(provider: VideoProvider, videoId: string, muted: boolean, loop: boolean, captions: boolean, controls: boolean) {
  if (provider === "youtube") {
    const params = new URLSearchParams({
      autoplay: "1",
      mute: muted ? "1" : "0",
      controls: controls ? "1" : "0",
      playsinline: "1",
      modestbranding: "1",
      rel: "0",
      fs: "1",
      iv_load_policy: "3",
      ...(loop ? {loop: "1", playlist: videoId} : {}),
      ...(captions ? {cc_load_policy: "1"} : {cc_load_policy: "0"}),
    });
    return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
  }
  const params = new URLSearchParams({
    autoplay: "1",
    muted: muted ? "1" : "0",
    dnt: "1",
    controls: controls ? "1" : "0",
    title: "0",
    byline: "0",
    portrait: "0",
    ...(loop ? {loop: "1"} : {}),
    ...(captions ? {texttrack: "en"} : {}),
  });
  return `https://player.vimeo.com/video/${videoId}?${params.toString()}`;
}

function openHref(provider: VideoProvider, videoId: string) {
  return provider === "youtube" ? `https://www.youtube.com/watch?v=${videoId}` : `https://vimeo.com/${videoId}`;
}

export function VideoShowcase({siteId, ...config}: Props) {
  const labelId = useId();
  const height = HEIGHT[config.height ?? "cinematic"];
  const titleSize = TITLE_SIZE[config.title_size ?? "xl"];
  const radius = RADIUS[config.radius ?? "none"];
  const muted = config.muted ?? true;
  const loop = config.loop ?? true;
  const showControls = config.show_controls ?? true;
  const showCaptions = config.show_captions ?? true;
  const autoplay = config.autoplay ?? false;
  const overlayOpacity = (config.overlay_opacity ?? 42) / 100;
  const overlayColor = config.overlay_color || "#0b1c2c";
  const playLabel = config.play_label?.trim() || "Play campus footage";
  const position = config.text_position ?? "bottom_left";
  const [playing, setPlaying] = useState(false);
  const playButton = useRef<HTMLButtonElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const href = config.href && (/^mailto:[^\s\\]+$/.test(config.href) ? config.href : safeMenuHref(config.href));
  const resolved = resolveVideoSource(config.provider, config.video_id);
  const posterUrl = /^https?:\/\//i.test(config.poster_url ?? "") ? config.poster_url : undefined;
  const source = resolved && resolved.provider + ":" + resolved.videoId;
  useEffect(() => {
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    setPlaying(Boolean(autoplay && source && !motion?.matches));
    function onMotionChange() { if (motion?.matches) setPlaying(false); }
    motion?.addEventListener?.("change", onMotionChange);
    return () => motion?.removeEventListener?.("change", onMotionChange);
  }, [autoplay, source]);

  function switchPlayback(next: boolean) {
    setPlaying(next);
    requestAnimationFrame(() => (next ? stopButton : playButton).current?.focus({preventScroll:true}));
  }

  const textAlign =
    position === "bottom_center" || position === "center" ? "center"
    : position === "bottom_right" ? "right"
    : "left";
  const justify =
    position === "bottom_center" || position === "center" ? "center"
    : position === "bottom_right" ? "flex-end"
    : "flex-start";
  const alignItems =
    position === "center" ? "center"
    : "flex-end";

  const titleNode = (
    <Typography
      id={labelId}
      component="h2"
      sx={{
        m: 0,
        color: "#fff",
        fontWeight: config.title_weight ?? 700,
        fontSize: titleSize,
        lineHeight: 1.15,
        letterSpacing: "-.02em",
        maxWidth: {xs: "100%", md: "18ch"},
        textShadow: "0 1px 6px rgba(0,0,0,.85)",
      }}
    >
      {config.title}
    </Typography>
  );

  return (
    <Box
      component="section"
      aria-label={playing ? config.title : undefined}
      aria-labelledby={playing ? undefined : labelId}
      data-widget="video_showcase"
      data-playing={playing ? "true" : undefined}
      sx={{
        position: "relative",
        width: "100%",
        minHeight: height,
        display:"grid",
        overflowWrap:"anywhere",
        borderRadius: `${radius}px`,
        overflow: "hidden",
        bgcolor: "#0b1c2c",
        isolation: "isolate",
      }}
    >
      {playing && resolved ? (
        <Box
          key={source}
          component="iframe"
          title={config.title}
          src={embedSrc(resolved.provider, resolved.videoId, muted, loop, showCaptions, showControls)}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation"
          sx={{position: "absolute", inset: 0, width: "100%", height: "100%", border: 0}}
        />
      ) : (
        <Box sx={{position: "absolute", inset: 0, "& img": {width: "100%", height: "100%", objectFit: "cover", display: "block"}}}>
          {config.asset_id && siteId !== null ? (
            <BlockView block={{type: "image", ref: `sites/${siteId}/assets/${config.asset_id}`, alt: config.alt || config.title}} siteId={siteId}/>
          ) : posterUrl ? (
            <Box component="img" src={posterUrl} alt={config.alt || config.title} loading="lazy" referrerPolicy="no-referrer"/>
          ) : (
            <Box role="img" aria-label={config.alt || config.title} sx={{width: "100%", height: "100%", bgcolor: "primary.dark"}}/>
          )}
        </Box>
      )}

      {!playing && <>
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(180deg, rgba(0,0,0,.08) 0%, ${withAlpha(overlayColor, overlayOpacity)} 72%)`,
          pointerEvents: "none",
        }}
      />

      <Box
        sx={{
          position: "relative",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: alignItems,
          alignItems: justify === "center" ? "center" : justify === "flex-end" ? "flex-end" : "stretch",
          p: {xs: 2.5, md: 4},
          gap: 2,
          pointerEvents: "none",
          "& > *": {pointerEvents: "auto"},
        }}
      >
        <Box sx={{display: "grid", gap: 1, textAlign, justifyItems: justify === "center" ? "center" : justify === "flex-end" ? "end" : "start", maxWidth: {md: "70%"}, mb: 5}}>
          {href ? (
            <Link href={href} underline="none" color="inherit" sx={{...focusRing, borderRadius: 1}}>
              {titleNode}
            </Link>
          ) : titleNode}
          {config.subtitle ? (
            <Typography sx={{color: "rgba(255,255,255,.9)", fontSize: {xs: ".95rem", md: "1.1rem"}, lineHeight: 1.55, maxWidth: "42ch"}}>
              {config.subtitle}
            </Typography>
          ) : null}
          {!playing && resolved ? (
            <ButtonBase
              ref={playButton}
              onClick={() => switchPlayback(true)}
              aria-label={playLabel}
              sx={{
                mt: 1,
                width: 64,
                height: 64,
                borderRadius: "50%",
                bgcolor: "rgba(255,255,255,.92)",
                color: "#0b1c2c",
                boxShadow: "0 10px 30px rgba(0,0,0,.28)",
                ...focusRing,
                "&:hover": {bgcolor: "#fff"},
              }}
            >
              <PlayArrowRoundedIcon sx={{fontSize: 36}}/>
            </ButtonBase>
          ) : null}
        </Box>
      </Box>

      </>}
      {playing && (
        <IconButton
          ref={stopButton}
          aria-label="Stop video"
          onClick={() => switchPlayback(false)}
          sx={{position:"absolute",top:12,right:12,width:44,height:44,
            bgcolor:"rgba(0,0,0,.75)",color:"#fff","&:hover":{bgcolor:"#000"},...focusRing}}
        >
          <StopRoundedIcon/>
        </IconButton>
      )}
      {!playing && (resolved ? (
        <Link href={openHref(resolved.provider, resolved.videoId)} target="_blank" rel="noopener noreferrer"
          sx={{position:"absolute",bottom:12,right:16,bgcolor:"rgba(0,0,0,.75)",color:"#fff",
            px:1.5,py:0.75,borderRadius:1,fontSize:".875rem",...focusRing}}>
          Open video in a new tab
        </Link>
      ) : <Typography role="status" sx={{position:"absolute",bottom:10,left:16,color:"#fff",bgcolor:"#111"}}>Video unavailable</Typography>)}
    </Box>
  );
}
