"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import { EventPhotoViewer, type PublicGalleryImage } from "./event-photo-viewer";
import Link from "@mui/material/Link";
import Skeleton from "@mui/material/Skeleton";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import type { EventLifecycle, PublicEventSections, SiteEventRecord } from "@uog/types";
import { usePublicBreadcrumbTitle } from "@/public-menus";
import { PublicEventRegistrationForm } from "@/public-event-registration";
import { EventMetadata } from "./public-event-hero";
import { EventCountdown, SessionTimingChip } from "@/public-event-countdown";
import { ArrowIcon, MOTION, PointerLight, ctaOnDark, rise, useHeroPointer, usePrefersReducedMotion } from "@/public-motion";

type DetailTab = "overview" | "schedule" | "speakers" | "gallery" | "resources" | "updates";

interface PublicUpdateNotice {
  id: string;
  title: string;
  body: string;
  severity: string;
  pinned: boolean;
  published_at: string | null;
}


interface PublicResource {
  id: string;
  title: string;
  description?: string;
  category: string;
  session_title?: string | null;
  requires_registration: boolean;
  file_type: string | null;
  original_filename: string | null;
  file_size: number | null;
  file_ready: boolean;
  download_path: string | null;
  visibility: string;
}

interface AgendaSessionPerson {
  role?: string;
  person_summary?: {
    display_name?: string;
    affiliation?: string;
  } | null;
}

interface AgendaSession {
  id: string;
  title: string;
  description?: string;
  starts_at: string;
  ends_at: string;
  venue_room?: string;
  track?: string;
  status?: string;
  public_notes?: string;
  speaker_labels?: string[];
  people?: AgendaSessionPerson[];
}

interface AgendaTrack {
  track: string;
  sessions: AgendaSession[];
}

interface AgendaDay {
  date: string;
  tracks: AgendaTrack[];
}

interface PublicSpeaker {
  id: string;
  display_name: string;
  affiliation?: string;
  biography?: string;
  profile_photo_url?: string | null;
  public_links?: Array<{ label: string; url: string }>;
  roles?: Array<{ role: string; session_id: string; session_title: string; day_date: string | null }>;
}

const GENERAL_PHOTOS = "General";

const TAB_LABELS: Record<DetailTab, string> = {
  overview: "Overview",
  schedule: "Schedule & Sessions",
  speakers: "Speakers",
  gallery: "Gallery",
  resources: "Resources & Downloads",
  updates: "Updates",
};

function formatFileSize(bytes: number | null) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileTypeLabel(mime: string | null) {
  if (!mime) return "File";
  if (mime.includes("pdf")) return "PDF";
  if (mime.includes("wordprocessingml")) return "Word";
  if (mime.includes("spreadsheetml")) return "Excel";
  if (mime.includes("zip")) return "ZIP";
  return "File";
}

function formatWhen(event: SiteEventRecord) {
  if (!event.starts_at) return "Schedule to be announced";
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : null;
  // Fixed locale and the Event's own timezone so server and browser render the
  // same text (no hydration mismatch) and the day boundary is the venue's.
  const timeZone = event.timezone || "UTC";
  const zoneLabel = event.timezone ? ` (${event.timezone})` : "";
  const dateLabel = start.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
  if (!end) return `${dateLabel}${zoneLabel}`;
  const dayKey = (value: Date) => value.toLocaleDateString("en-CA", { timeZone });
  if (dayKey(start) === dayKey(end)) {
    return `${dateLabel} – ${end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })}${zoneLabel}`;
  }
  return `${dateLabel} – ${end.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  })}${zoneLabel}`;
}

function formatSessionTime(session: AgendaSession, timeZone?: string) {
  const start = new Date(session.starts_at);
  const end = new Date(session.ends_at);
  const startLabel = start.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone || "UTC",
  });
  const endLabel = end.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone || "UTC",
  });
  return `${startLabel} – ${endLabel}`;
}

