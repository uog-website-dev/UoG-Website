"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowBackIcon,
  CallOutlinedIcon,
  LanguageOutlinedIcon,
  MailOutlineIcon,
  OpenInNewIcon,
  PlaceOutlinedIcon,
} from "./public-staff-icons";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { STAFF_SOCIAL_PLATFORMS } from "@uog/types";
import type { PublicStaffProfile } from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";
import { StaffAvatar, primaryStaffAffiliation, staffCategoryLabel, staffMonthYear } from "@/public-staff-shared";

function isPublicStaffProfile(value: unknown): value is PublicStaffProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.slug === "string" &&
    typeof row.full_name === "string" &&
    typeof row.display_name === "string" &&
    !("contact_visibility" in row) &&
    !("institutional_identifier" in row)
  );
}

/** Rich text is sanitized by the API before it is stored. */
const richText = {
  "& p": { mt: 0, mb: 1.5 },
  "& p:last-child": { mb: 0 },
  "& ul, & ol": { pl: 3, my: 1 },
  "& a": { color: "primary.main" },
  lineHeight: 1.75,
  color: "text.primary",
  overflowWrap: "anywhere",
} as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Paper component="section" variant="outlined" aria-labelledby={id} sx={{ p: { xs: 2.5, md: 3 }, borderRadius: 2 }}>
      <Typography id={id} component="h2" variant="h6" sx={{ fontWeight: 700, mb: 2 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  );
}

function SideCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Paper component="section" variant="outlined" aria-labelledby={id} sx={{ p: 2.5, borderRadius: 2 }}>
      <Typography id={id} component="h2" variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  );
}

function ContactRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", minWidth: 0 }}>
      <Box aria-hidden sx={{ color: "text.secondary", mt: 0.25, display: "flex" }}>{icon}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" component="div">{label}</Typography>
        <Typography variant="body2" component="div" sx={{ overflowWrap: "anywhere" }}>{children}</Typography>
      </Box>
    </Box>
  );
}

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: "1px",
  height: "1px",
  margin: "-1px",
  padding: 0,
  border: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} rel="noopener noreferrer" target="_blank" underline="hover" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 14 }} aria-hidden />
      <Box component="span" sx={VISUALLY_HIDDEN}>(opens in a new tab)</Box>
    </Link>
  );
}

