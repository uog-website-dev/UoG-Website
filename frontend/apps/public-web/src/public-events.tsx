"use client";

import { revealOnScroll } from "./event-reveal";
import { MOTION, rise } from "./public-motion";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  publicFetchInit,
  usePublicSiteBranding,
  PublicDirectoryPage,
  PublicDirectoryTabs,
  PublicDirectorySearch,
  PublicDirectoryViewToggle,
  PublicDirectoryLoading,
  PublicDirectoryError,
  PublicDirectoryEmpty,
  PublicDirectoryResults,
  PublicDirectoryItem,
  PublicDirectoryPagination,
  parsePublicDirectoryPresentation,
} from "@uog/ui";
import type { SiteEventRecord } from "@uog/types";
import { EventServices } from "./event-services";
import { EventCountdown } from "./public-event-countdown";
import { PublicEventHeroSlider } from "@/public-event-hero";

interface PageResult {
  count: number;
  next: string | null;
  previous: string | null;
  results: SiteEventRecord[];
}

interface CalendarDay {
  date: string;
  count: number;
  event_ids: string[];
}

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
}

function safeEventsPage(value: unknown): PageResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!Number.isInteger(row.count) || Number(row.count) < 0 || !Array.isArray(row.results)) return null;
  const results: SiteEventRecord[] = [];
  for (const item of row.results) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const event = item as Record<string, unknown>;
    if (typeof event.id !== "string" || typeof event.title !== "string" || typeof event.slug !== "string") return null;
    if ("organizer_email" in event || "private_email" in event) return null;
    results.push(event as unknown as SiteEventRecord);
  }
  return {
    count: Number(row.count),
    next: typeof row.next === "string" ? row.next : null,
    previous: typeof row.previous === "string" ? row.previous : null,
    results,
  };
}

function formatWhen(event: SiteEventRecord) {
  if (!event.starts_at) return "Schedule to be announced";
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : null;
  // Same rules as the Event page: fixed locale, Event timezone.
  const timeZone = event.timezone || "UTC";
  const dateLabel = start.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
  if (!end) return dateLabel;
  const dayKey = (value: Date) => value.toLocaleDateString("en-CA", { timeZone });
  if (dayKey(start) === dayKey(end)) {
    return `${dateLabel} – ${end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })}`;
  }
  return `${dateLabel} – ${end.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  })}`;
}

const EVENTS_PAGE_SIZE = 20;

function registrationLabel(event: SiteEventRecord) {
  if (event.status === "CANCELLED") return "Cancelled";
  if (!event.registration_required) return "Open attendance";
  if (event.registration_state === "WAITLIST_AVAILABLE") return "Waitlist available";
  if (event.registration_state === "FULL") return "Registration full";
  if (event.accepts_registration) return "Registration open";
  return "Registration closed";
}

function monthMatrix(year: number, month: number) {
  const first = new Date(year, month - 1, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: Array<{ date: string | null; day: number | null }> = [];
  for (let i = 0; i < startPad; i += 1) cells.push({ date: null, day: null });
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ date, day });
  }
  while (cells.length % 7 !== 0) cells.push({ date: null, day: null });
  return cells;
}

const agendaIcons = {
  Time: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  Venue: "M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  Contact: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 6 0 0 1 16 0v2",
  "Site email": "M3 5h18v14H3ZM3 6l9 7 9-7",
  "Site phone": "M4 3h4l2 5-3 2a16 16 0 0 0 7 7l2-3 5 2v4c0 1-1 2-3 1C10 20 4 14 3 6c0-2 0-3 1-3Z",
};

function AgendaLine({label,value,href}:{label:keyof typeof agendaIcons;value?:string|null;href?:string}) {
  if (!value) return null;
  return (
    <Box sx={{display:"flex",alignItems:"flex-start",gap:1.25,mt:1,fontSize:"0.95rem",lineHeight:1.55,
      "& svg":{flexShrink:0,mt:"2px",color:"primary.main"},
      "& a":{color:"inherit",textUnderlineOffset:3,display:"inline-block",minHeight:32},
      "& a:focus-visible":{outline:"2px solid",outlineOffset:3}}}>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={agendaIcons[label]}/>
      </svg>
      <Box sx={{minWidth:0}}>
        <strong>{label} </strong>
        {href ? <a href={href}>{value}</a> : value}
      </Box>
    </Box>
  );
}

