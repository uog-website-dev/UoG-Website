"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  VACANCY_DOCUMENT_TYPES,
  VACANCY_DOCUMENT_VERSION_POLICIES,
} from "@uog/types";
import type {
  AvailableVacancyDocumentRecord,
  VacancyDocumentAttachmentRecord,
  VacancyDocumentEffectiveVisibility,
  VacancyDocumentType,
  VacancyDocumentVersionPolicy,
} from "@uog/types";
import { useCallback, useEffect, useState } from "react";

import {
  attachVacancyDocument,
  detachVacancyDocument,
  listAvailableVacancyDocuments,
  listVacancyDocuments,
  reorderVacancyDocuments,
  updateVacancyDocument,
} from "@/app/sites/job-vacancy-actions";
import { staffErrorMessage } from "@/sites/staff-error";

export function formatDocumentBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function documentTypeLabel(value: VacancyDocumentType): string {
  return VACANCY_DOCUMENT_TYPES.find((item) => item.value === value)?.label ?? value;
}

export function formatMimeShort(mime: string | null | undefined): string {
  if (!mime) return "File";
  if (mime === "application/pdf") return "PDF";
  if (mime.includes("wordprocessingml")) return "DOCX";
  if (mime.includes("spreadsheetml")) return "XLSX";
  if (mime === "application/zip") return "ZIP";
  return mime;
}

function visibilityChipColor(
  visibility: VacancyDocumentEffectiveVisibility,
): "success" | "warning" | "error" | "default" | "info" {
  switch (visibility) {
    case "PUBLIC":
      return "success";
    case "LOGIN_REQUIRED":
      return "info";
    case "DRAFT":
      return "warning";
    case "RESTRICTED":
      return "default";
    case "UNAVAILABLE":
      return "error";
    default:
      return "default";
  }
}