const SOCIAL_LABELS = new Map<string, string>(STAFF_SOCIAL_PLATFORMS.map((row) => [row.value, row.label]));

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function PublicStaffProfileView({ profile }: { profile: PublicStaffProfile }) {
  const site = usePublicSiteBranding();
  const name = profile.display_name || profile.full_name;
  const directoryPath = site.staffDirectory?.publicListPath || "/staff";
  const affiliations = [...(profile.affiliations ?? [])].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  );
  const primary = primaryStaffAffiliation(profile);
  const category = staffCategoryLabel(profile.category);
  const organizationHref = (id: number) => `${directoryPath}?organization=${encodeURIComponent(String(id))}`;
  const phoneHref = profile.office_phone ? `tel:${profile.office_phone.replace(/[^\d+]/g, "")}` : "";
  const academicLinks = [
    profile.orcid || profile.orcid_url
      ? { label: "ORCID", href: profile.orcid_url || `https://orcid.org/${profile.orcid}`, text: profile.orcid || "ORCID profile" }
      : null,
    profile.google_scholar_url ? { label: "Google Scholar", href: profile.google_scholar_url, text: "Google Scholar profile" } : null,
    profile.research_url ? { label: "Research profile", href: profile.research_url, text: hostLabel(profile.research_url) } : null,
  ].filter((item): item is { label: string; href: string; text: string } => item !== null);
  const hasContact = Boolean(profile.institutional_email || profile.office_phone || profile.office_location || profile.professional_website);

  return (
    <Stack spacing={3} component="article" aria-labelledby="staff-profile-heading">
      <Paper
        variant="outlined"
        sx={{ p: { xs: 2.5, md: 4 }, borderRadius: 2, borderTop: 4, borderTopColor: "primary.main", display: "flex", gap: { xs: 2.5, md: 4 }, flexDirection: { xs: "column", sm: "row" }, alignItems: { xs: "flex-start", sm: "center" } }}
      >
        <StaffAvatar name={name} src={profile.photo_url} alt={profile.photo_alt_text || name} size={152} />
        <Box sx={{ minWidth: 0, flex: 1, display: "grid", gap: 1 }}>
          {category ? (
            <Typography variant="overline" color="primary" sx={{ letterSpacing: "0.08em", lineHeight: 1.4, fontWeight: 700 }}>
              {category}
            </Typography>
          ) : null}
          <Typography id="staff-profile-heading" component="h1" variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15, letterSpacing: "-.01em", fontSize: { xs: "1.75rem", md: "2.35rem" }, overflowWrap: "anywhere" }}>
            {name}
          </Typography>
          {profile.professional_title ? (
            <Typography variant="h6" component="p" color="text.secondary" sx={{ fontWeight: 500, lineHeight: 1.4 }}>
              {profile.professional_title}
            </Typography>
          ) : null}
          {primary ? (
            <Typography color="text.secondary">
              <Link href={organizationHref(primary.organization)} underline="hover" color="inherit">
                {primary.organization_name || primary.organization_code}
              </Link>
            </Typography>
          ) : null}
          {profile.institutional_email || phoneHref ? (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 1 }}>
              {profile.institutional_email ? (
                <Button variant="contained" disableElevation startIcon={<MailOutlineIcon />} href={`mailto:${profile.institutional_email}`}>
                  Email
                </Button>
              ) : null}
              {phoneHref ? (
                <Button variant="outlined" startIcon={<CallOutlinedIcon />} href={phoneHref}>
                  Call
                </Button>
              ) : null}
            </Box>
          ) : null}
        </Box>
      </Paper>

      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 2fr) minmax(280px, 1fr)" }, alignItems: "start" }}>
        <Stack spacing={3} sx={{ minWidth: 0 }}>
          {profile.biography ? (
            <Section id="staff-biography-heading" title="About">
              <Box sx={richText} dangerouslySetInnerHTML={{ __html: profile.biography }} />
            </Section>
          ) : null}
          {profile.research_keywords?.length ? (
            <Section id="staff-research-keywords-heading" title="Research interests">
              <Box component="ul" sx={{ display: "flex", flexWrap: "wrap", gap: 1, m: 0, p: 0, listStyle: "none" }}>
                {profile.research_keywords.map((keyword) => (
                  <li key={keyword}>
                    <Chip label={keyword} variant="outlined" color="primary" />
                  </li>
                ))}
              </Box>
            </Section>
          ) : null}
          {profile.qualifications?.length ? (
            <Section id="staff-qualifications-heading" title="Education">
              <Stack component="ol" spacing={1.75} sx={{ m: 0, p: 0, listStyle: "none" }}>
                {profile.qualifications.map((row, index) => (
                  <Box component="li" key={`${row.degree}-${row.sort_order}-${index}`} sx={{ display: "flex", gap: 2, justifyContent: "space-between", flexWrap: "wrap" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600 }}>{[row.degree, row.field].filter(Boolean).join(", ")}</Typography>
                      {row.institution ? <Typography variant="body2" color="text.secondary">{row.institution}</Typography> : null}
                    </Box>
                    {row.year_completed ? <Typography variant="body2" color="text.secondary">{row.year_completed}</Typography> : null}
                  </Box>
                ))}
              </Stack>
            </Section>
          ) : null}
          {profile.experiences?.length ? (
            <Section id="staff-experience-heading" title="Experience">
              <Stack component="ol" spacing={1.75} sx={{ m: 0, p: 0, listStyle: "none" }}>
                {profile.experiences.map((row, index) => {
                  const period = row.starts_on || row.ends_on
                    ? `${staffMonthYear(row.starts_on) || "—"} – ${row.ends_on ? staffMonthYear(row.ends_on) : "Present"}`
                    : "";
                  return (
                    <Box component="li" key={`${row.employer}-${row.sort_order}-${index}`} sx={{ display: "flex", gap: 2, justifyContent: "space-between", flexWrap: "wrap" }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600 }}>{row.role_title || row.employer}</Typography>
                        {row.role_title && row.employer ? <Typography variant="body2" color="text.secondary">{row.employer}</Typography> : null}
                      </Box>
                      {period ? <Typography variant="body2" color="text.secondary">{period}</Typography> : null}
                    </Box>
                  );
                })}
              </Stack>
            </Section>
          ) : null}
          {(profile.about_sections?.length
            ? profile.about_sections
            : [
                ...(profile.teaching_interests ? [{ title: "Teaching interests", body: profile.teaching_interests }] : []),
                ...(profile.responsibilities ? [{ title: "Responsibilities", body: profile.responsibilities }] : []),
              ]
          ).map((section, index) => (
            section.body ? (
              <Section key={`${section.title}-${index}`} id={`staff-about-${index}`} title={section.title}>
                <Box sx={richText} dangerouslySetInnerHTML={{ __html: section.body }} />
              </Section>
            ) : null
          ))}
          {profile.publications?.length ? (
            <Section id="staff-publications-heading" title={`Publications (${profile.publications.length})`}>
              <Stack component="ol" spacing={2} sx={{ m: 0, p: 0, listStyle: "none" }} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
                {profile.publications.map((row, index) => (
                  <Box component="li" key={`${row.title}-${row.sort_order}-${index}`} sx={{ display: "grid", gap: 0.5 }}>
                    <Typography sx={{ fontWeight: 600, lineHeight: 1.5 }}>{row.title}</Typography>
                    {row.authors ? <Typography variant="body2" color="text.secondary">{row.authors}</Typography> : null}
                    {row.venue || row.year ? (
                      <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
                        {[row.venue, row.year].filter(Boolean).join(", ")}
                      </Typography>
                    ) : null}
                    {row.description ? <Box sx={{ ...richText, typography: "body2" }} dangerouslySetInnerHTML={{ __html: row.description }} /> : null}
                    {row.doi_url || row.url ? (
                      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", typography: "body2" }}>
                        {row.doi_url ? <ExternalLink href={row.doi_url}>DOI{row.doi ? ` ${row.doi}` : ""}</ExternalLink> : null}
                        {row.url ? <ExternalLink href={row.url}>View publication</ExternalLink> : null}
                      </Box>
                    ) : null}
                  </Box>
                ))}
              </Stack>
            </Section>
          ) : null}
        </Stack>

        <Stack spacing={3} component="aside" aria-label="Contact and affiliations" sx={{ minWidth: 0 }}>
          {hasContact ? (
            <SideCard id="staff-contact-heading" title="Contact">
              <Stack spacing={1.75}>
                {profile.institutional_email ? (
                  <ContactRow icon={<MailOutlineIcon fontSize="small" />} label="Email">
                    <Link href={`mailto:${profile.institutional_email}`} underline="hover">{profile.institutional_email}</Link>
                  </ContactRow>
                ) : null}
                {profile.office_phone ? (
                  <ContactRow icon={<CallOutlinedIcon fontSize="small" />} label="Phone">
                    <Link href={phoneHref} underline="hover">{profile.office_phone}</Link>
                  </ContactRow>
                ) : null}
                {profile.office_location ? (
                  <ContactRow icon={<PlaceOutlinedIcon fontSize="small" />} label="Office">{profile.office_location}</ContactRow>
                ) : null}
                {profile.professional_website ? (
                  <ContactRow icon={<LanguageOutlinedIcon fontSize="small" />} label="Website">
                    <ExternalLink href={profile.professional_website}>{hostLabel(profile.professional_website)}</ExternalLink>
                  </ContactRow>
                ) : null}
              </Stack>
            </SideCard>
          ) : null}
          {affiliations.length ? (
            <SideCard id="staff-affiliations-heading" title="Affiliations">
              <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: "none" }}>
                {affiliations.map((row) => (
                  <Box component="li" key={`${row.organization}-${row.sort_order}`} sx={{ display: "grid", gap: 0.25 }}>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                      <Link href={organizationHref(row.organization)} underline="hover" sx={{ fontWeight: 600 }}>
                        {row.organization_name || row.organization_code}
                      </Link>
                      {row.is_primary && affiliations.length > 1 ? <Chip size="small" label="Primary" sx={{ height: 20 }} /> : null}
                    </Box>
                    {[row.position, row.rank].filter(Boolean).length ? (
                      <Typography variant="body2" color="text.secondary">
                        {[...new Set([row.position, row.rank].filter(Boolean))].join(" · ")}
                      </Typography>
                    ) : null}
                  </Box>
                ))}
              </Stack>
            </SideCard>
          ) : null}
          {academicLinks.length || profile.approved_external_links?.length ? (
            <SideCard id="staff-links-heading" title="Academic profiles and links">
              <Stack component="ul" spacing={1.25} sx={{ m: 0, p: 0, listStyle: "none" }}>
                {academicLinks.map((item) => (
                  <li key={item.label}>
                    <Typography variant="caption" color="text.secondary" component="div">{item.label}</Typography>
                    <Typography variant="body2" component="div"><ExternalLink href={item.href}>{item.text}</ExternalLink></Typography>
                  </li>
                ))}
                {(profile.approved_external_links ?? []).map((link) => (
                  <li key={`${link.label}-${link.url}`}>
                    <Typography variant="body2" component="div"><ExternalLink href={link.url}>{link.label}</ExternalLink></Typography>
                  </li>
                ))}
              </Stack>
            </SideCard>
          ) : null}
          {profile.social_links?.length ? (
            <SideCard id="staff-social-heading" title="Social media">
              <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "flex", flexWrap: "wrap", gap: 1 }}>
                {profile.social_links.map((link) => {
                  const platform = SOCIAL_LABELS.get(link.platform) ?? hostLabel(link.url);
                  return (
                    <li key={link.platform}>
                      <Button
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        size="small"
                        variant="outlined"
                        endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} aria-hidden />}
                        aria-label={`${name} on ${platform} (opens in a new tab)`}
                      >
                        {platform}
                      </Button>
                    </li>
                  );
                })}
              </Box>
            </SideCard>
          ) : null}
        </Stack>
      </Box>

      <Box>
        <Button href={directoryPath} startIcon={<ArrowBackIcon />} color="inherit">
          Back to Staff Directory
        </Button>
      </Box>
    </Stack>
  );
}