function DayAgenda({date}: {date:string}) {
  const {footer} = usePublicSiteBranding();
  const [page,setPage] = useState(1);
  const [retry,setRetry] = useState(0);
  const [data,setData] = useState<PageResult | null>();
  useEffect(()=>{
    const controller = new AbortController();
    setData(undefined);
    const timer = window.setTimeout(async()=>{
      try {
        const params = new URLSearchParams({on_date:date,page:String(page),page_size:"10"});
        const response = await fetch("/api/v1/site-context/events/?"+params,{...publicFetchInit(),signal:controller.signal});
        const result = response.ok ? safeEventsPage(await response.json()) : null;
        if (!controller.signal.aborted) setData(result);
      } catch {
        if (!controller.signal.aborted) setData(null);
      }
    },120);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[date,page,retry]);
  return <>
    <Typography component="h3" variant="h5" fontWeight={700}>{new Date(date+"T12:00:00").toLocaleDateString("en-US",{dateStyle:"full"})}</Typography>
    {data===undefined ? "Loading schedule..." : data===null ?
      <Box role="alert">Schedule unavailable. <Button onClick={()=>setRetry(n=>n+1)}>Retry</Button></Box> :
      !data.count ? <Typography>No events scheduled for this date.</Typography> : <>
        <Box component="ul" sx={{p:0,listStyle:"none"}}>
          {data.results.map(event=><Box component="li" key={event.id} sx={{p:2,mb:1.5,bgcolor:"background.paper",borderRadius:2,boxShadow:"0 2px 8px #102a4310",
            "@media (prefers-reduced-motion: no-preference)":{"@keyframes agendaEnter":{from:{opacity:0,transform:"translateY(6px)"},to:{opacity:1,transform:"none"}},animation:"agendaEnter .2s ease-out"}}}>
            {event.banner_url && <Box component="img" src={event.banner_url} loading="lazy" alt=""
              onError={e=>{e.currentTarget.hidden=true;}}
              sx={{width:"100%",aspectRatio:"16/7",objectFit:"cover",borderRadius:1.5,mb:1,"&[hidden]":{display:"none"}}}/>}
            <Typography component="a" href={"/events/"+encodeURIComponent(event.slug)} color="primary.main" fontWeight={750}
              sx={{fontSize:{xs:"1.05rem",sm:"1.2rem"},lineHeight:1.3,textDecoration:"none","&:hover, &:focus-visible":{textDecoration:"underline",textUnderlineOffset:4}}}>
              {event.title}
            </Typography>
            <AgendaLine label="Time" value={formatWhen(event)}/>
            <AgendaLine label="Venue" value={event.venue}/>
            <AgendaLine label="Contact" value={event.contact_name}/>
          </Box>)}
        </Box>
        {(footer?.email || footer?.phone) && <Box sx={{pt:1,borderTop:"1px solid",borderColor:"divider"}}>
          <AgendaLine label="Site email" value={footer.email} href={"mailto:"+encodeURIComponent(footer.email)}/>
          <AgendaLine label="Site phone" value={footer.phone} href={"tel:"+(footer.phone||"").replace(/[^+0-9]/g,"")}/>
        </Box>}
        {page>1 && <Button onClick={()=>setPage(page-1)}>Previous events</Button>}
        {data.next && <Button onClick={()=>setPage(page+1)}>More events</Button>}
      </>}
  </>;
}

function CalendarArrow({previous=false}:{previous?:boolean}) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={previous ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}/>
  </svg>;
}

