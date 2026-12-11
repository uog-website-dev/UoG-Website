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
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import {RichTextEditor} from "@/sites/rich-text-editor";
import {SiteCourseCatalogAssignmentPanel} from "@/sites/site-course-catalog-assignment-panel";
import {SiteCourseCatalogResourcesPanel} from "@/sites/site-course-catalog-resources";

import {archiveCourseCatalogProgram, createCourseCatalogProgram, listCourseCatalogPrograms, updateCourseCatalogProgram} from "@/app/sites/course-catalog-actions";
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
  const [editing, setEditing] = useState<CourseCatalogProgram | null>(null);
  const [assignmentProgram, setAssignmentProgram] = useState<{id: number; title: string} | null>(null);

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

  function openEditor(row: CourseCatalogProgram) {
    setEditing({
      ...row,
      learning_outcomes: row.learning_outcomes ?? [],
      academic_contact: row.academic_contact ?? {},
      external_references: row.external_references ?? [],
    });
  }

  async function saveAcademicInfo() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    const result = await updateCourseCatalogProgram(site.id, editing.id, {
      overview: editing.overview,
      objectives: editing.objectives,
      learning_outcomes: editing.learning_outcomes.map((outcome, order) => ({...outcome, order})),
      admission_requirements: editing.admission_requirements,
      graduation_requirements: editing.graduation_requirements,
      career_opportunities: editing.career_opportunities,
      delivery_language: editing.delivery_language,
      academic_contact: editing.academic_contact,
      admission_notes: editing.admission_notes,
      external_references: editing.external_references,
    });
    setBusy(false);
    if (!result.ok) {setError("Academic information could not be saved. Check rich text and external links."); return;}
    setEditing(null);
    setNotice(`Academic information saved for ${result.data.code}.`);
    await load(page, search);
  }

  function setEditingField<K extends keyof CourseCatalogProgram>(key: K, value: CourseCatalogProgram[K]) {
    setEditing((previous) => previous ? {...previous, [key]: value} : previous);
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
            <Box sx={{display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 1}}>
              <Button size="small" variant="outlined" onClick={() => openEditor(row)} disabled={busy}>Edit academic info</Button>
              <Button size="small" variant="outlined" onClick={() => setAssignmentProgram({id: row.id, title: row.title})} disabled={busy}>Curriculum</Button>
              {row.status !== "ARCHIVED" ? <Button size="small" color="warning" onClick={() => void archiveProgram(row)} disabled={busy}>Archive</Button> : <Typography variant="caption">Archived</Typography>}
            </Box>
          </Box>
        ))}
      </Stack>
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} fullWidth maxWidth="md">
        <DialogTitle>Academic information: {editing?.title}</DialogTitle>
        <DialogContent sx={{display: "flex", flexDirection: "column", gap: 2, pt: 2}}>
          {editing ? (
            <>
              {(["overview", "objectives", "admission_requirements", "graduation_requirements", "career_opportunities", "admission_notes"] as const).map((field) => (
                <RichTextEditor
                  key={field}
                  siteId={site.id}
                  canUseMedia={false}
                  value={editing[field] || ""}
                  onChange={(value) => setEditingField(field, value)}
                  onSave={() => void saveAcademicInfo()}
                  label={field.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase())}
                />
              ))}
              <TextField label="Delivery language" value={editing.delivery_language}
                onChange={(event) => setEditingField("delivery_language", event.target.value)} />
              <TextField label="Academic contact name" value={String(editing.academic_contact?.name ?? "")}
                onChange={(event) => setEditingField("academic_contact", {...editing.academic_contact, name: event.target.value})} />
              <TextField label="Academic contact email" value={String(editing.academic_contact?.email ?? "")}
                onChange={(event) => setEditingField("academic_contact", {...editing.academic_contact, email: event.target.value})} />
              <Typography component="h3" variant="h6">Learning outcomes</Typography>
              {editing.learning_outcomes.map((outcome, index) => (
                <Box key={outcome.id} sx={{display: "grid", gridTemplateColumns: "1fr auto auto auto", alignItems: "center", gap: 1}}>
                  <TextField
                    label={`Outcome ${index + 1}`}
                    value={outcome.text}
                    onChange={(event) => setEditingField("learning_outcomes", editing.learning_outcomes.map((item, itemIndex) =>
                      itemIndex === index ? {...item, text: event.target.value} : item))}
                  />
                  <IconButton aria-label={`Move outcome ${index + 1} up`} disabled={index === 0}
                    onClick={() => {
                      const next = [...editing.learning_outcomes];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      setEditingField("learning_outcomes", next);
                    }}><ArrowUpwardIcon /></IconButton>
                  <IconButton aria-label={`Move outcome ${index + 1} down`} disabled={index === editing.learning_outcomes.length - 1}
                    onClick={() => {
                      const next = [...editing.learning_outcomes];
                      [next[index + 1], next[index]] = [next[index], next[index + 1]];
                      setEditingField("learning_outcomes", next);
                    }}><ArrowDownwardIcon /></IconButton>
                  <IconButton aria-label={`Remove outcome ${index + 1}`} onClick={() => setEditingField(
                    "learning_outcomes",
                    editing.learning_outcomes.filter((_, itemIndex) => itemIndex !== index),
                  )}><DeleteOutlineIcon /></IconButton>
                </Box>
              ))}
              <Button variant="outlined" onClick={() => setEditingField("learning_outcomes", [
                ...editing.learning_outcomes,
                {id: String(Date.now()), text: "", order: editing.learning_outcomes.length},
              ])}>Add learning outcome</Button>
              <Typography component="h3" variant="h6">External reference links</Typography>
              {editing.external_references.map((reference, index) => (
                <Box key={`${reference.url}-${index}`} sx={{display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 1}}>
                  <TextField label="Link label" value={reference.label}
                    onChange={(event) => setEditingField("external_references", editing.external_references.map((item, itemIndex) =>
                      itemIndex === index ? {...item, label: event.target.value} : item))} />
                  <TextField label="https://..." value={reference.url}
                    onChange={(event) => setEditingField("external_references", editing.external_references.map((item, itemIndex) =>
                      itemIndex === index ? {...item, url: event.target.value} : item))} />
                  <IconButton aria-label={`Remove reference ${index + 1}`} onClick={() => setEditingField(
                    "external_references",
                    editing.external_references.filter((_, itemIndex) => itemIndex !== index),
                  )}><DeleteOutlineIcon /></IconButton>
                </Box>
              ))}
              <Button variant="outlined" onClick={() => setEditingField("external_references", [
                ...editing.external_references,
                {label: "", url: ""},
              ])}>Add external reference</Button>
            </>
          ) : null}
          {editing?.id ? (
            <SiteCourseCatalogResourcesPanel siteId={site.id} ownerType="programs" ownerId={editing.id} />
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="contained" onClick={() => void saveAcademicInfo()} disabled={busy}>Save academic information</Button>
        </DialogActions>
      </Dialog>
      <Box sx={{display: "flex", gap: 1}}>
        <Button disabled={busy || page <= 1} onClick={() => void load(page - 1, search)}>Previous</Button>
        <Typography sx={{alignSelf: "center"}}>Page {page}</Typography>
        <Button disabled={busy || page * 20 >= count} onClick={() => void load(page + 1, search)}>Next</Button>
      </Box>
      {assignmentProgram ? (
        <SiteCourseCatalogAssignmentPanel programId={assignmentProgram.id} programTitle={assignmentProgram.title} />
      ) : null}
    </Stack>
  );
}
