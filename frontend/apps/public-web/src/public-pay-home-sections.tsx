"use client";
/**
 * UoGPay home sections below the banner: the payment workflow, service
 * categories, popular services and the ways-to-pay / already-paid panels.
 * Motion is decorative only and respects prefers-reduced-motion.
 */
import { useEffect, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { revealOnScroll } from "@/event-reveal";
import { EASE, usePrefersReducedMotion } from "@/public-motion";
import { formatMoney, type PayCategory, type PayMethod, type PayService } from "@/public-pay-shared";

export const PAY_ICONS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  form: "M7 3h10l3 3v15H4V3zM8 9h8M8 13h8M8 17h5",
  card: "M3 6h18v12H3zM3 10h18M7 15h3",
  receipt: "M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4",
  cap: "M2 9l10-5 10 5-10 5zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6",
  doc: "M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6",
  book: "M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z",
  home: "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  wallet: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3zM3 7V5h13M16 13h2",
  phone: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2",
  bank: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  check: "M5 12.5l4.5 4.5L19 7.5",
  arrow: "M5 12h14M13 6l6 6-6 6",
} as const;

export function PayIcon({ path, size = 24, stroke = 1.8 }: { path: string; size?: number; stroke?: number }) {
  return (
    <Box component="svg" aria-hidden viewBox="0 0 24 24" sx={{ width: size, height: size, flex: "0 0 auto" }}
      fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </Box>
  );
}

/** Icon for a category or service, chosen from its name. */
export function categoryIcon(name: string): string {
  const value = name.toLowerCase();
  if (/admission|application|entrance|enrol/.test(value)) return PAY_ICONS.cap;
  if (/registrar|transcript|certificate|document|record/.test(value)) return PAY_ICONS.doc;
  if (/library|book/.test(value)) return PAY_ICONS.book;
  if (/hostel|housing|dorm|accommodation/.test(value)) return PAY_ICONS.home;
  if (/health|clinic|medical/.test(value)) return PAY_ICONS.heart;
  return PAY_ICONS.wallet;
}

const shell = { bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: 4 } as const;

export function SectionHeader({ id, overline, title, text, action }: { id: string; overline: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 2, flexWrap: "wrap", mb: { xs: 2.5, md: 3.5 } }}>
      <Box sx={{ maxWidth: 680 }}>
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "primary.dark", mb: .75 }}>{overline}</Typography>
        <Typography id={id} component="h2" sx={{ fontSize: { xs: 24, md: 30 }, fontWeight: 800, lineHeight: 1.15, letterSpacing: "-.01em" }}>{title}</Typography>
        {text ? <Typography color="text.secondary" sx={{ mt: 1, fontSize: { md: 17 } }}>{text}</Typography> : null}
      </Box>
      {action}
    </Box>
  );
}

function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Box component={Link} href={href} sx={{
      display: "inline-flex", alignItems: "center", gap: .75, fontWeight: 800, color: "primary.main", textDecoration: "none",
      "& svg": { transition: `translate .25s ${EASE}` }, "&:hover svg, &:focus-visible svg": { translate: "4px 0" },
      "&:hover, &:focus-visible": { textDecoration: "underline", textUnderlineOffset: 4 },
    }}>
      {children}<PayIcon path={PAY_ICONS.arrow} size={18} stroke={2.2} />
    </Box>
  );
}

// --------------------------------------------------------------------------- workflow

interface WorkflowStep { title: string; icon: string; text: string; points: string[]; action?: { href: string; label: string } }

