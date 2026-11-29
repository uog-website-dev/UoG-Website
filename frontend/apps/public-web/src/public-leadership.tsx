"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { PublicLeadershipCard } from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type LeadershipListResponse = {
  results: PublicLeadershipCard[];
};

function isLeadershipList(value: unknown): value is LeadershipListResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Array.isArray((value as Record<string, unknown>).results);
}

function FallbackAvatar({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <Avatar aria-hidden sx={{ width: 72, height: 72, bgcolor: "grey.500" }}>
      {initials}
    </Avatar>
  );
}

export function PublicLeadershipPage() {
  const site = usePublicSiteBranding();
  const searchParams = useSearchParams();
  const organization = searchParams.get("organization") || "";
  const [rows, setRows] = useState<PublicLeadershipCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  usePublicBreadcrumbTitle("Leadership");

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (organization) params.set("organization", organization);
    const text = params.toString();
    return text ? `?${text}` : "";
  }, [organization]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setError(null);
      setRows(null);
      try {
        const response = await fetch(`/api/v1/site-context/leadership/${query}`, publicFetchInit());
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Leadership is not available on this Site." : "Unable to load leadership.");
        }
        const body = await response.json();
        if (!isLeadershipList(body)) throw new Error("Unexpected leadership response.");
        if (!cancelled) setRows(body.results);
      } catch (cause) {
        if (!cancelled) {
          setRows([]);
          setError(cause instanceof Error ? cause.message : "Unable to load leadership.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [query, attempt]);

  return (
    <Box component="main" sx={{ px: { xs: 2, md: 4 }, py: { xs: 3, md: 5 }, maxWidth: 960, mx: "auto" }}>
      <Typography component="h1" variant="h4" sx={{ mb: 1, color: site.colors?.primary || "text.primary" }}>
        Leadership
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Current deans, directors and department heads for this Site.
      </Typography>
      {error ? (
        <Alert
          severity="error"
          action={
            <Link component="button" type="button" onClick={() => setAttempt((value) => value + 1)}>
              Retry
            </Link>
          }
        >
          {error}
        </Alert>
      ) : null}
      {rows == null ? (
        <Stack spacing={2} role="status" aria-live="polite">
          <Skeleton variant="rectangular" height={96} />
          <Skeleton variant="rectangular" height={96} />
        </Stack>
      ) : rows.length === 0 ? (
        <Alert severity="info">No current leadership assignments are published for this Site.</Alert>
      ) : (
        <Stack
          component="ul"
          spacing={2}
          sx={{ m: 0, p: 0, listStyle: "none" }}
          aria-label="Leadership listings"
        >
          {rows.map((row) => {
            const person = row.staff_profile;
            const href = person.profile_path || `/staff/${encodeURIComponent(person.slug)}`;
            return (
              <Box
                key={row.id}
                component="li"
                sx={{
                  display: "flex",
                  gap: 2,
                  alignItems: "flex-start",
                  borderBottom: "1px solid",
                  borderColor: "divider",
                  pb: 2,
                }}
              >
                {person.photo_url ? (
                  <Avatar
                    src={person.photo_url}
                    alt={person.photo_alt_text || person.display_name}
                    sx={{ width: 72, height: 72 }}
                  />
                ) : (
                  <FallbackAvatar name={person.display_name} />
                )}
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="h2" variant="h6">
                    <Link href={href} underline="hover" color="inherit">
                      {person.display_name}
                    </Link>
                  </Typography>
                  <Typography variant="body1">{row.role_title}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {[row.organization_name, person.professional_title].filter(Boolean).join(" · ")}
                  </Typography>
                </Box>
              </Box>
            );
          })}
        </Stack>
      )}
    </Box>
  );
}
