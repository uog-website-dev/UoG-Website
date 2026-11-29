"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";

import type { StaffPublicationAssociation, StaffPublicationInput, StaffPublicationType } from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import {
  createStaffProfilePublication,
  deleteStaffProfilePublication,
  listStaffProfilePublications,
  reorderStaffProfilePublications,
  replaceStaffResearchKeywords,
} from "@/app/sites/staff-research-actions";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

const TYPES: { value: StaffPublicationType; label: string }[] = [
  { value: "JOURNAL", label: "Journal article" },
  { value: "CONFERENCE", label: "Conference paper" },
  { value: "BOOK", label: "Book" },
  { value: "CHAPTER", label: "Book chapter" },
  { value: "REPORT", label: "Report" },
  { value: "THESIS", label: "Thesis" },
  { value: "PREPRINT", label: "Preprint" },
  { value: "OTHER", label: "Other" },
];

export function SiteStaffResearchEditor({
  siteId,
  profileId,
  canEdit,
  initialKeywords = [],
  readOnly = false,
}: {
  siteId: number;
  profileId: string;
  canEdit: boolean;
  initialKeywords?: string[];
  readOnly?: boolean;
}) {
  const toast = useToast();
  const disabled = readOnly || !canEdit;
  const [keywords, setKeywords] = useState<string[]>(initialKeywords);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [publications, setPublications] = useState<StaffPublicationAssociation[]>([]);
  const [draft, setDraft] = useState<StaffPublicationInput>({
    title: "",
    authors: "",
    year: null,
    venue: "",
    doi: "",
    url: "",
    publication_type: "JOURNAL",
    description: "",
  });
  const [warnings, setWarnings] = useState<NonNullable<StaffPublicationAssociation["duplicate_warnings"]>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  async function reloadPublications() {
    setPublications(unwrap(await listStaffProfilePublications(siteId, profileId)).results);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        await reloadPublications();
      } catch (cause) {
        if (!cancelled) setError(cause);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, profileId]);

  async function saveKeywords(next: string[]) {
    setBusy(true);
    setError(null);
    try {
      const rows = unwrap(await replaceStaffResearchKeywords(siteId, profileId, next)).results;
      setKeywords(rows.map((row) => row.label));
      toast.success("Research keywords updated.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function addPublication() {
    setBusy(true);
    setError(null);
    setWarnings([]);
    try {
      const created = unwrap(await createStaffProfilePublication(siteId, profileId, draft));
      setWarnings(created.data.duplicate_warnings ?? []);
      setDraft({
        title: "",
        authors: "",
        year: null,
        venue: "",
        doi: "",
        url: "",
        publication_type: "JOURNAL",
        description: "",
      });
      await reloadPublications();
      toast.success("Publication associated.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function removePublication(row: StaffPublicationAssociation) {
    if (row.version == null) return;
    const etag = `"site-staff-pub-assoc-${profileId}-${row.id}-v${row.version}"`;
    setBusy(true);
    setError(null);
    try {
      unwrap(await deleteStaffProfilePublication(siteId, profileId, row.id, etag));
      await reloadPublications();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function movePublication(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= publications.length) return;
    const order = publications.map((row) => row.id);
    [order[index], order[next]] = [order[next], order[index]];
    setBusy(true);
    setError(null);
    try {
      setPublications(unwrap(await reorderStaffProfilePublications(siteId, profileId, order)).results);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3}>
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {!canEdit ? (
        <Typography color="text.secondary" variant="body2">
          Only the stewarding Site may change canonical research details.
        </Typography>
      ) : null}
      {warnings.map((warning) => (
        <Alert key={`${warning.code}-${warning.publication_id}`} severity="warning">
          {warning.message}
        </Alert>
      ))}

      <Box component="section" aria-labelledby="staff-keywords-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxWidth: 720 }}>
        <Typography id="staff-keywords-heading" variant="h6" component="h2">
          Research keywords
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {keywords.map((label) => (
            <Chip
              key={label}
              label={label}
              onDelete={
                disabled
                  ? undefined
                  : () => {
                      const next = keywords.filter((item) => item !== label);
                      void saveKeywords(next);
                    }
              }
              disabled={busy}
            />
          ))}
        </Stack>
        {!disabled ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <TextField
              size="small"
              label="Add keyword"
              value={keywordDraft}
              onChange={(e) => setKeywordDraft(e.target.value)}
              disabled={busy}
            />
            <Button
              variant="outlined"
              disabled={busy || !keywordDraft.trim()}
              onClick={() => {
                const next = [...keywords, keywordDraft.trim()];
                setKeywordDraft("");
                void saveKeywords(next);
              }}
            >
              Add
            </Button>
          </Box>
        ) : null}
      </Box>

      <Box component="section" aria-labelledby="staff-publications-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxWidth: 720 }}>
        <Typography id="staff-publications-heading" variant="h6" component="h2">
          Publications
        </Typography>
        <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2 }}>
          {publications.map((row, index) => {
            const detail = row.publication_detail;
            return (
              <Box component="li" key={row.id}>
                <Typography fontWeight={600}>{detail?.title || "Publication"}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {[detail?.authors, detail?.year, detail?.venue, detail?.doi].filter(Boolean).join(" · ")}
                </Typography>
                {!disabled ? (
                  <Box sx={{ display: "flex", gap: 1, mt: 0.5 }}>
                    <Button size="small" disabled={busy || index === 0} onClick={() => void movePublication(index, -1)}>Up</Button>
                    <Button size="small" disabled={busy || index === publications.length - 1} onClick={() => void movePublication(index, 1)}>Down</Button>
                    <Button size="small" color="warning" disabled={busy} onClick={() => void removePublication(row)}>Remove</Button>
                  </Box>
                ) : null}
              </Box>
            );
          })}
        </Stack>
        {!disabled ? (
          <Stack spacing={1}>
            <TextField label="Title" value={draft.title ?? ""} onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))} error={Boolean(fields.title)} helperText={fields.title} disabled={busy} fullWidth required />
            <TextField label="Authors" value={draft.authors ?? ""} onChange={(e) => setDraft((p) => ({ ...p, authors: e.target.value }))} disabled={busy} fullWidth />
            <TextField label="Year" type="number" value={draft.year ?? ""} onChange={(e) => setDraft((p) => ({ ...p, year: e.target.value ? Number(e.target.value) : null }))} error={Boolean(fields.year)} helperText={fields.year} disabled={busy} fullWidth />
            <TextField label="Venue" value={draft.venue ?? ""} onChange={(e) => setDraft((p) => ({ ...p, venue: e.target.value }))} disabled={busy} fullWidth />
            <TextField label="DOI" value={draft.doi ?? ""} onChange={(e) => setDraft((p) => ({ ...p, doi: e.target.value }))} error={Boolean(fields.doi)} helperText={fields.doi ?? "Optional 10.xxxx/…"} disabled={busy} fullWidth />
            <TextField label="URL" value={draft.url ?? ""} onChange={(e) => setDraft((p) => ({ ...p, url: e.target.value }))} error={Boolean(fields.url)} helperText={fields.url ?? "http(s) only"} disabled={busy} fullWidth />
            <TextField select label="Type" value={draft.publication_type ?? "OTHER"} onChange={(e) => setDraft((p) => ({ ...p, publication_type: e.target.value as StaffPublicationType }))} disabled={busy} fullWidth>
              {TYPES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
            </TextField>
            <TextField label="Description (HTML sanitized)" value={draft.description ?? ""} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} disabled={busy} fullWidth multiline minRows={2} />
            <TextField label="Associate existing publication ID" value={draft.publication ?? ""} onChange={(e) => setDraft((p) => ({ ...p, publication: e.target.value || undefined }))} helperText="Optional: link a shared publication without creating a new record" disabled={busy} fullWidth />
            <Button variant="outlined" disabled={busy || (!(draft.title || "").trim() && !draft.publication)} onClick={() => void addPublication()}>
              Add publication
            </Button>
          </Stack>
        ) : null}
      </Box>
    </Stack>
  );
}