function methodSentence(methods: PayMethod[]): string {
  const names = methods.map((method) => method.display_name);
  if (!names.length) return "the payment methods the finance office has enabled";
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

export function workflowSteps(methods: PayMethod[]): WorkflowStep[] {
  return [
    {
      title: "Choose a service", icon: PAY_ICONS.search,
      text: "Browse by category or search for the fee you need. Every service shows its amount, the responsible office and any requirements before you start.",
      points: ["Published, fixed amounts", "Requirements listed up front"],
      action: { href: "/uogpay/services", label: "Browse services" },
    },
    {
      title: "Enter your details", icon: PAY_ICONS.form,
      text: "Give your full name and the reference the office asks for, such as an application or student ID. Details are checked before anything is charged.",
      points: ["No account needed", "Checked before you pay"],
    },
    {
      title: "Pay securely", icon: PAY_ICONS.card,
      text: `Pay with ${methodSentence(methods)}. A payment is marked paid only after the university confirms it with the provider or bank.`,
      points: ["Confirmed by the university", "Track the status at any time"],
      action: { href: "/uogpay/payments", label: "My payments" },
    },
    {
      title: "Get your receipt", icon: PAY_ICONS.receipt,
      text: "Print your official receipt, save it as a PDF or download it as an image. Anyone can check it by scanning its QR code or typing its verification code.",
      points: ["Official receipt number", "QR code and verification code"],
      action: { href: "/uogpay/verify", label: "Verify a receipt" },
    },
  ];
}

const STEP_MS = 5000;

export function PayWorkflow({ methods }: { methods: PayMethod[] }) {
  const steps = workflowSteps(methods);
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [hold, setHold] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const playing = auto && !hold && !reducedMotion;

  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => setActive((value) => (value + 1) % steps.length), STEP_MS);
    return () => window.clearTimeout(id);
  }, [playing, active, steps.length]);

  const choose = (index: number) => { setAuto(false); setActive(index); };
  const step = steps[active]!;

  return (
    <Box component="section" aria-labelledby="pay-how-title" id="pay-how" sx={{ mb: { xs: 6, md: 8 }, scrollMarginTop: 96 }}
      onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHold(false); }}>
      <SectionHeader id="pay-how-title" overline="How it works" title="Pay a university fee in four steps"
        text="From choosing a service to a receipt anyone can verify. Most payments take a few minutes." />
      <Box ref={revealOnScroll} sx={{ ...shell, p: { xs: 2, sm: 3, md: 4 }, boxShadow: "0 18px 50px rgba(10,30,60,.07)" }}>
        <Box component="ol" aria-label="Payment steps" sx={{
          listStyle: "none", m: 0, p: 0, position: "relative", display: "grid", gap: { xs: 1, md: 2 },
          gridTemplateColumns: { xs: "minmax(0,1fr)", md: "repeat(4,minmax(0,1fr))" },
        }}>
          {/* Progress track behind the step markers (desktop). */}
          <Box aria-hidden sx={{ display: { xs: "none", md: "block" }, position: "absolute", top: 28, left: "12.5%", right: "12.5%", height: 4, borderRadius: 4, bgcolor: "#e6ebf1" }}>
            <Box sx={{ height: "100%", borderRadius: 4, bgcolor: "secondary.main", width: `${(active / (steps.length - 1)) * 100}%`, transition: reducedMotion ? "none" : `width .6s ${EASE}` }} />
          </Box>
          {steps.map((item, index) => {
            const current = index === active;
            const done = index < active;
            return (
              <Box component="li" key={item.title} sx={{ position: "relative", minWidth: 0 }}>
                <Box component="button" type="button" onClick={() => choose(index)} onMouseEnter={() => choose(index)}
                  aria-current={current ? "step" : undefined} aria-controls="pay-how-detail"
                  sx={{
                    width: "100%", border: 0, bgcolor: current ? { xs: "#f2f6fb", md: "transparent" } : "transparent", borderRadius: 3, cursor: "pointer",
                    font: "inherit", color: "inherit", textAlign: { xs: "left", md: "center" }, p: { xs: 1.25, md: 1 },
                    display: "flex", flexDirection: { xs: "row", md: "column" }, alignItems: "center", gap: { xs: 1.75, md: 1.25 },
                    "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 },
                  }}>
                  <Box sx={{
                    position: "relative", zIndex: 1, width: 60, height: 60, borderRadius: "50%", display: "grid", placeItems: "center", flex: "0 0 auto",
                    color: current ? "primary.contrastText" : done ? "secondary.contrastText" : "primary.main", bgcolor: current ? "primary.main" : done ? "secondary.main" : "#fff",
                    border: "3px solid", borderColor: current ? "primary.main" : done ? "secondary.main" : "#d6dee8",
                    boxShadow: current ? "0 0 0 8px rgba(0,58,112,.10)" : "none",
                    transition: reducedMotion ? "none" : `all .35s ${EASE}`, transform: current ? "scale(1.06)" : "none",
                  }}>
                    <PayIcon path={done ? PAY_ICONS.check : item.icon} size={26} stroke={2} />
                    <Box component="span" sx={{ position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: "50%", bgcolor: "#fff", color: "primary.main", border: "2px solid", borderColor: "primary.main", fontSize: 12, fontWeight: 800, display: "grid", placeItems: "center" }}>
                      {index + 1}
                    </Box>
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="span" sx={{ display: "block", fontWeight: 800, fontSize: 16, color: current ? "primary.main" : "text.primary" }}>{item.title}</Typography>
                    <Typography component="span" sx={{ display: { xs: "block", md: "none" }, fontSize: 13, color: "text.secondary" }}>{item.points[0]}</Typography>
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>

        <Box id="pay-how-detail" aria-live="polite" sx={{
          mt: { xs: 2, md: 3.5 }, p: { xs: 2.5, md: 3.5 }, borderRadius: 3, bgcolor: "#f5f8fc", border: 1, borderColor: "#e3eaf2",
          display: "grid", gap: { xs: 2, md: 4 }, gridTemplateColumns: { xs: "minmax(0,1fr)", md: "auto minmax(0,1fr) auto" }, alignItems: "center",
        }}>
          <Box key={`icon-${active}`} aria-hidden sx={{
            display: { xs: "none", md: "grid" }, placeItems: "center", width: 88, height: 88, borderRadius: 4, bgcolor: "primary.main", color: "#fff",
            "@media (prefers-reduced-motion: no-preference)": { animation: `whoPop .5s ${EASE} backwards` },
          }}>
            <PayIcon path={step.icon} size={40} />
          </Box>
          <Box key={`text-${active}`} sx={{ minWidth: 0, "@media (prefers-reduced-motion: no-preference)": { animation: `whoRise .5s ${EASE} backwards` } }}>
            <Typography component="h3" sx={{ fontWeight: 800, fontSize: 20, mb: .75 }}>
              <Box component="span" sx={{ color: "primary.dark", mr: 1 }}>Step {active + 1}.</Box>{step.title}
            </Typography>
            <Typography color="text.secondary" sx={{ maxWidth: 680 }}>{step.text}</Typography>
            <Box component="ul" sx={{ listStyle: "none", m: 0, mt: 1.5, p: 0, display: "flex", flexWrap: "wrap", gap: 1 }}>
              {step.points.map((point) => (
                <Box component="li" key={point} sx={{ display: "inline-flex", alignItems: "center", gap: .75, px: 1.25, py: .5, borderRadius: 99, bgcolor: "#fff", border: 1, borderColor: "divider", fontSize: 13, fontWeight: 700 }}>
                  <Box component="span" sx={{ color: "success.main", display: "inline-flex" }}><PayIcon path={PAY_ICONS.check} size={16} stroke={2.4} /></Box>{point}
                </Box>
              ))}
            </Box>
          </Box>
          {step.action ? (
            <Button component={Link} href={step.action.href} variant="contained" sx={{ justifySelf: { xs: "start", md: "end" }, whiteSpace: "nowrap" }}
              endIcon={<PayIcon path={PAY_ICONS.arrow} size={18} stroke={2.2} />}>
              {step.action.label}
            </Button>
          ) : <Box />}
        </Box>
        {!reducedMotion ? (
          <Box aria-hidden sx={{ mt: 2, display: "flex", gap: .75, justifyContent: "center" }}>
            {steps.map((item, index) => (
              <Box key={item.title} sx={{ height: 4, width: index === active ? 36 : 14, borderRadius: 4, bgcolor: index === active ? "primary.main" : "#d6dee8", overflow: "hidden", transition: `width .3s ${EASE}` }}>
                {index === active && playing ? (
                  <Box key={active} sx={{ height: "100%", bgcolor: "secondary.main", transformOrigin: "left", animation: `whoProgress ${STEP_MS}ms linear forwards` }} />
                ) : null}
              </Box>
            ))}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

// --------------------------------------------------------------------------- categories

export function CategoryCard({ category }: { category: PayCategory }) {
  const count = category.service_count ?? 0;
  return (
    <Box component={Link} href={`/uogpay/services?category=${encodeURIComponent(category.slug)}`} ref={revealOnScroll}
      aria-label={`${category.name}: ${count} ${count === 1 ? "service" : "services"}`}
      sx={{
        ...shell, position: "relative", overflow: "hidden", textDecoration: "none", color: "inherit", p: { xs: 2.5, md: 3 },
        display: "grid", gridTemplateRows: "auto auto 1fr auto", gap: 1.25, minHeight: 220,
        transition: `transform .3s ${EASE}, box-shadow .3s ${EASE}, border-color .3s ease`,
        "&::before": { content: '""', position: "absolute", left: 0, right: 0, top: 0, height: 4, bgcolor: "secondary.main", transform: "scaleX(0)", transformOrigin: "left", transition: `transform .4s ${EASE}` },
        "&:hover, &:focus-visible": { transform: "translateY(-4px)", boxShadow: "0 18px 40px rgba(10,30,60,.12)", borderColor: "transparent", "&::before": { transform: "scaleX(1)" } },
        "&:hover [data-cat-icon], &:focus-visible [data-cat-icon]": { bgcolor: "primary.main", color: "#fff", transform: "rotate(-6deg) scale(1.05)" },
        "&:hover [data-cat-go] svg, &:focus-visible [data-cat-go] svg": { translate: "5px 0" },
        "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 3 },
        "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover, &:focus-visible": { transform: "none" } },
      }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Box data-cat-icon aria-hidden sx={{ width: 54, height: 54, borderRadius: 3, bgcolor: "#eaf1f9", color: "primary.main", display: "grid", placeItems: "center", transition: `all .35s ${EASE}` }}>
          <PayIcon path={categoryIcon(category.name)} size={28} />
        </Box>
        <Box component="span" sx={{ px: 1.25, py: .4, borderRadius: 99, bgcolor: "#f1f4f8", fontSize: 12, fontWeight: 800, color: "text.secondary" }}>
          {count} {count === 1 ? "service" : "services"}
        </Box>
      </Box>
      <Typography component="h3" sx={{ fontWeight: 800, fontSize: 19, lineHeight: 1.25, mt: .75 }}>{category.name}</Typography>
      <Typography variant="body2" color="text.secondary">{category.description || "Fees handled by this office."}</Typography>
      <Box data-cat-go sx={{ display: "inline-flex", alignItems: "center", gap: .75, fontWeight: 800, color: "primary.main", mt: 1, "& svg": { transition: `translate .25s ${EASE}` } }}>
        View services<PayIcon path={PAY_ICONS.arrow} size={18} stroke={2.2} />
      </Box>
    </Box>
  );
}

const grid3 = { display: "grid", gap: { xs: 2, md: 2.5 }, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))", lg: "repeat(3,minmax(0,1fr))" } } as const;

export function PayCategories({ categories, total, loading }: { categories: PayCategory[]; total: number; loading: boolean }) {
  return (
    <Box component="section" aria-labelledby="pay-categories" sx={{ mb: { xs: 6, md: 8 } }}>
      <SectionHeader id="pay-categories" overline="Service categories" title="Find the right office"
        text="Payment services are grouped by the office that handles them."
        action={total ? <ArrowLink href="/uogpay/services">View all {total} services</ArrowLink> : undefined} />
      {loading ? (
        <Box sx={grid3}>{[0, 1, 2].map((key) => <Skeleton key={key} variant="rounded" height={220} sx={{ borderRadius: 4 }} />)}</Box>
      ) : categories.length ? (
        <Box sx={grid3}>{categories.map((category) => <CategoryCard key={category.id} category={category} />)}</Box>
      ) : (
        <Box sx={{ ...shell, p: 4, textAlign: "center" }}>
          <Typography sx={{ fontWeight: 800, mb: .5 }}>No services yet</Typography>
          <Typography color="text.secondary">Services will appear here once the finance office publishes them.</Typography>
        </Box>
      )}
    </Box>
  );
}

// --------------------------------------------------------------------------- popular services

export function PopularServiceCard({ service }: { service: PayService }) {
  return (
    <Box component="article" ref={revealOnScroll} sx={{
      ...shell, position: "relative", overflow: "hidden", display: "flex", flexDirection: "column",
      transition: `transform .3s ${EASE}, box-shadow .3s ${EASE}`,
      "&:hover, &:focus-within": { transform: "translateY(-4px)", boxShadow: "0 18px 40px rgba(10,30,60,.12)" },
      "&:hover [data-svc-icon], &:focus-within [data-svc-icon]": { bgcolor: "secondary.main", color: "secondary.contrastText" },
      "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover, &:focus-within": { transform: "none" } },
    }}>
      <Box sx={{ p: { xs: 2.5, md: 3 }, display: "grid", gap: 1, flex: 1, alignContent: "start" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
          <Box data-svc-icon aria-hidden sx={{ width: 40, height: 40, borderRadius: 2.5, bgcolor: "#eaf1f9", color: "primary.main", display: "grid", placeItems: "center", transition: "all .3s ease" }}>
            <PayIcon path={categoryIcon(`${service.category.name} ${service.name}`)} size={22} />
          </Box>
          <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "primary.main" }}>{service.category.name}</Typography>
        </Box>
        <Typography component="h3" sx={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25, mt: .5 }}>
          <Link href={`/uogpay/services/${service.slug}`} style={{ color: "inherit", textDecoration: "none" }}>
            {service.name}
            <Box component="span" sx={{ position: "absolute", inset: 0 }} aria-hidden />
          </Link>
        </Typography>
        {service.summary ? <Typography variant="body2" color="text.secondary">{service.summary}</Typography> : null}
        {service.office ? (
          <Typography variant="body2" sx={{ display: "flex", alignItems: "center", gap: .75, color: "text.secondary", mt: .5 }}>
            <PayIcon path={PAY_ICONS.bank} size={16} />{service.office}
          </Typography>
        ) : null}
      </Box>
      <Box sx={{ px: { xs: 2.5, md: 3 }, py: 2, borderTop: 1, borderColor: "divider", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, bgcolor: "#fafbfd", position: "relative", zIndex: 1 }}>
        <Box>
          <Typography component="span" sx={{ display: "block", fontSize: 12, color: "text.secondary", fontWeight: 700 }}>Amount</Typography>
          <Typography component="span" sx={{ fontWeight: 900, fontSize: 20 }}>{formatMoney(service.amount, service.currency)}</Typography>
        </Box>
        <Button component={Link} href={`/uogpay/services/${service.slug}`} variant="contained" aria-label={`Pay for ${service.name}`}
          endIcon={<PayIcon path={PAY_ICONS.arrow} size={16} stroke={2.4} />}>Pay now</Button>
      </Box>
    </Box>
  );
}

export function PayPopular({ services }: { services: PayService[] }) {
  if (!services.length) return null;
  return (
    <Box component="section" aria-labelledby="pay-featured" sx={{ mb: { xs: 6, md: 8 } }}>
      <SectionHeader id="pay-featured" overline="Popular services" title="Frequently paid fees"
        action={<ArrowLink href="/uogpay/services">Browse all services</ArrowLink>} />
      <Box sx={grid3}>{services.map((service) => <PopularServiceCard key={service.id} service={service} />)}</Box>
    </Box>
  );
}

// --------------------------------------------------------------------------- methods and already paid

function MethodRow({ method }: { method: PayMethod }) {
  const online = method.flow === "ONLINE";
  const tone = method.provider === "TELEBIRR" ? "#0a7bc2" : method.provider === "CHAPA" ? "#7ac143" : method.provider === "CBE" ? "#6b2c91" : "#334155";
  return (
    <Box ref={revealOnScroll} sx={{
      display: "flex", alignItems: "center", gap: 1.75, p: 1.75, borderRadius: 3, border: 1, borderColor: "divider", bgcolor: "#fff",
      transition: `border-color .25s ease, box-shadow .25s ease, transform .25s ${EASE}`,
      "&:hover": { borderColor: tone, boxShadow: "0 8px 22px rgba(10,30,60,.08)", transform: "translateX(4px)" },
      "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover": { transform: "none" } },
    }}>
      <Box aria-hidden sx={{ width: 46, height: 46, borderRadius: 2.5, bgcolor: tone, color: "#fff", display: "grid", placeItems: "center", flex: "0 0 auto" }}>
        <PayIcon path={online ? PAY_ICONS.phone : PAY_ICONS.bank} size={24} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 800 }}>{method.display_name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {method.description || (online ? `Pay instantly in ${method.provider_label}.` : "Transfer the amount, then enter your transaction reference.")}
        </Typography>
      </Box>
      <Box component="span" sx={{ display: { xs: "none", sm: "inline-flex" }, alignItems: "center", gap: .5, px: 1.25, py: .4, borderRadius: 99, fontSize: 12, fontWeight: 800,
        bgcolor: online ? "#e5f5ea" : "#eef2f7", color: online ? "#13612e" : "#334155", whiteSpace: "nowrap" }}>
        <PayIcon path={online ? PAY_ICONS.check : PAY_ICONS.clock} size={14} stroke={2.4} />{online ? "Instant" : "Verified by finance"}
      </Box>
    </Box>
  );
}

function ActionTile({ href, icon, title, text }: { href: string; icon: string; title: string; text: string }) {
  return (
    <Box component={Link} href={href} sx={{
      display: "flex", alignItems: "center", gap: 1.75, p: 2, borderRadius: 3, textDecoration: "none", color: "#fff",
      bgcolor: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.22)",
      transition: `background-color .25s ease, transform .25s ${EASE}`,
      "&:hover, &:focus-visible": { bgcolor: "rgba(255,255,255,.16)", transform: "translateY(-2px)", "& [data-tile-arrow]": { translate: "4px 0" } },
      "&:focus-visible": { outline: "3px solid #fff", outlineOffset: 2 },
      "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover, &:focus-visible": { transform: "none" } },
    }}>
      <Box aria-hidden sx={{ width: 46, height: 46, borderRadius: 2.5, bgcolor: "#fff", color: "primary.main", display: "grid", placeItems: "center", flex: "0 0 auto" }}>
        <PayIcon path={icon} size={24} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography component="span" sx={{ display: "block", fontWeight: 800 }}>{title}</Typography>
        <Typography component="span" sx={{ display: "block", fontSize: 14, opacity: .85 }}>{text}</Typography>
      </Box>
      <Box data-tile-arrow sx={{ display: "inline-flex", transition: `translate .25s ${EASE}` }}><PayIcon path={PAY_ICONS.arrow} size={20} stroke={2.2} /></Box>
    </Box>
  );
}

