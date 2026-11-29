"use client";

import { useEffect, useState } from "react";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { PublicStaffProfile } from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type StaffListResponse = {
  count: number;
  results: PublicStaffProfile[];
};

function isStaffList(value: unknown): value is StaffListResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Array.isArray(row.results);
}

export function PublicStaffDirectoryPage() {
  const site = usePublicSiteBranding();
  const [rows, setRows] = useState<PublicStaffProfile[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "disabled" | "error">("loading");
  const [message, setMessage] = useState("");
  usePublicBreadcrumbTitle("Staff Directory");

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      if (!site.modules.staffDirectory || site.id == null) {
        if (!cancelled) setPhase("disabled");
        return;
      }
      try {
        const response = await fetch("/api/v1/site-context/staff/?page_size=100", {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Staff Directory is temporarily unavailable.");
        const body = await response.json();
        if (!isStaffList(body)) throw new Error("Staff Directory could not be loaded safely.");
        if (!cancelled) {
          setRows(body.results);
          setPhase("ready");
        }
      } catch (error) {
        if (!cancelled) {
          setPhase("error");
          setMessage(error instanceof Error ? error.message : "Staff Directory is temporarily unavailable.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [site]);

  if (phase === "disabled") {
    return <Typography role="status">Staff Directory is not available on this Site.</Typography>;
  }
  if (phase === "error") {
    return <Typography role="alert">{message}</Typography>;
  }
  if (phase === "loading") {
    return <Typography role="status">Loading staff…</Typography>;
  }

  return (
    <Stack spacing={2} component="section" aria-labelledby="staff-directory-heading">
      <Typography id="staff-directory-heading" component="h1" variant="h4" sx={{ fontWeight: 700 }}>
        Staff Directory
      </Typography>
      {rows.length === 0 ? (
        <Typography role="status">No published staff profiles are available.</Typography>
      ) : (
        <Stack component="ul" spacing={1} sx={{ m: 0, pl: 0, listStyle: "none" }}>
          {rows.map((row) => {
            const name = row.display_name || row.full_name;
            return (
              <li key={row.id}>
                <Link href={`/staff/${encodeURIComponent(row.slug)}`}>{name}</Link>
                {row.professional_title ? (
                  <Typography component="span" color="text.secondary" sx={{ ml: 1 }}>
                    — {row.professional_title}
                  </Typography>
                ) : null}
                {row.affiliations?.length ? (
                  <Typography component="span" color="text.secondary" sx={{ ml: 1 }}>
                    ({row.affiliations.map((aff) => aff.organization_name || aff.organization_code).filter(Boolean).join(", ")})
                  </Typography>
                ) : null}
              </li>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