function EventCard({
  event,
  presentation,
}: {
  event: SiteEventRecord;
  presentation: "cards" | "list";
}) {
  const meta = [
    event.venue || null,
    registrationLabel(event),
    event.lifecycle ? String(event.lifecycle).replaceAll("_", " ") : null,
    event.category_name,
    event.site_code,
  ]
    .filter(Boolean)
    .join(" · ");
  const [broken,setBroken]=useState(false);
  const path="/events/"+encodeURIComponent(event.slug);
  const start = event.starts_at ? new Date(event.starts_at) : null;
  const timeZone = event.timezone || "UTC";
  if(presentation==="cards") return (
    <Box component="li" ref={revealOnScroll} sx={{
      display:"flex",flexDirection:"column",border:"1px solid",borderColor:"divider",
      borderRadius:3,overflow:"hidden",bgcolor:"background.paper",minWidth:0,overflowWrap:"anywhere",
      boxShadow:"0 4px 16px rgba(16,42,67,.06)",
      "&:focus-within, &:hover":{borderColor:"primary.main",boxShadow:"0 14px 32px rgba(16,42,67,.14)"},
      "@media (prefers-reduced-motion: no-preference)":{
        transition:"transform .25s ease, box-shadow .25s ease, border-color .25s ease",
        "& img":{transition:"transform .55s ease"},
        "@media (hover:hover)":{
          "&:hover":{transform:"translateY(-5px)"},
          "&:hover img":{transform:"scale(1.055)"}
        },
        "&:focus-within img":{transform:"scale(1.055)"}
      }
    }}>
      <Box sx={{position:"relative",aspectRatio:"16/9",background:"radial-gradient(circle at 90% 0%,#287c91,transparent 65%),linear-gradient(135deg,#102a43,#123456)",overflow:"hidden",display:"grid",placeItems:"center"}}>
        {start && event.banner_url && !broken && <Box aria-hidden sx={{
          position:"absolute",top:16,left:16,zIndex:1,width:56,textAlign:"center",overflow:"hidden",
          bgcolor:"background.paper",borderRadius:1.5,boxShadow:"0 3px 14px #0003"
        }}>
          <Typography sx={{bgcolor:"primary.main",color:"primary.contrastText",textTransform:"uppercase",fontWeight:750,fontSize:12,letterSpacing:1,py:.25}}>
            {start.toLocaleDateString("en-US",{month:"short",timeZone})}
          </Typography>
          <Typography sx={{fontSize:24,fontWeight:800,lineHeight:1.5}}>{start.toLocaleDateString("en-US",{day:"2-digit",timeZone})}</Typography>
        </Box>}
        {event.banner_url && !broken ? <Box component="img" alt="" loading="lazy" src={event.banner_url} onError={()=>setBroken(true)} sx={{width:"100%",height:"100%",objectFit:"cover"}}/> :
          <Box aria-hidden sx={{color:"white",borderInlineStart:"4px solid #efc45e",pl:2}}>
            <Typography variant="overline" sx={{letterSpacing:2}}>{event.category_name||"Event"}</Typography>
            <Typography variant="h4" fontWeight={750}>{event.starts_at?new Date(event.starts_at).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:event.timezone||"UTC"}):"Date pending"}</Typography>
          </Box>}
      </Box>
      <Box sx={{display:"flex",flexDirection:"column",gap:{xs:.75,sm:1.25},p:{xs:1.5,sm:2.5},flex:1}}>
        <Box sx={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:1}}>
          {event.category_name && <Typography variant="caption" color="primary.main" fontWeight={700}>{event.category_name}</Typography>}
          <Chip size="small" label={registrationLabel(event)}
            color={event.status==="CANCELLED" ? "error" : event.registration_state==="WAITLIST_AVAILABLE" ? "warning" :
              event.registration_required && event.accepts_registration ? "success" : "default"}
            sx={{fontWeight:700}}/>
        </Box>
        <Typography component="h3" variant="h6" fontWeight={750} sx={{lineHeight:1.25}}>
          <Box component="a" href={path} sx={{color:"inherit",textDecoration:"none","&:hover, &:focus-visible":{color:"primary.main",textDecoration:"underline",textUnderlineOffset:4}}}>{event.title}</Box>
        </Typography>
        <Typography variant="body2">{formatWhen(event)}</Typography>
        <Typography color="text.secondary" sx={{fontSize:{xs:14,sm:16}}}>{event.summary}</Typography>
        <Typography variant="body2">{[event.venue,event.site_code,event.registration_capacity && "Capacity "+event.registration_capacity].filter(Boolean).join(" / ")}</Typography>
        <Box sx={{mt:"auto",pt:1.5,"& [role=timer]":{display:{xs:"none",sm:"flex"}},borderTop:"1px solid",borderColor:"divider"}}>
          {event.status!=="CANCELLED" && event.lifecycle==="UPCOMING" && <EventCountdown startsAt={event.starts_at} endsAt={event.ends_at}/>}
          <Box sx={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:1,mt:{xs:0,sm:1},"& a":{minHeight:44,px:{xs:1,sm:2}}}}>
            <Button href={path} endIcon={<CalendarArrow/>}>Event details</Button>
            {event.registration_required && event.accepts_registration && event.status!=="CANCELLED" && <Button variant="contained" href={path+"#register"}>Register</Button>}
          </Box>
        </Box>
      </Box>
    </Box>
  );
  return (
    <PublicDirectoryItem
      presentation={presentation}
      href={`/events/${encodeURIComponent(event.slug)}`}
      eyebrow={formatWhen(event)}
      title={event.title}
      description={event.summary || undefined}
      meta={meta || undefined}
    />
  );
}