function formatDayHeading(date: string) {
  // A calendar date: format it in UTC so server and browser agree.
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const visuallyHidden = { position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" } as const;

/** "IN_PROGRESS" → "In progress"; API enums are never shown raw. */
function humanizeEnum(value: string) {
  const text = value.replace(/_/g, " ").trim().toLowerCase();
  return text ? text[0]!.toUpperCase() + text.slice(1) : "";
}

function EventFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gap: 0.25, minWidth: 0 }}>
      <Typography component="span" variant="caption" sx={{ fontWeight: 700, color: "text.secondary", textTransform: "uppercase", letterSpacing: ".06em" }}>{label}</Typography>
      <Typography component="span" sx={{ overflowWrap: "anywhere" }}>{children}</Typography>
    </Box>
  );
}

function registrationLabel(event: SiteEventRecord) {
  if (event.status === "CANCELLED") return "Cancelled";
  if (!event.registration_required) return "Open attendance";
  if (event.accepts_registration) return "Registration open";
  return "Registration closed";
}

export function isSafePublicEvent(value: unknown): value is SiteEventRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.slug !== "string") return false;
  if ("organizer_email" in row || "organizer_phone" in row || "private_email" in row) return false;
  return true;
}

function visibleTabs(sections: PublicEventSections | undefined): DetailTab[] {
  const tabs: DetailTab[] = ["overview"];
  if (sections?.schedule) tabs.push("schedule");
  if (sections?.speakers) tabs.push("speakers");
  if (sections?.gallery) tabs.push("gallery");
  if (sections?.resources) tabs.push("resources");
  if (sections?.updates) tabs.push("updates");
  return tabs;
}

function personNames(session: AgendaSession) {
  const assigned = (session.people ?? [])
    .map((row) => {
      const name = row.person_summary?.display_name?.trim();
      if (!name) return null;
      const role = row.role ? ` (${row.role.toLowerCase()})` : "";
      return `${name}${role}`;
    })
    .filter(Boolean) as string[];
  const labels = (session.speaker_labels ?? []).map((label) => label.trim()).filter(Boolean);
  return [...assigned, ...labels];
}

