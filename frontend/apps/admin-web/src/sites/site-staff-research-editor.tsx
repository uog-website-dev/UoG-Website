"use client";

import { STAFF_SECTION_SX } from "@/sites/staff-profile-utils";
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

export interface StaffPublicationDraft extends StaffPublicationInput {
  id: string;
}

export function SiteStaffResearchEditor({
  siteId,
  profileId,
  canEdit,
  initialKeywords = [],
  readOnly = false,
  draftKeywords,
  draftPublications,
  onDraftKeywordsChange,
  onDraftPublicationsChange,
  onPendingChange,
}: {
  siteId: number;
  profileId?: string;
  canEdit: boolean;
  initialKeywords?: string[];
  readOnly?: boolean;
  draftKeywords?: string[];
  draftPublications?: StaffPublicationDraft[];
  onDraftKeywordsChange?: (rows: string[]) => void;
  onDraftPublicationsChange?: (rows: StaffPublicationDraft[]) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const toast = useToast();
  const drafting = !profileId && Boolean(onDraftKeywordsChange || onDraftPublicationsChange);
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
  const visibleKeywords = drafting ? (draftKeywords ?? []) : keywords;
  const visiblePublications: StaffPublicationAssociation[] = drafting
    ? (draftPublications ?? []).map((row, index) => ({
        id: row.id,
        staff_profile: "",
        publication: row.publication ?? row.id,
        sort_order: index,
        publication_detail: {
          id: row.id,
          home_site: siteId,
          title: row.title ?? "",
          authors: row.authors ?? "",
          year: row.year ?? null,
          venue: row.venue ?? "",
          doi: row.doi ?? "",
          url: row.url ?? "",
          publication_type: row.publication_type ?? "OTHER",
          description: row.description ?? "",
        },
      }))
    : publications;

  useEffect(() => {
    onPendingChange?.(Boolean(keywordDraft.trim() || (draft.title || "").trim() || draft.publication));
  }, [keywordDraft, draft.title, draft.publication, onPendingChange]);

  async function reloadPublications() {
    if (!profileId) return;
    setPublications(unwrap(await listStaffProfilePublications(siteId, profileId)).results);
  }

  useEffect(() => {
    if (!profileId) return;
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
    if (drafting) {
      onDraftKeywordsChange?.(next);
      return;
    }
    if (!profileId) return;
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
    if (drafting) {
      onDraftPublicationsChange?.([
        ...(draftPublications ?? []),
        { ...draft, id: `draft-pub-${(draftPublications ?? []).length + 1}` },
      ]);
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
      return;
    }
    if (!profileId) return;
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
      toast.success("Publication added.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function removePublication(row: StaffPublicationAssociation) {
    if (drafting) {
      onDraftPublicationsChange?.((draftPublications ?? []).filter((item) => item.id !== row.id));
      return;
    }
    if (!profileId || row.version == null) return;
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
    if (next < 0 || next >= visiblePublications.length) return;
    if (drafting) {
      const order = [...(draftPublications ?? [])];
      [order[index], order[next]] = [order[next]!, order[index]!];
      onDraftPublicationsChange?.(order);
      return;
    }
    if (!profileId) return;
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
          Only the Site that owns this profile can change research details.
        </Typography>
      ) : null}
      {warnings.map((warning) => (
        <Alert key={`${warning.code}-${warning.publication_id}`} severity="warning">
          {warning.message}
        </Alert>
      ))}

      <Box component="section" aria-labelledby="staff-keywords-heading" sx={STAFF_SECTION_SX}>
        <Typography id="staff-keywords-heading" variant="h6" component="h2">
          Research keywords
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {visibleKeywords.map((label) => (
            <Chip
              key={label}
              label={label}
              onDelete={
                disabled
                  ? undefined
                  : () => {
                      const next = visibleKeywords.filter((item) => item !== label);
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
                const next = [...visibleKeywords, keywordDraft.trim()];
                setKeywordDraft("");
                void saveKeywords(next);
              }}
            >
              Add
            </Button>
          </Box>
        ) : null}
      </Box>

      <Box component="section" aria-labelledby="staff-publications-heading" sx={STAFF_SECTION_SX}>
        <Typography id="staff-publications-heading" variant="h6" component="h2">
          Publications
        </Typography>
        <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2 }}>
          {visiblePublications.map((row, index) => {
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
                    <Button size="small" disabled={busy || index === visiblePublications.length - 1} onClick={() => void movePublication(index, 1)}>Down</Button>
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
            <TextField label="Description" value={draft.description ?? ""} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} disabled={busy} fullWidth multiline minRows={2} />
            <TextField label="Existing publication number" value={draft.publication ?? ""} onChange={(e) => setDraft((p) => ({ ...p, publication: e.target.value || undefined }))} helperText="Optional. Use this to link a publication that is already recorded instead of adding it again." disabled={busy} fullWidth />
            <Button variant="outlined" disabled={busy || (!(draft.title || "").trim() && !draft.publication)} onClick={() => void addPublication()}>
              Add publication
            </Button>
          </Stack>
        ) : null}
      </Box>
    </Stack>
  );
}