export function PayMethodsAndHelp({ methods }: { methods: PayMethod[] }) {
  return (
    <Box sx={{ display: "grid", gap: { xs: 2, md: 2.5 }, gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,1.1fr) minmax(0,.9fr)" } }}>
      <Box component="section" aria-labelledby="pay-methods" sx={{ ...shell, p: { xs: 2.5, md: 3.5 } }}>
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "primary.dark", mb: .5 }}>Ways to pay</Typography>
        <Typography id="pay-methods" component="h2" sx={{ fontSize: 22, fontWeight: 800, mb: 2 }}>Payment methods</Typography>
        {methods.length ? (
          <Box sx={{ display: "grid", gap: 1.25 }}>{methods.map((method) => <MethodRow key={method.id} method={method} />)}</Box>
        ) : <Typography color="text.secondary">Payment methods will appear here once the finance office enables them.</Typography>}
        <Box sx={{ mt: 2, display: "flex", gap: 1.25, alignItems: "flex-start", color: "text.secondary" }}>
          <Box sx={{ color: "success.main", display: "inline-flex", mt: .25 }}><PayIcon path={PAY_ICONS.shield} size={20} /></Box>
          <Typography variant="body2">Your payment is confirmed only after the university checks it with the provider or bank. A browser page alone never marks a payment as paid.</Typography>
        </Box>
      </Box>
      <Box component="section" aria-labelledby="pay-verify" sx={{
        borderRadius: 4, p: { xs: 2.5, md: 3.5 }, color: "#fff", position: "relative", overflow: "hidden",
        background: (theme) => `linear-gradient(135deg, ${theme.palette.primary.dark}, ${theme.palette.primary.main})`,
      }}>
        <Box aria-hidden sx={{ position: "absolute", right: -60, bottom: -60, width: 220, height: 220, borderRadius: "50%", border: "34px solid rgba(255,255,255,.06)" }} />
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "#ffce54", mb: .5 }}>Already paid?</Typography>
        <Typography id="pay-verify" component="h2" sx={{ fontSize: 22, fontWeight: 800, mb: 1 }}>Track a payment or check a receipt</Typography>
        <Typography sx={{ opacity: .88, mb: 2.5 }}>Return to a payment you started on this device, or confirm that a UoGPay receipt is genuine.</Typography>
        <Box sx={{ display: "grid", gap: 1.25, position: "relative" }}>
          <ActionTile href="/uogpay/payments" icon={PAY_ICONS.clock} title="My payments" text="Status, next steps and receipts" />
          <ActionTile href="/uogpay/verify" icon={PAY_ICONS.qr} title="Verify a receipt" text="Scan the QR code or enter the code" />
        </Box>
      </Box>
    </Box>
  );
}