export function PublicEventDetailPage({
  slug,
  initialEvent = null,
}: {
  slug: string;
  initialEvent?: SiteEventRecord | null;
}) {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = (searchParams.get("tab") || "overview") as DetailTab;
  const sessionFocus = searchParams.get("session") || "";
  const [event, setEvent] = useState<SiteEventRecord | null>(initialEvent);
  const [phase, setPhase] = useState<"loading" | "ready" | "disabled" | "error" | "missing">(
    initialEvent ? "ready" : "loading",
  );
  const [message, setMessage] = useState("");
  const [agenda, setAgenda] = useState<AgendaDay[] | null>(null);
  const [speakers, setSpeakers] = useState<PublicSpeaker[] | null>(null);
  const [resources, setResources] = useState<PublicResource[] | null>(null);
  const [gallery, setGallery] = useState<PublicGalleryImage[] | null>(null);
  const [updates, setUpdates] = useState<PublicUpdateNotice[] | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [galleryFilter, setGalleryFilter] = useState<string>("all");
  const [sectionError, setSectionError] = useState("");
  const [entitlement, setEntitlement] = useState({ email: "", token: "", resourceId: "", message: "" });
  const focusRef = useRef<HTMLElement | null>(null);
  usePublicBreadcrumbTitle(event?.title ?? null);

  const tabs = useMemo(() => visibleTabs(event?.sections), [event?.sections]);
  const activeTab: DetailTab = tabs.includes(requestedTab) ? requestedTab : "overview";

  useEffect(() => {
    if (initialEvent) return;
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      if (!site.modules.events || site.id == null) {
        if (!cancelled) setPhase("disabled");
        return;
      }
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (response.status === 404) {
          if (!cancelled) setPhase("missing");
          return;
        }
        if (!response.ok) throw new Error("Event details are temporarily unavailable.");
        const body = await response.json();
        if (!isSafePublicEvent(body)) throw new Error("Event details could not be loaded safely.");
        if (!cancelled) {
          setEvent(body);
          setPhase("ready");
        }
      } catch (error) {
        if (!cancelled) {
          setPhase("error");
          setMessage(error instanceof Error ? error.message : "Event details are temporarily unavailable.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [site, slug, initialEvent]);

  useEffect(() => {
    if (!event || activeTab !== "schedule") return;
    if (agenda) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadAgenda() {
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/agenda/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Schedule is temporarily unavailable.");
        const body = await response.json();
        if (!body || !Array.isArray(body.days)) throw new Error("Schedule could not be loaded safely.");
        if (!cancelled) {
          setAgenda(body.days as AgendaDay[]);
          setSectionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSectionError(error instanceof Error ? error.message : "Schedule is temporarily unavailable.");
        }
      }
    }
    void loadAgenda();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [event, activeTab, agenda, slug]);

  useEffect(() => {
    if (!event || activeTab !== "speakers") return;
    if (speakers) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadSpeakers() {
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/speakers/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Speakers are temporarily unavailable.");
        const body = await response.json();
        if (!body || !Array.isArray(body.results)) throw new Error("Speakers could not be loaded safely.");
        if (JSON.stringify(body).includes("private_email") || JSON.stringify(body).includes("organizer_email")) {
          throw new Error("Speakers could not be loaded safely.");
        }
        if (!cancelled) {
          setSpeakers(body.results as PublicSpeaker[]);
          setSectionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSectionError(error instanceof Error ? error.message : "Speakers are temporarily unavailable.");
        }
      }
    }
    void loadSpeakers();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [event, activeTab, speakers, slug]);

  useEffect(() => {
    if (!event || activeTab !== "updates") return;
    if (updates) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadUpdates() {
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/updates/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Updates are temporarily unavailable.");
        const body = await response.json();
        if (!Array.isArray(body)) throw new Error("Updates could not be loaded safely.");
        if (!cancelled) {
          setUpdates(body as PublicUpdateNotice[]);
          setSectionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSectionError(error instanceof Error ? error.message : "Updates are temporarily unavailable.");
        }
      }
    }
    void loadUpdates();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [event, activeTab, updates, slug]);

  useEffect(() => {
    if (!event || activeTab !== "gallery") return;
    if (gallery) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadGallery() {
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/gallery/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Gallery is temporarily unavailable.");
        const body = await response.json();
        if (!Array.isArray(body)) throw new Error("Gallery could not be loaded safely.");
        if (!cancelled) {
          setGallery(body as PublicGalleryImage[]);
          setSectionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSectionError(error instanceof Error ? error.message : "Gallery is temporarily unavailable.");
        }
      }
    }
    void loadGallery();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [event, activeTab, gallery, slug]);

  useEffect(() => {
    if (!event || activeTab !== "resources") return;
    if (resources) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadResources() {
      try {
        const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/resources/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Resources are temporarily unavailable.");
        const body = await response.json();
        if (!Array.isArray(body)) throw new Error("Resources could not be loaded safely.");
        if (JSON.stringify(body).includes("organizer_email") || JSON.stringify(body).includes("private_email")) {
          throw new Error("Resources could not be loaded safely.");
        }
        if (!cancelled) {
          setResources(body as PublicResource[]);
          setSectionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSectionError(error instanceof Error ? error.message : "Resources are temporarily unavailable.");
        }
      }
    }
    void loadResources();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [event, activeTab, resources, slug]);

  useEffect(() => {
    if (activeTab !== "schedule" || !sessionFocus || !agenda) return;
    const node = document.getElementById(`session-${sessionFocus}`);
    if (node) {
      focusRef.current = node;
      node.scrollIntoView({ behavior: "smooth", block: "start" });
      if (typeof node.focus === "function") node.focus();
    }
  }, [activeTab, sessionFocus, agenda]);

  function selectTab(next: DetailTab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    if (next !== "schedule") params.delete("session");
    router.replace(`/events/${encodeURIComponent(slug)}?${params.toString()}`, { scroll: false });
  }

  const reducedMotion = usePrefersReducedMotion();
  const pointer = useHeroPointer<HTMLDivElement>(reducedMotion);

  if (phase === "disabled") return <Typography role="status">Events are not available for this Site.</Typography>;
  if (phase === "missing") return <Typography role="status">This Event was not found.</Typography>;
  if (phase === "error") return <Alert severity="error">{message}</Alert>;
  if (phase === "loading" || !event) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Typography role="status">Loading Event…</Typography>
        <Skeleton variant="rounded" height={220} />
        <Skeleton variant="text" height={48} />
        <Skeleton variant="rounded" height={120} />
      </Box>
    );
  }

  const cancelled = event.status === "CANCELLED";
  const registrationState = event.registration_state
    || (event.registration_required
      ? (event.accepts_registration ? "OPEN" : "CLOSED")
      : "OFF");
  const showRegistrationCta = event.registration_required && registrationState !== "OFF";
  const notices = Array.isArray(event.notices) ? event.notices : [];
  const galleryGroups = gallery
    ? Array.from(new Set(gallery.map((image) => image.session_title || GENERAL_PHOTOS)))
    : [];
  const visibleGallery = gallery
    ? gallery.filter((image) => galleryFilter === "all" || (image.session_title || GENERAL_PHOTOS) === galleryFilter)
    : [];

  return (
    <Box data-page-bleed="true" sx={{overflowWrap:"anywhere","& #register":{scrollMarginTop:160},...MOTION}}>
      <Box ref={pointer.ref} {...pointer.handlers}
        sx={{position:"relative",isolation:"isolate",overflow:"hidden",bgcolor:"primary.dark",color:"#fff",display:"flex",alignItems:"flex-end",
        minHeight:event.banner_url ? "clamp(380px,56svh,660px)" : 280}}>
        {event.banner_url && <Box component="img" src={event.banner_url} alt="" fetchPriority="high"
          onError={e=>{e.currentTarget.hidden=true;}}
          sx={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",zIndex:-2,"&[hidden]":{display:"none"},
            "@media (prefers-reduced-motion: no-preference)":{animation:"whoZoom 9s ease-out both"}}}/>}
        <Box aria-hidden sx={{position:"absolute",inset:0,zIndex:-1,
          background:"linear-gradient(90deg, rgba(10,18,32,0.92) 0%, rgba(10,18,32,0.65) 50%, rgba(10,18,32,0.25) 100%)"}}/>
        <Box aria-hidden sx={{position:"absolute",inset:0,zIndex:-1}}><PointerLight/></Box>
        <Box sx={{width:"100%",maxWidth:1280,mx:"auto",px:{xs:2,sm:4},py:{xs:4,md:7},display:"grid",gap:2,minWidth:0,
          "@media (prefers-reduced-motion: no-preference)":{transform:"translate(calc(var(--mx, 0) * -10px), calc(var(--my, 0) * -6px))",transition:"transform .4s ease-out"}}}>
          <Link href="/events" color="inherit" sx={{justifySelf:"start",fontWeight:600,textUnderlineOffset:4,...rise(0)}}>&larr; All events</Link>
          {event.category_name && <Typography variant="overline" sx={{letterSpacing:2,fontWeight:750,...rise(1)}}>{event.category_name}</Typography>}
          <Typography variant="h1" component="h1" sx={{fontSize:"clamp(2.5rem, 5vw, 4.2rem)",maxWidth:"22ch",lineHeight:1.05,fontWeight:800,letterSpacing:"-.025em",...rise(2)}}>
            {event.title}
          </Typography>
          <Box sx={rise(3)}><EventMetadata date={formatWhen(event)} venue={event.venue}/></Box>
          {!cancelled && <Box sx={{maxWidth:440,minWidth:0,...rise(4)}}><EventCountdown tone="dark" startsAt={event.starts_at} endsAt={event.ends_at}/></Box>}
          {!cancelled && (showRegistrationCta && (registrationState === "OPEN" || registrationState === "WAITLIST_AVAILABLE")) ? (
            <Box sx={{display:"flex",gap:1.25,flexWrap:"wrap",...rise(5)}}>
              <Button href="#register" variant="contained" sx={ctaOnDark.primary}>
                {registrationState === "WAITLIST_AVAILABLE" ? "Join the waitlist" : "Register now"}<ArrowIcon/>
              </Button>
            </Box>
          ) : null}
        </Box>
      </Box>
      <Box sx={{maxWidth:1280,mx:"auto",px:{xs:2,sm:4},py:{xs:3,md:5},display:"flex",flexDirection:"column",gap:2.5}}>
      {cancelled ? (
        <Alert severity="warning">
          This Event has been cancelled.
          {event.cancellation_notice ? ` ${event.cancellation_notice}` : ""}
        </Alert>
      ) : null}

      {notices.length > 0 ? (
        <Box component="section" aria-label="Important Event notices" sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          {notices.map((notice) => (
            <Alert
              key={notice.id}
              severity={notice.severity === "URGENT" ? "error" : notice.severity === "IMPORTANT" ? "warning" : "info"}
            >
              <Typography sx={{ fontWeight: 700 }}>{notice.title}</Typography>
              {notice.body ? (
                <Box
                  component="div"
                  sx={{ mt: 0.5, "& p": { mb: 0.5 }, overflowWrap: "anywhere" }}
                  dangerouslySetInnerHTML={{ __html: notice.body }}
                />
              ) : null}
            </Alert>
          ))}
        </Box>
      ) : null}

      <Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",lg:"minmax(0,1fr) 380px"},gap:{xs:2.5,lg:4},alignItems:"start"}}>
      {/* Details and registration: first on phones, a sticky sidebar on wide screens. */}
      <Box component="aside" aria-label="Event details and registration"
        sx={{gridColumn:{lg:2},gridRow:{lg:1},display:"grid",gap:2.5,minWidth:0,position:{lg:"sticky"},top:{lg:112}}}>
        <Box sx={{bgcolor:"background.paper",border:"1px solid",borderColor:"divider",borderRadius:3,p:{xs:2.5,md:3},display:"grid",gap:1.75}}>
          <Box sx={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:1,flexWrap:"wrap"}}>
            <Typography component="h2" sx={{fontSize:"1.1rem",fontWeight:750,m:0}}>Event details</Typography>
            <Chip size="small" label={registrationLabel(event)}
              color={cancelled ? "warning" : event.accepts_registration ? "primary" : "default"}/>
          </Box>
          <EventFact label="When">{formatWhen(event)}</EventFact>
          {event.venue ? <EventFact label="Venue">{event.venue}</EventFact> : null}
          {event.format ? (
            <EventFact label="Format">
              {humanizeEnum(event.format)}
              {event.online_url ? <>{" · "}<Link href={event.online_url} target="_blank" rel="noopener noreferrer">Join online<Box component="span" sx={visuallyHidden}> (opens in a new tab)</Box></Link></> : null}
            </EventFact>
          ) : null}
          {(event.contact_name || event.organizer_name) ? <EventFact label="Organizer">{event.contact_name || event.organizer_name}</EventFact> : null}
          <EventFact label="Status">{humanizeEnum(String(event.lifecycle ?? ""))}</EventFact>
        </Box>
        {showRegistrationCta ? (
          <Box sx={{bgcolor:"background.paper",border:"1px solid",borderColor:"divider",borderRadius:3,p:{xs:2.5,md:3},scrollMarginTop:112}}>
            <PublicEventRegistrationForm event={event} />
          </Box>
        ) : null}
      </Box>
      <Box sx={{gridColumn:{lg:1},gridRow:{lg:1},display:"flex",flexDirection:"column",gap:2.5,minWidth:0}}>

      <Tabs
        value={activeTab}
        onChange={(_event, value: DetailTab) => selectTab(value)}
        aria-label="Event sections"
        sx={{borderBottom:"1px solid",borderColor:"divider","& .MuiTab-root":{fontWeight:700,py:2}}}
        variant="scrollable"
        allowScrollButtonsMobile
      >
        {tabs.map((tab) => (
          <Tab key={tab} value={tab} label={TAB_LABELS[tab]} id={`event-tab-${tab}`} aria-controls={`event-panel-${tab}`} />
        ))}
      </Tabs>

      <Box
        key={activeTab}
        role="tabpanel"
        id={`event-panel-${activeTab}`}
        aria-labelledby={`event-tab-${activeTab}`}
        sx={{ display: "flex", flexDirection: "column", gap: 2, bgcolor:"background.paper",p:{xs:2,md:4},borderRadius:3,border:"1px solid",borderColor:"divider",
          "@media (prefers-reduced-motion: no-preference)":{animation:"whoRise .5s cubic-bezier(.22,1,.36,1) both"} }}
      >
        {activeTab === "overview" ? (
          <>
            {event.summary ? (
              <Typography variant="h2" sx={{ fontSize: "1.15rem", fontWeight: 600 }}>
                {event.summary}
              </Typography>
            ) : null}
            {event.description ? (
              <Box
                component="div"
                sx={{ "& p": { mb: 1.5 }, overflowWrap: "anywhere" }}
                dangerouslySetInnerHTML={{ __html: event.description }}
              />
            ) : (
              <Typography color="text.secondary">No overview details were published for this Event.</Typography>
            )}
          </>
        ) : null}

        {activeTab === "schedule" ? (
          sectionError ? (
            <Alert severity="error">{sectionError}</Alert>
          ) : !agenda ? (
            <Typography role="status">Loading schedule…</Typography>
          ) : agenda.length === 0 ? (
            <Typography role="status">No public sessions are available yet.</Typography>
          ) : (
            agenda.map((day) => (
              <Box key={day.date} component="section" aria-label={formatDayHeading(day.date)} sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                <Typography component="h2" sx={{ fontSize: "1.25rem", fontWeight: 700 }}>
                  {formatDayHeading(day.date)}
                </Typography>
                {day.tracks.map((track) => (
                  <Box key={`${day.date}-${track.track}`} sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    {day.tracks.length > 1 || track.track !== "General" ? (
                      <Typography component="h3" sx={{ fontWeight: 600 }}>{track.track}</Typography>
                    ) : null}
                    {track.sessions.map((session) => {
                      const names = personNames(session);
                      return (
                        <Box
                          key={session.id}
                          id={`session-${session.id}`}
                          component="article"
                          tabIndex={-1}
                          sx={{
                            py: 1.5,
                            borderBottom: "1px solid",
                            borderColor: "divider",
                            outline: sessionFocus === session.id ? "2px solid" : "none",
                            outlineColor: "primary.main",
                            outlineOffset: 2,
                          }}
                        >
                          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                            <Typography component="h4" sx={{ fontWeight: 700 }}>{session.title}</Typography>
                            {!cancelled ? (
                              <SessionTimingChip startsAt={session.starts_at} endsAt={session.ends_at} status={session.status} />
                            ) : null}
                          </Box>
                          <Typography color="text.secondary">
                            {formatSessionTime(session, event.timezone)}
                            {session.venue_room ? ` · ${session.venue_room}` : ""}
                            {session.status && session.status !== "SCHEDULED" ? ` · ${session.status.toLowerCase()}` : ""}
                          </Typography>
                          {names.length ? (
                            <Typography variant="body2">Speakers / moderators: {names.join(", ")}</Typography>
                          ) : null}
                          {session.description ? (
                            <Box
                              component="div"
                              sx={{ mt: 1, "& p": { mb: 1 }, overflowWrap: "anywhere" }}
                              dangerouslySetInnerHTML={{ __html: session.description }}
                            />
                          ) : null}
                          {session.public_notes ? (
                            <Typography variant="body2" color="text.secondary">{session.public_notes}</Typography>
                          ) : null}
                          <Button
                            size="small"
                            href={`/events/${encodeURIComponent(slug)}?tab=schedule&session=${encodeURIComponent(session.id)}`}
                            sx={{ alignSelf: "flex-start", mt: 0.5 }}
                          >
                            Session link
                          </Button>
                        </Box>
                      );
                    })}
                  </Box>
                ))}
              </Box>
            ))
          )
        ) : null}

        {activeTab === "speakers" ? (
          sectionError ? (
            <Alert severity="error">{sectionError}</Alert>
          ) : !speakers ? (
            <Typography role="status">Loading speakers…</Typography>
          ) : speakers.length === 0 ? (
            <Typography role="status">No public speakers are listed for this Event.</Typography>
          ) : (
            <Box
              component="ul"
              sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}
            >
              {speakers.map((person) => (
                <Box
                  component="li"
                  key={person.id}
                  sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", borderBottom: "1px solid", borderColor: "divider", pb: 1.5 }}
                >
                  {person.profile_photo_url ? (
                    <Box
                      component="img"
                      src={person.profile_photo_url}
                      alt=""
                      sx={{ width: 72, height: 72, borderRadius: 2, objectFit: "cover", flexShrink: 0 }}
                    />
                  ) : null}
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }}>{person.display_name}</Typography>
                    {person.affiliation ? <Typography color="text.secondary">{person.affiliation}</Typography> : null}
                    {person.roles && person.roles.length > 0 ? (
                      <Typography variant="body2" sx={{ mt: 0.5 }}>
                        {person.roles.map((role) => `${role.role}: ${role.session_title}`).join(" · ")}
                      </Typography>
                    ) : null}
                    {person.biography ? (
                      <Box
                        component="div"
                        sx={{ mt: 1, "& p": { mb: 1 }, overflowWrap: "anywhere" }}
                        dangerouslySetInnerHTML={{ __html: person.biography }}
                      />
                    ) : null}
                    {person.public_links && person.public_links.length > 0 ? (
                      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 0.5 }}>
                        {person.public_links.map((link) => (
                          <Link key={`${person.id}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer">
                            {link.label}
                          </Link>
                        ))}
                      </Box>
                    ) : null}
                  </Box>
                </Box>
              ))}
            </Box>
          )
        ) : null}

        {activeTab === "updates" ? (
          sectionError ? (
            <Alert severity="error">{sectionError}</Alert>
          ) : !updates ? (
            <Typography role="status">Loading updates…</Typography>
          ) : updates.length === 0 ? (
            <Typography role="status">No published updates yet.</Typography>
          ) : (
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 1.5 }}>
              {updates.map((item) => (
                <Box
                  component="li"
                  key={item.id}
                  sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1.5 }}
                >
                  <Typography sx={{ fontWeight: 700 }}>
                    {item.title}
                    {item.pinned ? " · pinned" : ""}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {item.severity}
                    {item.published_at ? ` · ${new Date(item.published_at).toLocaleString()}` : ""}
                  </Typography>
                  {item.body ? (
                    <Box
                      component="div"
                      sx={{ mt: 1, "& p": { mb: 1 }, overflowWrap: "anywhere" }}
                      dangerouslySetInnerHTML={{ __html: item.body }}
                    />
                  ) : null}
                </Box>
              ))}
            </Box>
          )
        ) : null}

        {activeTab === "gallery" ? (
          sectionError ? (
            <Alert severity="error">{sectionError}</Alert>
          ) : !gallery ? (
            <Typography role="status">Loading gallery…</Typography>
          ) : gallery.length === 0 ? (
            <Typography role="status">No published photos are available yet.</Typography>
          ) : (
            <>
              {galleryGroups.length > 1 ? (
                <Box role="group" aria-label="Filter photos" sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                  {["all", ...galleryGroups].map((group) => {
                    const selected = galleryFilter === group;
                    const count = group === "all"
                      ? gallery.length
                      : gallery.filter((image) => (image.session_title || GENERAL_PHOTOS) === group).length;
                    return (
                      <Chip
                        key={group}
                        label={`${group === "all" ? "All photos" : group} (${count})`}
                        color={selected ? "primary" : "default"}
                        variant={selected ? "filled" : "outlined"}
                        aria-pressed={selected}
                        onClick={() => { setGalleryFilter(group); setLightboxIndex(null); }}
                      />
                    );
                  })}
                </Box>
              ) : null}
              <Box
                component="ul"
                aria-label="Event photos"
                sx={{
                  m: 0,
                  p: 0,
                  listStyle: "none",
                  display: "grid",
                  gap: 1.5,
                  gridTemplateColumns: { xs:"repeat(2,minmax(0,1fr))",sm:"repeat(3,minmax(0,1fr))",md:"repeat(4,minmax(0,1fr))" },
                }}
              >
                {visibleGallery.map((image, index) => (
                  <Box component="li" key={image.id}>
                    <Button
                      onClick={() => setLightboxIndex(index)}
                      sx={{
                        p: 0,
                        display: "block",
                        width: "100%",
                        textAlign: "left",
                        borderRadius: 1,
                        overflow: "hidden",
                        textTransform: "none",
                        color: "inherit",
                        "& img": { transition: "transform .25s ease" },
                        "&:hover img, &:focus-visible img": { transform: "scale(1.03)" },
                      }}
                      aria-label={`Open photo ${index + 1} of ${visibleGallery.length}${image.alt_text || image.caption ? `: ${image.alt_text || image.caption}` : ""}`}
                    >
                      <Box sx={{ overflow: "hidden" }}>
                        <Box
                          component="img"
                          src={image.thumbnail_url}
                          alt={image.alt_text || ""}
                          loading="lazy"
                          sx={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }}
                        />
                      </Box>
                      {image.caption ? (
                        <Typography variant="caption" sx={{ display: "block", px: 0.5, pt: 0.5 }}>
                          {image.caption}
                        </Typography>
                      ) : null}
                    </Button>
                  </Box>
                ))}
              </Box>
              <EventPhotoViewer visibleGallery={visibleGallery} lightboxIndex={lightboxIndex} setLightboxIndex={setLightboxIndex} />
            </>
          )
        ) : null}

        {activeTab === "resources" ? (
          sectionError ? (
            <Alert severity="error">{sectionError}</Alert>
          ) : !resources ? (
            <Typography role="status">Loading resources…</Typography>
          ) : resources.length === 0 ? (
            <Typography role="status">No downloadable resources are published yet.</Typography>
          ) : (
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 1.5 }}>
              {resources.map((resource) => {
                const isPdf = (resource.file_type || "").includes("pdf");
                const publicPath = resource.download_path
                  ? `${resource.download_path}${isPdf ? "?inline=1" : ""}`
                  : null;
                return (
                  <Box
                    component="li"
                    key={resource.id}
                    sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1.5, display: "flex", flexDirection: "column", gap: 1 }}
                  >
                    <Typography sx={{ fontWeight: 700 }}>{resource.title}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {fileTypeLabel(resource.file_type)}
                      {resource.file_size != null ? ` · ${formatFileSize(resource.file_size)}` : ""}
                      {resource.session_title ? ` · ${resource.session_title}` : ""}
                      {resource.requires_registration ? " · Registered participants only" : ""}
                    </Typography>
                    {resource.description ? (
                      <Typography variant="body2">{resource.description}</Typography>
                    ) : null}
                    {!resource.requires_registration && publicPath ? (
                      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                        {isPdf ? (
                          <Button size="small" variant="contained" href={publicPath} target="_blank" rel="noopener noreferrer">
                            Open PDF
                          </Button>
                        ) : null}
                        <Button
                          size="small"
                          variant={isPdf ? "outlined" : "contained"}
                          href={resource.download_path || "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Download
                        </Button>
                      </Box>
                    ) : null}
                    {resource.requires_registration ? (
                      <Box sx={{ display: "grid", gap: 1, maxWidth: 480 }}>
                        <Typography variant="body2" color="text.secondary">
                          Use the email and management token from your registration receipt. Access is rechecked on every download; grants expire in 5 minutes.
                        </Typography>
                        <TextField
                          size="small"
                          label="Registration email"
                          value={entitlement.resourceId === resource.id ? entitlement.email : ""}
                          onChange={(event) => setEntitlement({
                            email: event.target.value,
                            token: entitlement.resourceId === resource.id ? entitlement.token : "",
                            resourceId: resource.id,
                            message: "",
                          })}
                        />
                        <TextField
                          size="small"
                          label="Management token"
                          value={entitlement.resourceId === resource.id ? entitlement.token : ""}
                          onChange={(event) => setEntitlement({
                            email: entitlement.resourceId === resource.id ? entitlement.email : "",
                            token: event.target.value,
                            resourceId: resource.id,
                            message: "",
                          })}
                        />
                        {entitlement.resourceId === resource.id && entitlement.message ? (
                          <Alert severity="error">{entitlement.message}</Alert>
                        ) : null}
                        <Button
                          size="small"
                          variant="contained"
                          onClick={async () => {
                            try {
                              const response = await fetch(
                                `/api/v1/site-context/events/${encodeURIComponent(slug)}/resources/${resource.id}/entitlement/`,
                                {
                                  ...publicFetchInit(),
                                  method: "POST",
                                  headers: { "Content-Type": "application/json", ...(publicFetchInit().headers || {}) },
                                  body: JSON.stringify({
                                    email: entitlement.email,
                                    token: entitlement.token,
                                  }),
                                },
                              );
                              if (!response.ok) {
                                setEntitlement((prev) => ({
                                  ...prev,
                                  resourceId: resource.id,
                                  message: "Registration could not be verified for this download.",
                                }));
                                return;
                              }
                              const grant = await response.json();
                              const path = isPdf
                                ? `${grant.download_path}${grant.download_path.includes("?") ? "&" : "?"}inline=1`
                                : grant.download_path;
                              window.open(path, "_blank", "noopener,noreferrer");
                            } catch {
                              setEntitlement((prev) => ({
                                ...prev,
                                resourceId: resource.id,
                                message: "Download is temporarily unavailable.",
                              }));
                            }
                          }}
                        >
                          {isPdf ? "Verify and open" : "Verify and download"}
                        </Button>
                      </Box>
                    ) : null}
                  </Box>
                );
              })}
            </Box>
          )
        ) : null}
      </Box>
      </Box>
      </Box>
      </Box>
    </Box>
  );
}