export function PublicEventsPage() {
  const router = useRouter();
  const site = usePublicSiteBranding();
  const search = useSearchParams();
  const tab = search.get("tab") === "past" ? "past" : "upcoming";
  const q = search.get("q")?.trim() ?? "";
  const category = search.get("category")?.trim() ?? "";
  const onDate = search.get("on_date")?.trim() ?? "";
  const page = search.get("page") ?? "1";
  const presentation = parsePublicDirectoryPresentation(search.get("layout"), "cards");
  const now = new Date();
  const year = Number(search.get("year") || now.getFullYear());
  const month = Number(search.get("month") || now.getMonth() + 1);
  const [draftQ, setDraftQ] = useState(q);
  const [draftCategory, setDraftCategory] = useState(category);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [preview,setPreview] = useState("");
  const [monthError,setMonthError] = useState(false);
  const [monthRetry,setMonthRetry] = useState(0);
  // "Today" depends on the visitor's clock and time zone, so it is set after
  // hydration; rendering it on the server would not match every browser.
  const [today, setToday] = useState("");
  useEffect(() => {
    const local = new Date();
    setToday([local.getFullYear(),String(local.getMonth()+1).padStart(2,"0"),String(local.getDate()).padStart(2,"0")].join("-"));
  }, []);
  const [monthLoading,setMonthLoading] = useState(true);
  const [calendarDays, setCalendarDays] = useState<Record<string, CalendarDay>>({});
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterLoad = useRef(false);
  const identity = JSON.stringify([site.id, site.modules.events, tab, q, category, page, attempt]);
  const [view, setView] = useState<{
    key: string;
    phase: "loading" | "ready" | "disabled" | "error";
    data: PageResult | null;
    message: string;
  }>({ key: "", phase: "loading", data: null, message: "" });
  const current = view.key === identity ? view : null;
  const cells = useMemo(() => monthMatrix(year, month), [year, month]);
  const dates = useMemo(()=>Object.keys(calendarDays).sort(),[calendarDays]);
  const currentMonth = year===now.getFullYear() && month===now.getMonth()+1;
  const selectedDate = onDate || (currentMonth ? today : "");
  const activeDate = preview || selectedDate || dates[0];
  const nextDate = dates.find(date=>date>activeDate);
  const previousDate = dates.filter(date=>date<activeDate).pop();

  useEffect(() => {
    setDraftQ(q);
    setDraftCategory(category);
  }, [q, category]);

  useEffect(() => {
    if (!site.modules.events || site.id == null) return;
    const controller = new AbortController();
    void fetch("/api/v1/site-context/events/categories/", { ...publicFetchInit(), signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const body = await response.json();
        const rows = Array.isArray(body.results) ? body.results : [];
        setCategories(
          rows.filter(
            (row: unknown): row is CategoryRow =>
              !!row &&
              typeof row === "object" &&
              typeof (row as CategoryRow).id === "string" &&
              typeof (row as CategoryRow).name === "string" &&
              typeof (row as CategoryRow).slug === "string",
          ),
        );
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [site]);

  useEffect(() => {
    if (!site.modules.events || site.id == null) return;
    const controller = new AbortController();
    setMonthLoading(true);
    setCalendarDays({});
    setMonthError(false);
    setPreview("");
    void fetch(
      `/api/v1/site-context/events/calendar/?year=${year}&month=${month}`,
      { ...publicFetchInit(), signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) throw Error();
        const body = await response.json();
        const days = Array.isArray(body.days) ? body.days : [];
        const map: Record<string, CalendarDay> = {};
        for (const day of days) {
          if (day && typeof day.date === "string") map[day.date] = day as CalendarDay;
        }
        if (!controller.signal.aborted) setCalendarDays(map);
      })
      .catch(() => {if (!controller.signal.aborted) setMonthError(true);})
      .finally(()=>{if (!controller.signal.aborted) setMonthLoading(false);});
    return () => controller.abort();
  }, [site, year, month, monthRetry]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setView({ key: identity, phase: "loading", data: null, message: "" });
    async function load() {
      try {
        if (!site.modules.events || site.id == null) {
          if (!cancelled) setView({ key: identity, phase: "disabled", data: null, message: "" });
          return;
        }
        const params = new URLSearchParams();
        params.set("lifecycle", tab === "past" ? "directory_past" : "directory_upcoming");
        params.set("page", page);
        params.set("page_size", String(EVENTS_PAGE_SIZE));
        if (q) params.set("search", q);
        if (category) params.set("category", category);
        const response = await fetch(`/api/v1/site-context/events/?${params}`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(
            response.status === 400 || response.status === 404
              ? "This Events page is unavailable. Adjust your filters or return to the first page."
              : "Events are temporarily unavailable. Please try again.",
          );
        }
        const data = safeEventsPage(await response.json());
        if (!data) throw new Error("Events could not be loaded safely. Please try again.");
        if (cancelled) return;
        setView({ key: identity, phase: "ready", data, message: "" });
        if (focusAfterLoad.current) {
          focusAfterLoad.current = false;
          requestAnimationFrame(() => heading.current?.focus());
        }
      } catch (error) {
        if (!cancelled) {
          setView({
            key: identity,
            phase: "error",
            data: null,
            message:
              error instanceof Error && error.name === "Error"
                ? error.message
                : "Events are temporarily unavailable. Please try again.",
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [identity, tab, q, category, page, site]);

  function navigate(next: Record<string, string | null>) {
    const params = new URLSearchParams();
    const values = {
      tab: next.tab ?? tab,
      q: next.q ?? q,
      category: next.category ?? category,
      on_date: next.on_date ?? onDate,
      page: next.page ?? page,
      year: next.year ?? String(year),
      month: next.month ?? String(month),
      layout: next.layout ?? presentation,
    };
    if (values.tab === "past") params.set("tab", "past");
    if (values.q) params.set("q", values.q);
    if (values.category) params.set("category", values.category);
    if (values.on_date) params.set("on_date", values.on_date);
    if (values.page && values.page !== "1") params.set("page", values.page);
    if (Number(values.year) !== now.getFullYear()) params.set("year", values.year);
    if (Number(values.month) !== now.getMonth() + 1) params.set("month", values.month);
    if (values.layout === "list") params.set("layout", "list");
    const url = params.size ? `/events?${params}` : "/events";
    // Calendar reads are client-side. Keep the programme and scroll position intact.
    if (next.on_date !== undefined) {
      window.history.pushState(null, "", url);
      return;
    }
    focusAfterLoad.current = true;
    router.push(url, { scroll: false });
  }

  function shiftMonth(delta: number) {
    const date = new Date(year, month - 1 + delta, 1);
    navigate({
      year: String(date.getFullYear()),
      month: String(date.getMonth() + 1),
      on_date: "",
    });
  }

  useEffect(()=>{
    if(current?.phase!=="ready")return;
    const id=window.location.hash.slice(1);
    if(["program","calendar","gallery","registration","badges"].includes(id)) document.getElementById(id)?.scrollIntoView?.();
  },[current?.phase]);
  const loading = !current || current.phase === "loading";
  const data = current?.data;
  // Fixed locale: rendered on the server and in the browser, so both must match.
  const monthLabel = new Date(year, month - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });

  return (
    <Box data-page-bleed="true" sx={{
      // Same motion as the other portal pages (public-motion.tsx).
      ...MOTION,
      "& h1": rise(0),
      "& #program": { scrollMarginTop: 96 },
    }}>
      {site.modules.events && site.id != null && tab === "upcoming" && !q && !category && page === "1" ? (
        <PublicEventHeroSlider />
      ) : null}

    <Box sx={{px:{xs:2,md:5},py:4,maxWidth:1520,mx:"auto"}}>
    <PublicDirectoryPage
      title="Events & Calendar"
      description="Discover upcoming and past activities by date, category, and campus site."
      headingRef={heading}
      headingId="events-heading"
      wide
    >
      <Box ref={revealOnScroll} id="program" sx={{scrollMarginTop:140}}>
        <Typography component="h2" variant="h4" fontWeight={750}>{tab==="past"?"Past events":"Upcoming events"}</Typography>
        {categories.length>0 && <Box sx={{display:"flex",flexWrap:"wrap",gap:.75,my:2,"& button":{minHeight:44,px:{xs:1,sm:2}}}}>
          {[{id:"all",name:"All",slug:""},...categories].map(c=><Button key={c.id} aria-pressed={category===c.slug} variant={category===c.slug?"contained":"outlined"} onClick={()=>navigate({category:c.slug,page:"1"})}>{c.name}</Button>)}
        </Box>}
      </Box>
      <PublicDirectoryTabs
        ariaLabel="Event directory tabs"
        value={tab}
        onChange={(value) => navigate({ tab: value, page: "1" })}
        tabs={[
          { value: "upcoming", label: "Upcoming" },
          { value: "past", label: "Past" },
        ]}
      />


        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <PublicDirectorySearch
            label="Search events"
            value={draftQ}
            onChange={setDraftQ}
            placeholder="Title or summary"
            clearEnabled={Boolean(q || category || draftQ.trim())}
            onClear={() => navigate({ q: "", category: "", page: "1" })}
            onSubmit={() => navigate({ q: draftQ.trim(), category: draftCategory, page: "1" })}
          >
            <TextField
              select
              label="Category"
              value={draftCategory}
              onChange={(event) => setDraftCategory(event.target.value)}
              size="small"
              fullWidth
            >
              <MenuItem value="">All categories</MenuItem>
              {categories.map((row) => (
                <MenuItem key={row.id} value={row.slug}>{row.name}</MenuItem>
              ))}
            </TextField>
          </PublicDirectorySearch>

          {current?.phase === "ready" && data && data.count > 0 ? (
            <PublicDirectoryViewToggle
              value={presentation}
              onChange={(next) => navigate({ layout: next })}
            />
          ) : null}
          {loading ? (
            <PublicDirectoryLoading label="Loading events…" rows={3} presentation={presentation} />
          ) : null}
          {current?.phase === "disabled" ? (
            <Typography role="status">Events are not available for this Site.</Typography>
          ) : null}
          {current?.phase === "error" ? (
            <PublicDirectoryError
              message={current.message}
              onRetry={() => { focusAfterLoad.current = true; setAttempt((value) => value + 1); }}
            />
          ) : null}
          {current?.phase === "ready" && data ? (
            <>
              {data.count === 0 ? (
                <PublicDirectoryEmpty
                  heading="h3"
                  title={`No ${tab} events`}
                  description="Try another category or clear filters."
                />
              ) : (
                <PublicDirectoryResults
                  label={`${tab} events`}
                  presentation={presentation}
                  columns={3}
                >
                  {data.results.map((event) => (
                    <EventCard key={event.id} event={event} presentation={presentation} />
                  ))}
                </PublicDirectoryResults>
              )}
              {data.count > EVENTS_PAGE_SIZE && <PublicDirectoryPagination
                page={Math.max(1, Number(page) || 1)}
                count={data.count}
                pageSize={EVENTS_PAGE_SIZE}
                label="Events pagination"
                onPageChange={(nextPage) => navigate({ page: String(nextPage) })}
              />}
            </>
          ) : null}
        </Box>
      {site.modules.events && site.id!=null && (
        <Box
          id="calendar" ref={revealOnScroll} component="section"
          aria-labelledby="events-calendar-heading"
          sx={{ display: "flex", flexDirection: "column", gap: 2, scrollMarginTop: 150, py: 4, borderTop:"1px solid", borderColor:"divider" }}
        >
          <Box sx={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:1}}>
          <Typography id="events-calendar-heading" variant="h2" sx={{ fontSize: "2rem", fontWeight: 750 }}>
            Calendar
          </Typography>
          <Button variant="outlined" onClick={()=>navigate({year:String(now.getFullYear()),month:String(now.getMonth()+1),on_date:today})}>Today</Button>
          </Box>
          <Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:"1fr 1fr"},gap:2,
            borderRadius:3,border:"1px solid",borderColor:"divider",bgcolor:"background.paper",p:1,
            boxShadow:"0 8px 32px rgba(16,42,67,.07)"}}>
          <Box sx={{minWidth:0,p:{xs:0,sm:3}}}>
          <Box sx={{mb:2, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
            <Button variant="outlined" sx={{minWidth:40,height:40,borderRadius:2}} onClick={() => shiftMonth(-1)} aria-label={`Previous month from ${monthLabel}`}>
              <CalendarArrow previous/>
            </Button>
            <Typography component="h3" aria-live="polite" sx={{fontSize:"1.15rem", fontWeight: 750 }}>{monthLabel}</Typography>
            <Button variant="outlined" sx={{minWidth:40,height:40,borderRadius:2}} onClick={() => shiftMonth(1)} aria-label={`Next month from ${monthLabel}`}>
              <CalendarArrow/>
            </Button>
          </Box>
          <Box
            role="group"
            aria-label={`${monthLabel} event calendar`}
            sx={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 0.5 }}
          >
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => (
              <Typography key={label} aria-hidden="true" variant="caption" sx={{ textAlign: "center", fontWeight: 600 }}>
                {label}
              </Typography>
            ))}
            {cells.map((cell, index) => {
              if (!cell.date || cell.day == null) {
                return <Box key={`pad-${index}`} aria-hidden sx={{ minHeight: 40 }} />;
              }
              const date = cell.date;
              const hasEvents = !!calendarDays[date];
              const selected = selectedDate === date;
              const count = calendarDays[cell.date]?.count ?? 0;
              const label = hasEvents
                ? `${cell.day} ${monthLabel}, ${count} event${count === 1 ? "" : "s"}`
                : `${cell.day} ${monthLabel}, no events`;
              return (
                <Button
                  key={cell.date}
                  aria-label={label}
                  aria-current={date===today?"date":undefined}
                  aria-pressed={selected}
                  onKeyDown={event=>{
                    const step:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
                    if (!step[event.key] && event.key !== "Home" && event.key !== "End") return;
                    event.preventDefault();
                    const buttons=event.currentTarget.parentElement?.querySelectorAll("button");
                    if (!buttons?.length) return;
                    const index = Number(cell.day) - 1;
                    const target = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + step[event.key]!;
                    buttons[Math.max(0, Math.min(target, buttons.length - 1))]?.focus();
                  }}
                  onMouseEnter={() => setPreview(hasEvents ? date : "")}
                  onMouseLeave={() => setPreview("")}
                  onFocus={() => setPreview(hasEvents ? date : "")}
                  onBlur={() => setPreview("")}
                  onClick={() => {setPreview(""); navigate({ on_date: date });}}
                  sx={{
                    minWidth: 0,
                    minHeight: {xs:40,sm:52},
                    p:0,
                    borderRadius: 2,
                    fontWeight: hasEvents || date===today ? 750 : 500,
                    fontVariantNumeric:"tabular-nums",
                    "@media (prefers-reduced-motion: no-preference)":{
                      transition:"transform .18s ease, background-color .18s ease",
                      "&:hover":{transform:"translateY(-2px)"}
                    },
                    color:selected?"primary.contrastText":"text.primary",
                    "&:hover":{bgcolor:selected?"primary.dark":"action.selected"},
                    "&:focus-visible":{outline:"2px solid",outlineOffset:1,outlineColor:"primary.main"},
                    bgcolor: selected ? "primary.main" : hasEvents ? "action.hover" : "transparent",
                    border: date===today ? "2px solid" : "1px solid",
                    borderColor: date===today || date===activeDate ? "primary.main" : "transparent",
                  }}
                >
                  {cell.day}
                  {hasEvents && <Box component="span" aria-hidden sx={{position:"absolute",bottom:4,width:5,height:5,borderRadius:"50%",bgcolor:"currentColor"}}/>}
                </Button>
              );
            })}
          </Box>
          <Box sx={{display:"flex",alignItems:"center",gap:1,mt:2,flexWrap:"wrap"}}>
            <Box aria-hidden sx={{width:7,height:7,borderRadius:"50%",bgcolor:"primary.main"}}/>
            <Typography variant="body2">{monthLoading ? "Loading dates..." : monthError ? "Dates unavailable" : dates.length+" "+(dates.length===1?"day":"days")+" with events"}</Typography>
          {onDate && onDate!==today ? (
            <Button onClick={() => navigate({ on_date: "" })}>
              Clear date {onDate}
            </Button>
          ) : null}
          </Box>
          {monthError && <Typography role="alert">Calendar unavailable. <Button onClick={()=>setMonthRetry(n=>n+1)}>Retry</Button></Typography>}
          </Box>
          <Box aria-live="polite" sx={{minWidth:0,overflowWrap:"anywhere",bgcolor:"action.hover",borderRadius:2,p:{xs:2,md:3}}}>
            <Box sx={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:1,mb:1,flexWrap:"wrap"}}>
              <Typography variant="overline" color="primary.main" fontWeight={750} letterSpacing="0.12em">
                {preview && preview!==selectedDate ? "Day preview" : "Daily agenda"}
              </Typography>
              {activeDate && calendarDays[activeDate] && (
                <Chip size="small" color="primary" label={calendarDays[activeDate].count + (calendarDays[activeDate].count===1 ? " event" : " events")}/>
              )}
            </Box>
            {preview && preview!==selectedDate && <Typography variant="body2" sx={{mb:2}}>Select a date to keep its schedule open.</Typography>}
            {activeDate ? <DayAgenda key={site.id+"-"+activeDate} date={activeDate}/> : <>
              <Typography component="h3" variant="h5" fontWeight={700}>{monthLoading ? "Loading calendar..." : monthError ? "Choose a date" : "No events this month"}</Typography>
              <Typography sx={{mt:1}}>Browse another month or choose a day to check the schedule.</Typography>
            </>}
            {(!preview || preview===selectedDate) && (previousDate || nextDate) && (
              <Box sx={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",gap:1,mt:2}}>
                {previousDate && <Button startIcon={<CalendarArrow previous/>} sx={{minHeight:44}}
                  onClick={()=>navigate({on_date:previousDate})}>Previous event day</Button>}
                {nextDate && <Button endIcon={<CalendarArrow/>} sx={{minHeight:44,ml:"auto"}}
                  onClick={()=>navigate({on_date:nextDate})}>Next event day</Button>}
              </Box>
            )}
          </Box>
          </Box>
        </Box>
      )}
      {site.modules.events && site.id!=null && data?.results.length ? <EventServices key={site.id+"-"+identity} events={data.results}/> : null}
    </PublicDirectoryPage>
    </Box></Box>
  );
}

export { PublicEventDetailPage } from "@/public-event-detail";