export function PublicStaffDetailPage({
  slug,
  initialProfile = null,
}: {
  slug: string;
  initialProfile?: PublicStaffProfile | null;
}) {
  const site = usePublicSiteBranding();
  const [profile, setProfile] = useState<PublicStaffProfile | null>(initialProfile);
  const [phase, setPhase] = useState<"loading" | "ready" | "disabled" | "error" | "missing">(
    initialProfile ? "ready" : "loading",
  );
  const [message, setMessage] = useState("");
  const title = profile?.display_name || profile?.full_name || null;
  usePublicBreadcrumbTitle(title);

  useEffect(() => {
    if (initialProfile) return;
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      if (!site.modules.staffDirectory || site.id == null) {
        if (!cancelled) setPhase("disabled");
        return;
      }
      try {
        const response = await fetch(`/api/v1/site-context/staff/${encodeURIComponent(slug)}/`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (response.status === 404) {
          if (!cancelled) setPhase("missing");
          return;
        }
        if (!response.ok) throw new Error("This staff profile can't be shown right now. Please try again later.");
        const body = await response.json();
        if (!isPublicStaffProfile(body)) throw new Error("This staff profile can't be shown right now. Please try again later.");
        if (!cancelled) {
          setProfile(body);
          setPhase("ready");
        }
      } catch (error) {
        if (!cancelled) {
          setPhase("error");
          setMessage(error instanceof Error ? error.message : "This staff profile can't be shown right now. Please try again later.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [site, slug, initialProfile]);

  if (phase === "disabled") {
    return <Typography role="status">The staff directory is not available on this site.</Typography>;
  }
  if (phase === "missing") {
    return <Typography role="status">This staff profile could not be found.</Typography>;
  }
  if (phase === "error") {
    return <Typography role="alert">{message}</Typography>;
  }
  if (phase === "loading" || !profile) {
    return <Typography role="status">Loading staff profile…</Typography>;
  }
  return <PublicStaffProfileView profile={profile} />;
}
