"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Stack from "@mui/material/Stack";
import {useEffect, useState} from "react";
import {MediaPickerDialog} from "@/sites/media-picker";
import type {MediaPickerResult} from "@/sites/media-picker";

import {archiveCourseCatalogProgram, createCourseCatalogProgram, listCourseCatalogPrograms} from "@/app/sites/course-catalog-actions";
import type {CourseCatalogProgram} from "@/app/sites/course-catalog-actions";
import {useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";

export function SiteCourseCatalogProgramsPanel() {
  const {site} = useSiteAdmin();
  const [rows, setRows] = useState<CourseCatalogProgram[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState({code: "", slug: "", title: "", organization_unit: site.organizationId ?? 0, academic_level: "UNDERGRADUATE", image_asset: null as string | null});
  const [mediaOpen, setMediaOpen] = useState(false);
  const [selectedImage, setSelectedImage] = useState<MediaPickerResult | null>(null);

  async function load(nextPage = page, nextSearch = search) {
    setBusy(true);
    setError(null);
    const result = await listCourseCatalogPrograms(site.id, {page: nextPage, page_size: 20, search: nextSearch});
    setBusy(false);
    if (!result.ok) {setError("Program list could not be loaded."); return;}
    setRows(result.data.results);
    setCount(result.data.count);
    setPage(nextPage);
  }

  useEffect(() => {void load(1, "");}, [site.id]);

  async function createProgram() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await createCourseCatalogProgram(site.id, {
      ...draft,
      summary: "",
      description: "",
      degree_award: "",
      duration_unit: "",
      duration_value: null,
      study_modes: [],
      contacts: [],
      image_asset: draft.image_asset,
      locale: "en",
      status: "DRAFT",
    });
    setBusy(false);
    if (!result.ok) {setError("Program could not be created. Check code, slug and Organization."); return;}
    setNotice(`Program ${result.data.code} created.`);
    setDraft({code: "", slug: "", title: "", organization_unit: site.organizationId ?? 0, academic_level: "UNDERGRADUATE", image_asset: null});
    setSelectedImage(null);
    await load(1, search);
  }

  async function archiveProgram(row: CourseCatalogProgram) {
    setBusy(true);
    const result = await archiveCourseCatalogProgram(site.id, row.id);
    setBusy(false);
    if (!result.ok) {setError("Program could not be archived."); return;}
    setNotice(`Program ${row.code} archived.`);
    await load(page, search);
  }

  return (
    <Stack spacing={3}>
      <SiteCourseCatalogNav title="Programs" description="Create, search, preview and archive Site academic programs." />
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Box component="section" sx={{display: "grid", gap: 2, gridTemplateColumns: {xs: "1fr", md: "1fr 1fr"}, alignItems: "end"}}>
        <TextField label="Search" value={search} onChange={(event) => setSearch(event.target.value)} disabled={busy} />
        <Button variant="outlined" onClick={() => void load(1, search)} disabled={busy}>Apply search</Button>
      </Box>
      <Box component="section" aria-label="Create Program" sx={{display: "grid", gap: 2, gridTemplateColumns: {xs: "1fr", md: "repeat(3, 1fr)"}}}>
        <TextField label="Code" value={draft.code} onChange={(event) => setDraft({...draft, code: event.target.value.toUpperCase()})} disabled={busy} />
        <TextField label="Slug" value={draft.slug} onChange={(event) => setDraft({...draft, slug: event.target.value})} disabled={busy} />
        <TextField label="Title" value={draft.title} onChange={(event) => setDraft({...draft, title: event.target.value})} disabled={busy} />
        <TextField label="Organization ID" type="number" value={draft.organization_unit} onChange={(event) => setDraft({...draft, organization_unit: Number(event.target.value)})} disabled={busy} />
        <TextField label="Academic level" value={draft.academic_level} onChange={(event) => setDraft({...draft, academic_level: event.target.value})} disabled={busy} />
        <Box sx={{display: "flex", alignItems: "center", gap: 1}}>
          <Button variant="outlined" onClick={() => setMediaOpen(true)} disabled={busy}>Choose approved image</Button>
          <Typography variant="body2">{selectedImage?.originalFilename ?? "Using fallback image"}</Typography>
        </Box>
        <Button variant="contained" onClick={() => void createProgram()} disabled={busy || !draft.code || !draft.slug || !draft.title || !draft.organization_unit}>Create Program</Button>
      </Box>
      <MediaPickerDialog
        open={mediaOpen}
        siteId={site.id}
        title="Choose a Program image"
        onCancel={() => setMediaOpen(false)}
        onConfirm={(result) => {
          setSelectedImage(result);
          setDraft((previous) => ({...previous, image_asset: result.assetId}));
          setMediaOpen(false);
        }}
      />
      <Typography role="status">{count} Program(s)</Typography>
      <Stack spacing={1}>
        {rows.map((row) => (
          <Box key={row.id} sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "1fr auto"}, border: 1, borderColor: "divider", p: 2, borderRadius: 1}}>
            <Box sx={{display: "flex", gap: 2, alignItems: "center"}}>
              {row.image_asset_url ? (
                <Box component="img" src={row.image_asset_url} alt={row.image_alt_text || row.title}
                  onError={(event) => {event.currentTarget.style.display = "none";}}
                  sx={{width: 96, height: 64, objectFit: "cover", borderRadius: 1, bgcolor: "grey.100"}} />
              ) : (
                <Box role="img" aria-label={`No approved image available for ${row.title}`}
                  sx={{width: 96, height: 64, borderRadius: 1, bgcolor: "grey.200", display: "grid", placeItems: "center"}}>
                  <Typography variant="caption">Fallback</Typography>
                </Box>
              )}
              <Box><Typography fontWeight={700}>{row.title}</Typography><Typography variant="body2">{row.code} — /academics/programs/{row.slug}</Typography><Typography variant="caption">{row.status} · Organization #{row.organization_unit}</Typography></Box>
            </Box>
            {row.status !== "ARCHIVED" ? <Button size="small" color="warning" onClick={() => void archiveProgram(row)} disabled={busy}>Archive</Button> : <Typography variant="caption">Archived</Typography>}
          </Box>
        ))}
      </Stack>
      <Box sx={{display: "flex", gap: 1}}>
        <Button disabled={busy || page <= 1} onClick={() => void load(page - 1, search)}>Previous</Button>
        <Typography sx={{alignSelf: "center"}}>Page {page}</Typography>
        <Button disabled={busy || page * 20 >= count} onClick={() => void load(page + 1, search)}>Next</Button>
      </Box>
    </Stack>
  );
}
