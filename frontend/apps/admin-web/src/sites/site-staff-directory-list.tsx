"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useState } from "react";

import type { SiteStaffProfile } from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import { listSiteStaffProfiles, staffProfileWorkflow } from "@/app/sites/staff-profile-actions";
import { useSiteQuery } from "@/data/query-cache";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";
import { SiteStaffProfileEditorPage } from "./site-staff-profile-editor";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function SiteStaffDirectoryList() {
  const { site } = useSiteAdmin();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const listed = useSiteQuery(
    site.id,
    "staff-profiles",
    { search, status, category, page, refresh },
    async () =>
      unwrap(await listSiteStaffProfiles(site.id, {
        search: search || undefined,
        status: status || undefined,
        category: category || undefined,
        page,
        page_size: 20,
      })),
  );

  async function runAction(profile: SiteStaffProfile, action: "publish" | "archive") {
    if (!profile.can_edit_canonical) {
      setError({ message: "Only the stewarding Site may change this profile." });
      return;
    }
    setBusyId(profile.id);
    setError(null);
    const etag = `"site-staff-profile-${profile.home_site}-${profile.id}-v${profile.version}"`;
    const result = await staffProfileWorkflow(site.id, profile.id, action, etag);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success(`Staff profile ${action}d.`);
    setRefresh((value) => value + 1);
  }

  const rows = listed.data?.results ?? [];
  const count = listed.data?.count ?? 0;
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  return (
    <Stack spacing={3}>
      <SiteStaffDirectoryNav title="All Staff" description={`Administer Staff profiles for ${site.name}.`} />
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <TextField size="small" label="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <TextField size="small" select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} sx={{ minWidth: 140 }}>
          <MenuItem value="">All statuses</MenuItem>
          {["DRAFT", "PUBLISHED", "ARCHIVED"].map((code) => (
            <MenuItem key={code} value={code}>{code}</MenuItem>
          ))}
        </TextField>
        <TextField size="small" select label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} sx={{ minWidth: 160 }}>
          <MenuItem value="">All categories</MenuItem>
          {[
            ["FACULTY", "Faculty"],
            ["ACADEMIC_STAFF", "Academic staff"],
            ["ADMINISTRATIVE", "Administrative"],
            ["RESEARCH", "Research"],
            ["OTHER", "Other"],
          ].map(([code, label]) => (
            <MenuItem key={code} value={code}>{label}</MenuItem>
          ))}
        </TextField>
        <Button component={Link} href={staffAdminHref(site.id, "/new")} variant="contained">Add New</Button>
      </Box>
      {listed.error ? <Alert severity="error">Could not load Staff profiles.</Alert> : null}
      {!listed.data && !listed.error ? <Typography role="status">Loading Staff…</Typography> : null}
      {listed.data && rows.length === 0 ? <Typography color="text.secondary">No Staff profiles match these filters.</Typography> : null}
      {rows.length > 0 ? (
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 1.5 }}>
          {rows.map((profile) => (
            <Box component="li" key={profile.id} sx={{ borderBottom: 1, borderColor: "divider", pb: 1.5, display: "flex", flexDirection: "column", gap: 0.75 }}>
              <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                {profile.display_name || profile.full_name || "Untitled profile"}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {profile.status} · {profile.category} · {profile.professional_title || "No title"} · /{profile.slug || "—"}
                {profile.can_edit_canonical ? "" : " · view only"}
              </Typography>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                <Button size="small" component={Link} href={`${staffAdminHref(site.id)}/${profile.id}/edit`}>Edit</Button>
                <Button size="small" component={Link} href={`${staffAdminHref(site.id)}/${profile.id}/preview`}>Preview</Button>
                {profile.can_edit_canonical && profile.status === "DRAFT" ? (
                  <Button size="small" disabled={busyId === profile.id} onClick={() => void runAction(profile, "publish")}>Publish</Button>
                ) : null}
                {profile.can_edit_canonical && profile.status !== "ARCHIVED" ? (
                  <Button size="small" disabled={busyId === profile.id} onClick={() => void runAction(profile, "archive")}>Archive</Button>
                ) : null}
              </Box>
            </Box>
          ))}
        </Box>
      ) : null}
      {count > 20 ? (
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
          <Typography variant="body2" sx={{ alignSelf: "center" }}>Page {page}</Typography>
          <Button disabled={page * 20 >= count} onClick={() => setPage((value) => value + 1)}>Next</Button>
        </Box>
      ) : null}
    </Stack>
  );
}

export function SiteStaffDirectoryNew() {
  const { site } = useSiteAdmin();
  return <SiteStaffProfileEditorPage siteId={site.id} mode="create" />;
}

export { SiteStaffProfileEditorPage };
