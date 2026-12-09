"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {useEffect, useState} from "react";
import IconButton from "@mui/material/IconButton";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import {RichTextEditor} from "@/sites/rich-text-editor";

import {
  archiveCourseCatalogCourse,
  createCourseCatalogCourse,
  listCourseCatalogCourses,
  updateCourseCatalogCourse,
  listCourseCatalogRelationships,
  createCourseCatalogRelationship,
  deleteCourseCatalogRelationship,
} from "@/app/sites/course-catalog-actions";
import type {CourseCatalogCourse} from "@/app/sites/course-catalog-actions";
import type {CourseCatalogRelationship} from "@/app/sites/course-catalog-actions";
import {useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";
import {SiteCourseCatalogResourcesPanel} from "@/sites/site-course-catalog-resources";

export function SiteCourseCatalogCoursesPanel() {
  const {site} = useSiteAdmin();
  const [rows, setRows] = useState<CourseCatalogCourse[]>([]);
  const [count, setCount] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<CourseCatalogCourse | null>(null);
  const [relationships, setRelationships] = useState<CourseCatalogRelationship[]>([]);
  const [relationshipCourseId, setRelationshipCourseId] = useState("");
  const [relationshipKind, setRelationshipKind] = useState<"PREREQUISITE" | "COREQUISITE">("PREREQUISITE");
  const [relationshipNotes, setRelationshipNotes] = useState("");

  async function load(nextPage = page) {
    setBusy(true);
    setError(null);
    const result = await listCourseCatalogCourses(site.id, {page: nextPage, page_size: 20, search});
    setBusy(false);
    if (!result.ok) {setError("Canonical Courses could not be loaded."); return;}
    setRows(result.data.results);
    setCount(result.data.count);
    setWarnings(result.data.warnings);
    setPage(nextPage);
  }

  useEffect(() => {void load(1);}, [site.id]);

  async function saveCourse() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = editing.id
      ? await updateCourseCatalogCourse(site.id, editing.id, editing)
      : await createCourseCatalogCourse(site.id, editing);
    setBusy(false);
    if (!result.ok) {setError("Course could not be saved. Check code, slug and owning Organization."); return;}
    setNotice(`Canonical Course ${result.data.code} saved.`);
    setEditing(null);
    await load(page);
  }

  async function openEditor(row: CourseCatalogCourse) {
    setEditing({
      ...row,
      syllabus: row.syllabus ?? "",
      learning_outcomes: row.learning_outcomes ?? [],
      contact_hours: row.contact_hours ?? {lecture: 0, lab: 0, tutorial: 0, practical: 0, other: 0},
    });
    if (row.id) {
      const result = await listCourseCatalogRelationships(site.id, row.id);
      setRelationships(result.ok ? result.data : []);
    }
  }

  function newCourse() {
    setEditing({
      id: 0,
      stable_id: "",
      organization_unit: site.organizationId ?? 0,
      code: "",
      slug: "",
      title: "",
      description: "",
      locale: "en",
      status: "DRAFT",
      stewardship: "CANONICAL",
      canonical_url: "",
      version: 0,
      syllabus: "",
      learning_outcomes: [],
      contact_hours: {lecture: 0, lab: 0, tutorial: 0, practical: 0, other: 0},
    });
  }

  async function archiveCourse(row: CourseCatalogCourse) {
    setBusy(true);
    const result = await archiveCourseCatalogCourse(site.id, row.id);
    setBusy(false);
    if (!result.ok) {setError("Course could not be archived."); return;}
    setNotice(`Course ${row.code} archived. Historical curriculum references are retained.`);
    await load(page);
  }

  return (
    <Stack spacing={3}>
      <SiteCourseCatalogNav title="Courses" description="Create and steward canonical Courses independently of Program curriculum assignments." />
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {warnings.map((warning) => <Alert key={warning} severity="warning">{warning}</Alert>)}
      <Box sx={{display: "grid", gap: 2, gridTemplateColumns: {xs: "1fr", md: "1fr auto auto"}}}>
        <TextField label="Search canonical courses" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Button variant="outlined" onClick={() => void load(1)} disabled={busy}>Search</Button>
        <Button variant="contained" onClick={newCourse} disabled={busy}>Create Course</Button>
      </Box>
      {editing ? (
        <Box component="section" aria-label="Canonical Course editor" sx={{display: "grid", gap: 2, gridTemplateColumns: {xs: "1fr", md: "repeat(2, 1fr)"}}}>
          <TextField label="Code" value={editing.code} onChange={(event) => setEditing({...editing, code: event.target.value.toUpperCase()})} />
          <TextField label="Slug" value={editing.slug} onChange={(event) => setEditing({...editing, slug: event.target.value})} />
          <TextField label="Title" value={editing.title} onChange={(event) => setEditing({...editing, title: event.target.value})} />
          <TextField label="Owning Organization ID" type="number" value={editing.organization_unit}
            onChange={(event) => setEditing({...editing, organization_unit: Number(event.target.value)})} />
          <TextField label="Description" multiline minRows={4} value={editing.description}
            onChange={(event) => setEditing({...editing, description: event.target.value})} sx={{gridColumn: {md: "1 / -1"}}} />
          <TextField label="Language" value={editing.locale} onChange={(event) => setEditing({...editing, locale: event.target.value})} />
          {editing.id ? (
            <>
              <Box sx={{gridColumn: "1 / -1"}}>
                <RichTextEditor
                  siteId={site.id}
                  value={editing.syllabus ?? ""}
                  onChange={(value) => setEditing({...editing, syllabus: value})}
                  onSave={() => void saveCourse()}
                  label="Syllabus"
                />
              </Box>
              <Typography component="h3" variant="h6" sx={{gridColumn: "1 / -1"}}>Learning outcomes</Typography>
              {(editing.learning_outcomes ?? []).map((outcome, index) => (
                <Box key={outcome.id} sx={{gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 1, alignItems: "center"}}>
                  <TextField label={`Outcome ${index + 1}`} value={outcome.text}
                    onChange={(event) => setEditing({...editing, learning_outcomes: editing.learning_outcomes.map((item, itemIndex) =>
                      itemIndex === index ? {...item, text: event.target.value} : item)})} />
                  <IconButton aria-label={`Move outcome ${index + 1} up`} disabled={index === 0}
                    onClick={() => {
                      const next = [...editing.learning_outcomes];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      setEditing({...editing, learning_outcomes: next});
                    }}><ArrowUpwardIcon /></IconButton>
                  <IconButton aria-label={`Move outcome ${index + 1} down`} disabled={index === editing.learning_outcomes.length - 1}
                    onClick={() => {
                      const next = [...editing.learning_outcomes];
                      [next[index + 1], next[index]] = [next[index], next[index + 1]];
                      setEditing({...editing, learning_outcomes: next});
                    }}><ArrowDownwardIcon /></IconButton>
                  <IconButton aria-label={`Remove outcome ${index + 1}`}
                    onClick={() => setEditing({...editing, learning_outcomes: editing.learning_outcomes.filter((_, itemIndex) => itemIndex !== index)})}>
                    <DeleteOutlineIcon />
                  </IconButton>
                </Box>
              ))}
              <Button variant="outlined" sx={{justifySelf: "start"}} onClick={() => setEditing({...editing, learning_outcomes: [
                ...(editing.learning_outcomes ?? []),
                {id: String(Date.now()), text: "", order: (editing.learning_outcomes ?? []).length},
              ]})}>Add learning outcome</Button>
              <Typography component="h3" variant="h6" sx={{gridColumn: "1 / -1"}}>Contact hours</Typography>
              {(["lecture", "lab", "tutorial", "practical", "other"] as const).map((key) => (
                <TextField key={key} label={key[0].toUpperCase() + key.slice(1)} type="number"
                  value={editing.contact_hours?.[key] ?? 0}
                  inputProps={{min: 0, step: 0.5}}
                  onChange={(event) => setEditing({...editing, contact_hours: {
                    ...editing.contact_hours,
                    [key]: event.target.value === "" ? 0 : Number(event.target.value),
                  }})} />
              ))}
              <Typography component="h3" variant="h6" sx={{gridColumn: "1 / -1"}}>Prerequisites and corequisites</Typography>
              {relationships.map((relationship) => (
                <Box key={relationship.id} sx={{gridColumn: "1 / -1", display: "flex", gap: 1, alignItems: "center"}}>
                  <Typography sx={{flex: 1}}>{relationship.kind}: Course #{relationship.related_course} — {relationship.notes || "No requirement notes"}</Typography>
                  <IconButton aria-label={`Remove ${relationship.kind.toLowerCase()} relationship`}
                    onClick={async () => {
                      const result = await deleteCourseCatalogRelationship(site.id, editing.id, relationship.id);
                      if (result.ok) setRelationships((previous) => previous.filter((item) => item.id !== relationship.id));
                    }}><DeleteOutlineIcon /></IconButton>
                </Box>
              ))}
              <TextField label="Related canonical Course ID" type="number" value={relationshipCourseId}
                onChange={(event) => setRelationshipCourseId(event.target.value)} />
              <TextField label="Relationship kind" value={relationshipKind}
                onChange={(event) => setRelationshipKind(event.target.value as "PREREQUISITE" | "COREQUISITE")} />
              <TextField label="Requirement notes" value={relationshipNotes}
                onChange={(event) => setRelationshipNotes(event.target.value)} />
              <Button variant="outlined" disabled={!relationshipCourseId} onClick={async () => {
                const result = await createCourseCatalogRelationship(site.id, editing.id, {
                  related_course: Number(relationshipCourseId),
                  kind: relationshipKind,
                  notes: relationshipNotes,
                });
                if (result.ok) {
                  setRelationships((previous) => [...previous, result.data]);
                  setRelationshipCourseId("");
                  setRelationshipNotes("");
                } else {
                  setError("Relationship could not be saved. Check self-reference, duplicates and prerequisite cycles.");
                }
              }}>Add relationship</Button>
            </>
          ) : null}
          {editing.id > 0 ? (
            <SiteCourseCatalogResourcesPanel siteId={site.id} ownerType="courses" ownerId={editing.id} />
          ) : null}
          <Typography variant="body2" sx={{alignSelf: "center"}}>ECTS and core/elective classification belong to curriculum assignments, not this canonical Course.</Typography>
          <Box sx={{gridColumn: "1 / -1", display: "flex", gap: 1}}>
            <Button variant="contained" onClick={() => void saveCourse()} disabled={busy || !editing.code || !editing.slug || !editing.title || !editing.organization_unit}>Save Course</Button>
            <Button onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
          </Box>
        </Box>
      ) : null}
      <Typography role="status">{count} Canonical Course(s)</Typography>
      <Stack spacing={1}>
        {rows.map((row) => (
          <Box key={row.id} sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "1fr auto"}, border: 1, borderColor: "divider", p: 2, borderRadius: 1}}>
            <Box>
              <Typography fontWeight={700}>{row.title}</Typography>
              <Typography variant="body2">{row.code} — /academics/courses/{row.slug}</Typography>
              <Typography variant="caption">{row.status} · Organization #{row.organization_unit}</Typography>
            </Box>
            <Box sx={{display: "flex", flexDirection: "column", gap: 1}}>
              <Button size="small" variant="outlined" onClick={() => void openEditor(row)} disabled={busy}>Edit</Button>
              {row.status !== "ARCHIVED" ? <Button size="small" color="warning" onClick={() => void archiveCourse(row)} disabled={busy}>Archive</Button> : null}
            </Box>
          </Box>
        ))}
      </Stack>
      <Box sx={{display: "flex", gap: 1}}>
        <Button disabled={busy || page <= 1} onClick={() => void load(page - 1)}>Previous</Button>
        <Typography sx={{alignSelf: "center"}}>Page {page}</Typography>
        <Button disabled={busy || page * 20 >= count} onClick={() => void load(page + 1)}>Next</Button>
      </Box>
    </Stack>
  );
}
