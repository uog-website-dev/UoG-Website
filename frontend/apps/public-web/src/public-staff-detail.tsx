"use client";

import { useEffect, useState } from "react";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { PublicStaffProfile } from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

function FallbackAvatar({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <Avatar
      aria-label={`Staff photograph unavailable for ${name}`}
      sx={{ width: 120, height: 120, bgcolor: "grey.500", fontSize: "2rem" }}
    >
      {initials}
    </Avatar>
  );
}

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

export function PublicStaffProfileView({ profile }: { profile: PublicStaffProfile }) {
  const site = usePublicSiteBranding();
  const name = profile.display_name || profile.full_name;
  const directoryPath = site.staffDirectory?.publicListPath || "/staff";
  const primaryAffiliations = (profile.affiliations ?? []).filter((row) => row.is_primary);
  const secondaryAffiliations = (profile.affiliations ?? []).filter((row) => !row.is_primary);
  return (
    <Stack spacing={2} component="article" aria-labelledby="staff-profile-heading">
      <Box component="nav" aria-label="Staff profile navigation" sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        <Link href={directoryPath}>Staff Directory</Link>
      </Box>
      <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
        {profile.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.photo_url}
            alt={profile.photo_alt_text || name}
            width={120}
            height={120}
            style={{ objectFit: "cover", borderRadius: 8 }}
          />
        ) : (
          <FallbackAvatar name={name} />
        )}
        <Box>
          <Typography id="staff-profile-heading" component="h1" variant="h4" sx={{ fontWeight: 700 }}>
            {name}
          </Typography>
          <Typography color="text.secondary">{profile.professional_title}</Typography>
          <Typography variant="body2" color="text.secondary">
            {profile.category}
          </Typography>
          {primaryAffiliations.length ? (
            <Typography variant="body2" color="text.secondary">
              {primaryAffiliations
                .map((row) => row.organization_name || row.organization_code || "Organization")
                .join(" · ")}
            </Typography>
          ) : null}
        </Box>
      </Box>
      {profile.biography ? (
        <Box component="section" aria-labelledby="staff-biography-heading">
          <Typography id="staff-biography-heading" component="h2" variant="h6">
            Biography
          </Typography>
          <Box component="div" dangerouslySetInnerHTML={{ __html: profile.biography }} />
        </Box>
      ) : null}
      {profile.teaching_interests ? (
        <Box component="section" aria-labelledby="staff-teaching-heading">
          <Typography id="staff-teaching-heading" component="h2" variant="h6">
            Teaching interests
          </Typography>
          <Box component="div" dangerouslySetInnerHTML={{ __html: profile.teaching_interests }} />
        </Box>
      ) : null}
      {profile.responsibilities ? (
        <Box component="section" aria-labelledby="staff-responsibilities-heading">
          <Typography id="staff-responsibilities-heading" component="h2" variant="h6">
            Responsibilities
          </Typography>
          <Box component="div" dangerouslySetInnerHTML={{ __html: profile.responsibilities }} />
        </Box>
      ) : null}
      {profile.qualifications?.length ? (
        <Box component="section" aria-labelledby="staff-qualifications-heading">
          <Typography id="staff-qualifications-heading" component="h2" variant="h6">
            Qualifications
          </Typography>
          <Stack component="ol" spacing={0.5} sx={{ m: 0, pl: 2 }}>
            {profile.qualifications.map((row, index) => (
              <li key={`${row.degree}-${row.sort_order}-${index}`}>
                <Typography component="span" fontWeight={600}>{row.degree}</Typography>
                {row.field ? ` — ${row.field}` : ""}
                {(row.institution || row.year_completed) ? (
                  <Typography component="span" color="text.secondary">
                    {` (${[row.institution, row.year_completed].filter(Boolean).join(", ")})`}
                  </Typography>
                ) : null}
              </li>
            ))}
          </Stack>
        </Box>
      ) : null}
      {profile.experiences?.length ? (
        <Box component="section" aria-labelledby="staff-experience-heading">
          <Typography id="staff-experience-heading" component="h2" variant="h6">
            Experience
          </Typography>
          <Stack component="ol" spacing={0.5} sx={{ m: 0, pl: 2 }}>
            {profile.experiences.map((row, index) => (
              <li key={`${row.employer}-${row.sort_order}-${index}`}>
                <Typography component="span" fontWeight={600}>{row.role_title || row.employer}</Typography>
                {row.role_title && row.employer ? ` — ${row.employer}` : ""}
                {(row.starts_on || row.ends_on) ? (
                  <Typography component="span" color="text.secondary">
                    {` (${[row.starts_on, row.ends_on || "present"].filter(Boolean).join(" – ")})`}
                  </Typography>
                ) : null}
              </li>
            ))}
          </Stack>
        </Box>
      ) : null}
      {profile.research_keywords?.length ? (
        <Box component="section" aria-labelledby="staff-research-keywords-heading">
          <Typography id="staff-research-keywords-heading" component="h2" variant="h6">
            Research interests
          </Typography>
          <Typography>{profile.research_keywords.join(", ")}</Typography>
        </Box>
      ) : null}
      {profile.publications?.length ? (
        <Box component="section" aria-labelledby="staff-publications-heading">
          <Typography id="staff-publications-heading" component="h2" variant="h6">
            Publications
          </Typography>
          <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2 }}>
            {profile.publications.map((row, index) => (
              <li key={`${row.title}-${row.sort_order}-${index}`}>
                <Typography component="span" fontWeight={600}>{row.title}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {[row.authors, row.year, row.venue].filter(Boolean).join(" · ")}
                </Typography>
                {row.description ? (
                  <Box component="div" dangerouslySetInnerHTML={{ __html: row.description }} />
                ) : null}
                <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
                  {row.doi_url ? (
                    <Link href={row.doi_url} rel="noopener noreferrer" target="_blank">
                      DOI{row.doi ? `: ${row.doi}` : ""}
                    </Link>
                  ) : null}
                  {row.url ? (
                    <Link href={row.url} rel="noopener noreferrer" target="_blank">
                      Publication link
                    </Link>
                  ) : null}
                </Box>
              </li>
            ))}
          </Stack>
        </Box>
      ) : null}
      <Stack component="dl" spacing={1} sx={{ m: 0 }}>
        {profile.affiliations?.length ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Affiliations
            </Typography>
            <Box component="dd" sx={{ m: 0 }}>
              <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2 }}>
                {[...primaryAffiliations, ...secondaryAffiliations].map((row) => (
                  <li key={`${row.organization}-${row.sort_order}`}>
                    <Link href={`${directoryPath}?organization=${encodeURIComponent(String(row.organization))}`}>
                      {row.organization_name || row.organization_code}
                    </Link>
                    {row.position ? ` — ${row.position}` : ""}
                    {row.is_primary ? " (primary)" : ""}
                  </li>
                ))}
              </Stack>
            </Box>
          </Box>
        ) : null}
        {profile.office_location ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Office
            </Typography>
            <Typography component="dd">{profile.office_location}</Typography>
          </Box>
        ) : null}
        {profile.institutional_email ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Email
            </Typography>
            <Typography component="dd">
              <Link href={`mailto:${profile.institutional_email}`}>{profile.institutional_email}</Link>
            </Typography>
          </Box>
        ) : null}
        {profile.office_phone ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Phone
            </Typography>
            <Typography component="dd">{profile.office_phone}</Typography>
          </Box>
        ) : null}
        {profile.professional_website ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Website
            </Typography>
            <Typography component="dd">
              <Link href={profile.professional_website} rel="noopener noreferrer" target="_blank">
                {profile.professional_website}
              </Link>
            </Typography>
          </Box>
        ) : null}
        {profile.orcid_url || profile.orcid ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              ORCID
            </Typography>
            <Typography component="dd">
              <Link
                href={profile.orcid_url || `https://orcid.org/${profile.orcid}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                {profile.orcid || profile.orcid_url}
              </Link>
            </Typography>
          </Box>
        ) : null}
        {profile.google_scholar_url ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Google Scholar
            </Typography>
            <Typography component="dd">
              <Link href={profile.google_scholar_url} rel="noopener noreferrer" target="_blank">
                Scholar profile
              </Link>
            </Typography>
          </Box>
        ) : null}
        {profile.research_url ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Research profile
            </Typography>
            <Typography component="dd">
              <Link href={profile.research_url} rel="noopener noreferrer" target="_blank">
                Research link
              </Link>
            </Typography>
          </Box>
        ) : null}
        {profile.approved_external_links?.length ? (
          <Box>
            <Typography component="dt" variant="subtitle2">
              Links
            </Typography>
            <Box component="dd" sx={{ m: 0 }}>
              <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2 }}>
                {profile.approved_external_links.map((link) => (
                  <li key={`${link.label}-${link.url}`}>
                    <Link href={link.url} rel="noopener noreferrer" target="_blank">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </Stack>
            </Box>
          </Box>
        ) : null}
      </Stack>
    </Stack>
  );
}

/** @deprecated Prefer PublicStaffProfileView — kept for existing imports. */
export function PublicStaffDetail({
  profile,
}: {
  site?: unknown;
  profile: PublicStaffProfile;
}) {
  return <PublicStaffProfileView profile={profile} />;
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
        if (!response.ok) throw new Error("Staff profile is temporarily unavailable.");
        const body = await response.json();
        if (!isPublicStaffProfile(body)) throw new Error("Staff profile could not be loaded safely.");
        if (!cancelled) {
          setProfile(body);
          setPhase("ready");
        }
      } catch (error) {
        if (!cancelled) {
          setPhase("error");
          setMessage(error instanceof Error ? error.message : "Staff profile is temporarily unavailable.");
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
    return <Typography role="status">Staff Directory is not available on this Site.</Typography>;
  }
  if (phase === "missing") {
    return <Typography role="status">Staff profile not found.</Typography>;
  }
  if (phase === "error") {
    return <Typography role="alert">{message}</Typography>;
  }
  if (phase === "loading" || !profile) {
    return <Typography role="status">Loading staff profile…</Typography>;
  }
  return <PublicStaffProfileView profile={profile} />;
}
