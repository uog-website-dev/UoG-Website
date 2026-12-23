"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import {useCallback, useEffect, useState} from "react";

import {
  attachCourseCatalogResource,
  detachCourseCatalogResource,
  listAvailableCourseCatalogDocuments,
  listCourseCatalogResources,
  reorderCourseCatalogResources,
  updateCourseCatalogResource,
} from "@/app/sites/course-catalog-actions";
import type {
  AvailableCourseCatalogDocument,
  CourseCatalogResource,
  CourseCatalogResourceType,
  CourseCatalogResourceVisibility,
} from "@/app/sites/course-catalog-actions";
import {staffErrorMessage} from "@/sites/staff-error";

const resourceTypes: Array<{value: CourseCatalogResourceType; label: string}> = [
  {value: "BROCHURE", label: "Brochure"},
  {value: "CURRICULUM", label: "Curriculum PDF"},
  {value: "SYLLABUS", label: "Syllabus"},
  {value: "COURSE_OUTLINE", label: "Course outline"},
  {value: "ACADEMIC_RESOURCE", label: "Academic resource"},
];

export function SiteCourseCatalogResourcesPanel({
  siteId,
  ownerType,
  ownerId,
}: {
  siteId: number;
  ownerType: "programs" | "courses";
  ownerId: number;
}) {
  const [resources, setResources] = useState<CourseCatalogResource[]>([]);
  const [documents, setDocuments] = useState<AvailableCourseCatalogDocument[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [resourceType, setResourceType] = useState<CourseCatalogResourceType>("ACADEMIC_RESOURCE");
  const [visibility, setVisibility] = useState<CourseCatalogResourceVisibility>("RESTRICTED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (documentSearch: string) => {
    setError(null);
    const [resourceResult, documentResult] = await Promise.all([
      listCourseCatalogResources(siteId, ownerType, ownerId),
      listAvailableCourseCatalogDocuments(siteId, documentSearch),
    ]);
    if (resourceResult.ok) setResources(resourceResult.data);
    else setError(resourceResult.error);
    if (documentResult.ok) setDocuments(documentResult.data);
    else setError(documentResult.error);
  }, [ownerId, ownerType, siteId]);

  useEffect(() => {
    void load("");
  }, [load]);

  const attachedDocumentIds = new Set(
    resources.map((resource) => resource.document_id).filter((id): id is string => Boolean(id)),
  );
  const selectableDocuments = documents.filter((document) => !attachedDocumentIds.has(document.id));

  async function attach() {
    if (!selectedDocumentId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await attachCourseCatalogResource(siteId, ownerType, ownerId, {
      document_id: selectedDocumentId,
      title: title.trim(),
      description: description.trim(),
      resource_type: resourceType,
      visibility,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSelectedDocumentId("");
    setTitle("");
    setDescription("");
    setNotice(`Attached "${result.data.title}" by reference. The shared Document was not copied.`);
    await load(search);
  }

  async function move(index: number, delta: -1 | 1) {
    const next = [...resources];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setBusy(true);
    setError(null);
    const result = await reorderCourseCatalogResources(
      siteId,
      ownerType,
      ownerId,
      next.map((resource) => resource.id),
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setResources(result.data);
    setNotice("Resource display order updated.");
  }

  async function save(resource: CourseCatalogResource) {
    setBusy(true);
    setError(null);
    const result = await updateCourseCatalogResource(siteId, ownerType, ownerId, resource.id, {
      title: resource.title,
      description: resource.description,
      resource_type: resource.resource_type,
      visibility: resource.visibility,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setResources((current) => current.map((item) => item.id === result.data.id ? result.data : item));
    setNotice(`Saved details for "${result.data.title}".`);
  }

  async function detach(resource: CourseCatalogResource) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await detachCourseCatalogResource(siteId, ownerType, ownerId, resource.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setResources((current) => current.filter((item) => item.id !== resource.id));
    setNotice(`Detached "${resource.title}". The shared Document was not deleted.`);
  }

  const errorMessage = staffErrorMessage(error);

  return (
    <Paper component="section" variant="outlined" sx={{p: 2, gridColumn: "1 / -1"}} data-testid="course-catalog-resources-panel">
      <Stack spacing={2}>
        <Box>
          <Typography variant="h6">Academic documents</Typography>
          <Typography variant="body2" color="text.secondary">
            Associate existing Site Documents. Public visibility requires both a public association and an eligible Document; restricted files retain Document Management authorization.
          </Typography>
        </Box>
        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        {notice ? <Alert severity="success">{notice}</Alert> : null}
        <Stack direction={{xs: "column", md: "row"}} spacing={1} alignItems={{md: "flex-start"}}>
          <TextField
            label="Search Documents"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            fullWidth
            disabled={busy}
          />
          <Button variant="outlined" onClick={() => void load(search)} disabled={busy}>Search Documents</Button>
        </Stack>
        <Stack direction={{xs: "column", md: "row"}} spacing={1} alignItems={{md: "flex-start"}}>
          <TextField
            select
            label="Existing Document"
            value={selectedDocumentId}
            onChange={(event) => setSelectedDocumentId(event.target.value)}
            fullWidth
            helperText={selectableDocuments.length ? "Select an authorized existing Document." : "No additional approved Documents are available."}
            disabled={busy || selectableDocuments.length === 0}
          >
            {selectableDocuments.map((document) => (
              <MenuItem key={document.id} value={document.id}>
                {document.title} — {document.original_filename} (Site {document.site})
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Resource type"
            value={resourceType}
            onChange={(event) => setResourceType(event.target.value as CourseCatalogResourceType)}
            sx={{minWidth: {md: 190}}}
            disabled={busy}
          >
            {resourceTypes.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
          </TextField>
          <TextField
            select
            label="Association visibility"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as CourseCatalogResourceVisibility)}
            sx={{minWidth: {md: 170}}}
            disabled={busy}
          >
            <MenuItem value="RESTRICTED">Restricted</MenuItem>
            <MenuItem value="PUBLIC">Public</MenuItem>
          </TextField>
          <Button variant="contained" onClick={() => void attach()} disabled={busy || !selectedDocumentId}>Add resource</Button>
        </Stack>
        <TextField label="Display title (optional)" value={title} onChange={(event) => setTitle(event.target.value)} disabled={busy} />
        <TextField label="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} multiline minRows={2} disabled={busy} />
        <Divider />
        {resources.length === 0 ? <Typography variant="body2">No academic documents are associated.</Typography> : null}
        {resources.map((resource, index) => (
          <Box key={resource.id} sx={{display: "grid", gap: 1.5, gridTemplateColumns: {xs: "1fr", md: "1fr auto"}, alignItems: "start"}}>
            <Stack spacing={1}>
              <Typography fontWeight={700}>{resource.document_title ?? resource.title}</Typography>
              <Typography variant="caption">
                Document {resource.document_status} · {resource.effective_visibility} · {resource.original_filename ?? "File unavailable"}
              </Typography>
              {!resource.available ? <Alert severity="warning">{resource.unavailable_reason || "The linked Document is unavailable."}</Alert> : null}
              <TextField label="Display title" value={resource.title} onChange={(event) => setResources((current) =>
                current.map((item) => item.id === resource.id ? {...item, title: event.target.value} : item))} disabled={busy} />
              <TextField label="Description" value={resource.description} onChange={(event) => setResources((current) =>
                current.map((item) => item.id === resource.id ? {...item, description: event.target.value} : item))} multiline minRows={2} disabled={busy} />
              <Stack direction={{xs: "column", sm: "row"}} spacing={1}>
                <TextField select label="Resource type" value={resource.resource_type} onChange={(event) => setResources((current) =>
                  current.map((item) => item.id === resource.id ? {...item, resource_type: event.target.value as CourseCatalogResourceType} : item))} disabled={busy} fullWidth>
                  {resourceTypes.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
                </TextField>
                <TextField select label="Association visibility" value={resource.visibility} onChange={(event) => setResources((current) =>
                  current.map((item) => item.id === resource.id ? {...item, visibility: event.target.value as CourseCatalogResourceVisibility} : item))} disabled={busy} fullWidth>
                  <MenuItem value="RESTRICTED">Restricted</MenuItem>
                  <MenuItem value="PUBLIC">Public</MenuItem>
                </TextField>
              </Stack>
              <Button variant="outlined" onClick={() => void save(resource)} disabled={busy}>Save metadata</Button>
            </Stack>
            <Stack direction="row" justifyContent={{xs: "flex-start", md: "flex-end"}}>
              <IconButton aria-label={`Move ${resource.title} up`} disabled={busy || index === 0} onClick={() => void move(index, -1)}><ArrowUpwardIcon /></IconButton>
              <IconButton aria-label={`Move ${resource.title} down`} disabled={busy || index === resources.length - 1} onClick={() => void move(index, 1)}><ArrowDownwardIcon /></IconButton>
              <IconButton aria-label={`Detach ${resource.title}`} disabled={busy} onClick={() => void detach(resource)}><DeleteOutlineIcon /></IconButton>
            </Stack>
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}