export function SiteJobVacancyDocumentsPanel({
  siteId,
  vacancyId,
  initialDocuments = [],
  onChanged,
}: {
  siteId: number;
  vacancyId: string;
  initialDocuments?: VacancyDocumentAttachmentRecord[];
  onChanged?: () => void;
}) {
  const [attachments, setAttachments] = useState<VacancyDocumentAttachmentRecord[]>(initialDocuments);
  const [availableDocs, setAvailableDocs] = useState<AvailableVacancyDocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [documentType, setDocumentType] = useState<VacancyDocumentType>("OFFICIAL_NOTICE");
  const [versionPolicy, setVersionPolicy] = useState<VacancyDocumentVersionPolicy>("PINNED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    const [attachedRes, availableRes] = await Promise.all([
      listVacancyDocuments(siteId, vacancyId),
      listAvailableVacancyDocuments(siteId),
    ]);
    if (attachedRes.ok) {
      setAttachments(attachedRes.data);
    } else {
      setError(attachedRes.error);
    }
    if (availableRes.ok) {
      setAvailableDocs(availableRes.data);
    }
  }, [siteId, vacancyId]);

  useEffect(() => {
    setAttachments(initialDocuments);
  }, [initialDocuments]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const attachedDocIds = new Set(
    attachments.map((item) => item.document_id).filter((id): id is string => Boolean(id)),
  );
  const selectableDocs = availableDocs.filter((doc) => !attachedDocIds.has(doc.id));

  async function handleAttach() {
    if (!selectedDocId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await attachVacancyDocument(siteId, vacancyId, {
      document_id: selectedDocId,
      title: customTitle.trim() || undefined,
      document_type: documentType,
      version_policy: versionPolicy,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSelectedDocId("");
    setCustomTitle("");
    setNotice(`Attached "${result.data.title}" (${result.data.version_policy}).`);
    await loadDocuments();
    onChanged?.();
  }

  async function handleMove(index: number, delta: -1 | 1) {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= attachments.length) return;
    const nextOrder = [...attachments];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await reorderVacancyDocuments(
      siteId,
      vacancyId,
      nextOrder.map((item) => item.id),
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAttachments(result.data);
    setNotice("Updated document display order.");
    onChanged?.();
  }

  async function handleSyncLatest(attachment: VacancyDocumentAttachmentRecord) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await updateVacancyDocument(siteId, vacancyId, attachment.id, {
      sync_to_latest: true,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(
      `Updated "${result.data.title}" to latest version (${result.data.effective_version || `r${result.data.effective_revision_number}`}).`,
    );
    await loadDocuments();
    onChanged?.();
  }

  async function handleToggleVersionPolicy(attachment: VacancyDocumentAttachmentRecord) {
    const nextPolicy: VacancyDocumentVersionPolicy =
      attachment.version_policy === "PINNED" ? "LATEST" : "PINNED";
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await updateVacancyDocument(siteId, vacancyId, attachment.id, {
      version_policy: nextPolicy,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`Changed version policy for "${result.data.title}" to ${nextPolicy}.`);
    await loadDocuments();
    onChanged?.();
  }

  async function handleDetach(attachment: VacancyDocumentAttachmentRecord) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await detachVacancyDocument(siteId, vacancyId, attachment.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(
      `Detached "${attachment.title}" from this vacancy. The shared Site document was not deleted.`,
    );
    await loadDocuments();
    onChanged?.();
  }

  const errorMessage = staffErrorMessage(error);

  return (
    <Paper variant="outlined" sx={{ p: 3 }} data-testid="admin-vacancy-documents-panel">
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h6" gutterBottom>
            Official Vacancy Documents
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Attach approved documents from Document Management by reference. Only published,
            publicly visible documents are shown on the public vacancy page. Unlinking never deletes
            the underlying shared document.
          </Typography>
        </Box>

        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        {notice ? <Alert severity="success">{notice}</Alert> : null}

        <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-start" }}>
          <TextField
            select
            label="Select Site document"
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            helperText={
              selectableDocs.length === 0
                ? "No additional approved Site documents available to attach."
                : "References existing Site Document Management records."
            }
            fullWidth
            disabled={busy || selectableDocs.length === 0}
          >
            {selectableDocs.map((doc) => (
              <MenuItem key={doc.id} value={doc.id}>
                {doc.title} ({doc.version || `r${doc.revision_number}`} ·{" "}
                {formatMimeShort(doc.file_type)} · {formatDocumentBytes(doc.file_size)}
                {!doc.is_publicly_eligible ? ` · ${doc.status}/${doc.visibility}` : ""})
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Document type"
            value={documentType}
            onChange={(e) => setDocumentType(e.target.value as VacancyDocumentType)}
            sx={{ minWidth: { md: 200 } }}
            disabled={busy}
          >
            {VACANCY_DOCUMENT_TYPES.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Version policy"
            value={versionPolicy}
            onChange={(e) => setVersionPolicy(e.target.value as VacancyDocumentVersionPolicy)}
            sx={{ minWidth: { md: 230 } }}
            disabled={busy}
          >
            {VACANCY_DOCUMENT_VERSION_POLICIES.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
          <TextField
            label="Optional display label override"
            placeholder="Leave blank to use document title"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            fullWidth
            size="small"
            disabled={busy}
          />
          <Button
            variant="contained"
            onClick={() => void handleAttach()}
            disabled={busy || !selectedDocId}
            sx={{ whiteSpace: "nowrap" }}
          >
            Attach document
          </Button>
        </Stack>

        <Divider />

        {attachments.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No official documents are attached to this vacancy yet.
          </Typography>
        ) : (
          <Table size="small" aria-label="Attached official vacancy documents">
            <TableHead>
              <TableRow>
                <TableCell>Order</TableCell>
                <TableCell>Document</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Version &amp; Policy</TableCell>
                <TableCell>Effective Visibility</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {attachments.map((att, index) => (
                <TableRow key={att.id}>
                  <TableCell>#{index + 1}</TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {att.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {att.original_filename ?? "Missing file"} · {formatMimeShort(att.file_type)} ·{" "}
                      {formatDocumentBytes(att.file_size)}
                    </Typography>
                    {att.unavailable_reason ? (
                      <Typography variant="caption" color="warning.main" display="block">
                        {att.unavailable_reason}
                      </Typography>
                    ) : null}
                  </TableCell>
                  <TableCell>{documentTypeLabel(att.document_type)}</TableCell>
                  <TableCell>
                    <Stack spacing={0.5} alignItems="flex-start">
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`${att.effective_version || `r${att.effective_revision_number ?? 1}`} (${att.version_policy})`}
                      />
                      {att.has_newer_version ? (
                        <Button
                          size="small"
                          onClick={() => void handleSyncLatest(att)}
                          disabled={busy}
                        >
                          Update to {att.latest_version || `r${att.latest_revision_number}`}
                        </Button>
                      ) : null}
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      color={visibilityChipColor(att.effective_visibility)}
                      label={att.effective_visibility}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end" flexWrap="wrap" useFlexGap>
                      <Button
                        size="small"
                        variant="outlined"
                        aria-label={`Move ${att.title} up`}
                        disabled={busy || index === 0}
                        onClick={() => void handleMove(index, -1)}
                      >
                        Up
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        aria-label={`Move ${att.title} down`}
                        disabled={busy || index === attachments.length - 1}
                        onClick={() => void handleMove(index, 1)}
                      >
                        Down
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy}
                        onClick={() => void handleToggleVersionPolicy(att)}
                      >
                        {att.version_policy === "PINNED" ? "Use Latest" : "Pin Version"}
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        disabled={busy}
                        onClick={() => void handleDetach(att)}
                      >
                        Detach
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Stack>
    </Paper>
  );
}
