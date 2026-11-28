"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {useEffect, useState} from "react";

import {
  createCourseCatalogAssignment,
  deleteCourseCatalogAssignment,
  listCourseCatalogAssignments,
  updateCourseCatalogAssignment,
} from "@/app/sites/course-catalog-actions";
import type {CourseCatalogAssignment} from "@/app/sites/course-catalog-actions";
import {useSiteAdmin} from "@/sites/site-admin-frame";

export function SiteCourseCatalogAssignmentPanel({programId, programTitle}: {programId: number; programTitle: string}) {
  const {site} = useSiteAdmin();
  const [rows, setRows] = useState<CourseCatalogAssignment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    course: 0,
    curriculum_version: 1,
    semester: 1,
    elective_group: "",
    ects: "6.00",
    classification: "CORE" as "CORE" | "ELECTIVE",
    repeat_allowed: false,
    local_notes: "",
  });

  async function load() {
    const result = await listCourseCatalogAssignments(site.id, programId);
    if (!result.ok) {setError("Curriculum assignments could not be loaded."); return;}
    setRows(result.data.results);
  }

  useEffect(() => {void load();}, [site.id, programId]);

  async function save() {
    setError(null);
    setNotice(null);
    const result = await createCourseCatalogAssignment(site.id, programId, {
      ...draft,
      ects: draft.ects,
      status: "DRAFT",
    });
    if (!result.ok) {setError("Assignment could not be saved. Check placement, ownership and published immutability."); return;}
    setNotice("Curriculum assignment created.");
    await load();
  }

  async function publish(row: CourseCatalogAssignment) {
    const result = await updateCourseCatalogAssignment(site.id, programId, row.id, {status: "PUBLISHED"});
    if (!result.ok) {setError("Published curriculum assignment could not be created."); return;}
    setNotice("Curriculum assignment published. It can no longer be changed in place.");
    await load();
  }

  return (
    <Stack spacing={2} sx={{border: 1, borderColor: "divider", borderRadius: 1, p: 2}}>
      <Typography component="h2" variant="h6">Curriculum assignments: {programTitle}</Typography>
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Box sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "repeat(3, 1fr)"}}}>
        <TextField label="Canonical Course ID" type="number" value={draft.course}
          onChange={(event) => setDraft({...draft, course: Number(event.target.value)})} />
        <TextField label="Curriculum version" type="number" value={draft.curriculum_version}
          onChange={(event) => setDraft({...draft, curriculum_version: Number(event.target.value)})} />
        <TextField label="Semester" type="number" value={draft.semester}
          onChange={(event) => setDraft({...draft, semester: Number(event.target.value)})} inputProps={{min: 1, max: 20}} />
        <TextField label="ECTS" value={draft.ects}
          onChange={(event) => setDraft({...draft, ects: event.target.value})} helperText="0.00–120.00" />
        <TextField select label="Classification" value={draft.classification}
          onChange={(event) => setDraft({...draft, classification: event.target.value as "CORE" | "ELECTIVE"})}>
          <MenuItem value="CORE">Core</MenuItem>
          <MenuItem value="ELECTIVE">Elective</MenuItem>
        </TextField>
        <TextField label="Elective group" value={draft.elective_group}
          onChange={(event) => setDraft({...draft, elective_group: event.target.value})} />
        <TextField label="Local notes" value={draft.local_notes}
          onChange={(event) => setDraft({...draft, local_notes: event.target.value})} sx={{gridColumn: {md: "1 / -1"}}} />
        <Box sx={{gridColumn: "1 / -1", display: "flex", gap: 1}}>
          <Button variant="contained" onClick={() => void save()} disabled={!draft.course}>Add assignment</Button>
          <TextField
            select
            label="Repeat rule"
            value={draft.repeat_allowed ? "ALLOW" : "BLOCK"}
            onChange={(event) => setDraft({...draft, repeat_allowed: event.target.value === "ALLOW"})}
            sx={{minWidth: 180}}
          >
            <MenuItem value="BLOCK">Do not repeat placement</MenuItem>
            <MenuItem value="ALLOW">Explicit repeat permitted</MenuItem>
          </TextField>
        </Box>
      </Box>
      {rows.map((row) => (
        <Box key={row.id} sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "1fr auto"}}}>
          <Box>
            <Typography fontWeight={700}>Course #{row.course} · {row.classification}</Typography>
            <Typography variant="body2">ECTS {row.ects ?? "—"} · Version {row.curriculum_version} · Semester {row.semester ?? "Elective"}</Typography>
            <Typography variant="caption">{row.status}</Typography>
          </Box>
          {row.status !== "PUBLISHED" ? (
            <Button size="small" variant="outlined" onClick={() => void publish(row)}>Publish</Button>
          ) : <Typography variant="caption">Immutable published assignment</Typography>}
        </Box>
      ))}
    </Stack>
  );
}
