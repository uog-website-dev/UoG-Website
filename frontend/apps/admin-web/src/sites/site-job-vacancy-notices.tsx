"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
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
import { VACANCY_NOTICE_CATEGORIES } from "@uog/types";
import type {
  AvailableVacancyDocumentRecord,
  VacancyNoticeCategory,
  VacancyNoticeRecord,
  VacancyNoticeRevisionRecord,
  VacancyNoticeStatus,
} from "@uog/types";
import { useCallback, useEffect, useState } from "react";

import {
  attachVacancyNoticeDocument,
  createVacancyNotice,
  detachVacancyNoticeDocument,
  getVacancyNoticeHistory,
  listAvailableVacancyDocuments,
  listVacancyNotices,
  publishVacancyNotice,
  reorderVacancyNotices,
  updateVacancyNotice,
  withdrawVacancyNotice,
} from "@/app/sites/job-vacancy-actions";
import {
  formatDocumentBytes,
  formatMimeShort,
} from "@/sites/site-job-vacancy-documents";
import { staffErrorMessage } from "@/sites/staff-error";

export function noticeCategoryLabel(category: VacancyNoticeCategory): string {
  return VACANCY_NOTICE_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

function noticeStatusColor(status: VacancyNoticeStatus): "success" | "warning" | "default" {
  if (status === "PUBLISHED") return "success";
  if (status === "WITHDRAWN") return "warning";
  return "default";
}

export function SiteJobVacancyNoticesPanel({
  siteId,
  vacancyId,
  initialNotices = [],
}: {
  siteId: number;
  vacancyId: string;
  initialNotices?: VacancyNoticeRecord[];
}) {
  const [notices, setNotices] = useState<VacancyNoticeRecord[]>(initialNotices);
  const [availableDocs, setAvailableDocs] = useState<AvailableVacancyDocumentRecord[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<VacancyNoticeCategory>("SHORTLIST");
  const [body, setBody] = useState("");
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [publishConfirmId, setPublishConfirmId] = useState<string | null>(null);
  const [publishConfirmed, setPublishConfirmed] = useState(false);
  const [withdrawTargetId, setWithdrawTargetId] = useState<string | null>(null);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [attachDocByNotice, setAttachDocByNotice] = useState<Record<string, string>>({});
  const [historyByNotice, setHistoryByNotice] = useState<
    Record<string, VacancyNoticeRevisionRecord[]>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadNotices = useCallback(async () => {
    const [noticesRes, docsRes] = await Promise.all([
      listVacancyNotices(siteId, vacancyId),
      listAvailableVacancyDocuments(siteId),
    ]);
    if (noticesRes.ok) {
      setNotices(noticesRes.data);
    } else {
      setError(noticesRes.error);
    }
    if (docsRes.ok) {
      setAvailableDocs(docsRes.data);
    }
  }, [siteId, vacancyId]);

  useEffect(() => {
    setNotices(initialNotices);
  }, [initialNotices]);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  function startEdit(item: VacancyNoticeRecord) {
    setEditingNoticeId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setBody(item.body);
    setError(null);
    setBanner(null);
  }

  function resetForm() {
    setEditingNoticeId(null);
    setTitle("");
    setCategory("SHORTLIST");
    setBody("");
  }

  async function handleSaveForm() {
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    setBanner(null);
    const result = editingNoticeId
      ? await updateVacancyNotice(siteId, vacancyId, editingNoticeId, {
          title: title.trim(),
          category,
          body,
        })
      : await createVacancyNotice(siteId, vacancyId, {
          title: title.trim(),
          category,
          body,
        });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBanner(
      editingNoticeId
        ? `Updated follow-up notice "${result.data.title}". Parent vacancy record was not altered.`
        : `Created draft follow-up notice "${result.data.title}". Confirm HR approval to publish.`,
    );
    resetForm();
    await loadNotices();
  }

  async function handleConfirmPublish(noticeId: string) {
    if (!publishConfirmed) return;
    setBusy(true);
    setError(null);
    setBanner(null);
    const result = await publishVacancyNotice(siteId, vacancyId, noticeId, true);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPublishConfirmId(null);
    setPublishConfirmed(false);
    setBanner(
      `Published follow-up notice "${result.data.title}" independently without altering the parent vacancy.`,
    );
    await loadNotices();
  }

  async function handleConfirmWithdraw(noticeId: string) {
    setBusy(true);
    setError(null);
    setBanner(null);
    const result = await withdrawVacancyNotice(siteId, vacancyId, noticeId, withdrawReason);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setWithdrawTargetId(null);
    setWithdrawReason("");
    setBanner(`Withdrew follow-up notice "${result.data.title}" from public view.`);
    await loadNotices();
  }

  async function handleMove(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= notices.length) return;
    const next = [...notices];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setBusy(true);
    setError(null);
    const result = await reorderVacancyNotices(
      siteId,
      vacancyId,
      next.map((item) => item.id),
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotices(result.data);
    setBanner("Updated follow-up notice display order.");
  }

  async function handleAttachDoc(noticeId: string) {
    const docId = attachDocByNotice[noticeId];
    if (!docId) return;
    setBusy(true);
    setError(null);
    const result = await attachVacancyNoticeDocument(siteId, vacancyId, noticeId, {
      document_id: docId,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAttachDocByNotice((prev) => ({ ...prev, [noticeId]: "" }));
    setBanner(`Attached "${result.data.title}" to follow-up notice.`);
    await loadNotices();
  }

  async function handleDetachDoc(noticeId: string, attachmentId: string) {
    setBusy(true);
    setError(null);
    const result = await detachVacancyNoticeDocument(siteId, vacancyId, noticeId, attachmentId);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBanner("Detached document from follow-up notice. Shared Document Library asset was kept.");
    await loadNotices();
  }

  async function handleToggleHistory(noticeId: string) {
    if (historyByNotice[noticeId]) {
      setHistoryByNotice((prev) => {
        const copy = { ...prev };
        delete copy[noticeId];
        return copy;
      });
      return;
    }
    const res = await getVacancyNoticeHistory(siteId, vacancyId, noticeId);
    if (res.ok) {
      setHistoryByNotice((prev) => ({ ...prev, [noticeId]: res.data }));
    } else {
      setError(res.error);
    }
  }

  const errorMessage = staffErrorMessage(error);

  return (
    <Paper variant="outlined" sx={{ p: 3 }} data-testid="admin-vacancy-notices-panel">
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h6" gutterBottom>
            Follow-up Notices &amp; Official Results
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Publish HR-approved shortlist, exam, interview, or final result notices independently of
            the parent vacancy — including after the application deadline. No candidate scoring or HR
            evaluation is performed in the CMS.
          </Typography>
        </Box>

        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        {banner ? <Alert severity="success">{banner}</Alert> : null}

        <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
          <Stack spacing={2}>
            <Typography variant="subtitle2" fontWeight={700}>
              {editingNoticeId ? "Edit Follow-up Notice" : "Add Draft Follow-up Notice"}
            </Typography>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="Notice title"
                placeholder="e.g. Shortlisted Candidates for Written Exam"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                fullWidth
                size="small"
                disabled={busy}
              />
              <TextField
                select
                label="Notice category"
                value={category}
                onChange={(e) => setCategory(e.target.value as VacancyNoticeCategory)}
                sx={{ minWidth: { md: 200 } }}
                size="small"
                disabled={busy}
              >
                {VACANCY_NOTICE_CATEGORIES.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            <TextField
              label="Notice body (sanitized HTML)"
              multiline
              minRows={3}
              placeholder="Enter official HR-approved exam date, room, or announcement text."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              fullWidth
              size="small"
              disabled={busy}
            />
            <Stack direction="row" spacing={1.5}>
              <Button
                variant="contained"
                size="small"
                disabled={busy || !title.trim()}
                onClick={() => void handleSaveForm()}
              >
                {editingNoticeId ? "Save notice changes" : "Create draft notice"}
              </Button>
              {editingNoticeId ? (
                <Button variant="outlined" size="small" disabled={busy} onClick={resetForm}>
                  Cancel edit
                </Button>
              ) : null}
            </Stack>
          </Stack>
        </Paper>

        <Divider />

        {notices.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No follow-up notices have been created for this vacancy yet.
          </Typography>
        ) : (
          <Stack spacing={2}>
            {notices.map((item, index) => {
              const attachedDocIds = new Set(
                item.documents
                  .map((d) => d.document_id)
                  .filter((id): id is string => Boolean(id)),
              );
              const attachableDocs = availableDocs.filter((d) => !attachedDocIds.has(d.id));
              return (
                <Paper
                  key={item.id}
                  variant="outlined"
                  sx={{ p: 2 }}
                  data-testid={`admin-vacancy-notice-${item.id}`}
                >
                  <Stack spacing={1.5}>
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1}
                      justifyContent="space-between"
                      alignItems={{ sm: "center" }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip size="small" label={`#${index + 1}`} variant="outlined" />
                        <Chip
                          size="small"
                          label={noticeCategoryLabel(item.category)}
                          color="primary"
                          variant="outlined"
                        />
                        <Chip
                          size="small"
                          label={item.status}
                          color={noticeStatusColor(item.status)}
                        />
                        <Typography variant="subtitle1" fontWeight={700}>
                          {item.title}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <Button
                          size="small"
                          variant="outlined"
                          aria-label={`Move notice ${item.title} up`}
                          disabled={busy || index === 0}
                          onClick={() => void handleMove(index, -1)}
                        >
                          Up
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          aria-label={`Move notice ${item.title} down`}
                          disabled={busy || index === notices.length - 1}
                          onClick={() => void handleMove(index, 1)}
                        >
                          Down
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={busy}
                          onClick={() => startEdit(item)}
                        >
                          Edit
                        </Button>
                        {item.status !== "PUBLISHED" ? (
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            disabled={busy}
                            onClick={() => {
                              setPublishConfirmId(item.id);
                              setPublishConfirmed(false);
                              setWithdrawTargetId(null);
                            }}
                          >
                            Publish notice
                          </Button>
                        ) : (
                          <Button
                            size="small"
                            variant="outlined"
                            color="warning"
                            disabled={busy}
                            onClick={() => {
                              setWithdrawTargetId(item.id);
                              setWithdrawReason("");
                              setPublishConfirmId(null);
                            }}
                          >
                            Withdraw
                          </Button>
                        )}
                        <Button
                          size="small"
                          variant="text"
                          disabled={busy}
                          onClick={() => void handleToggleHistory(item.id)}
                        >
                          {historyByNotice[item.id] ? "Hide audit" : "Audit log"}
                        </Button>
                      </Stack>
                    </Stack>

                    {item.published_at_display ? (
                      <Typography variant="caption" color="text.secondary">
                        Published: {item.published_at_display}
                        {item.hr_approval_confirmed ? " · HR approval confirmed" : ""}
                      </Typography>
                    ) : null}
                    {item.status === "WITHDRAWN" && item.withdrawal_reason ? (
                      <Typography variant="caption" color="warning.main">
                        Withdrawn reason: {item.withdrawal_reason}
                      </Typography>
                    ) : null}

                    {publishConfirmId === item.id ? (
                      <Paper
                        variant="outlined"
                        sx={{ p: 2, bgcolor: "background.default" }}
                        data-testid="notice-hr-publish-confirmation"
                      >
                        <Stack spacing={1.5}>
                          <Typography variant="subtitle2" fontWeight={700}>
                            Confirm HR-Approved Publication
                          </Typography>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={publishConfirmed}
                                onChange={(e) => setPublishConfirmed(e.target.checked)}
                              />
                            }
                            label="I confirm this HR-approved follow-up notice and its attachments are suitable for public publication."
                          />
                          <Stack direction="row" spacing={1}>
                            <Button
                              size="small"
                              variant="contained"
                              color="success"
                              disabled={busy || !publishConfirmed}
                              onClick={() => void handleConfirmPublish(item.id)}
                            >
                              Confirm publish
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => {
                                setPublishConfirmId(null);
                                setPublishConfirmed(false);
                              }}
                            >
                              Cancel
                            </Button>
                          </Stack>
                        </Stack>
                      </Paper>
                    ) : null}

                    {withdrawTargetId === item.id ? (
                      <Paper
                        variant="outlined"
                        sx={{ p: 2, bgcolor: "background.default" }}
                        data-testid="notice-withdraw-panel"
                      >
                        <Stack spacing={1.5}>
                          <TextField
                            label="Withdrawal reason (optional)"
                            size="small"
                            value={withdrawReason}
                            onChange={(e) => setWithdrawReason(e.target.value)}
                            fullWidth
                          />
                          <Stack direction="row" spacing={1}>
                            <Button
                              size="small"
                              variant="contained"
                              color="warning"
                              disabled={busy}
                              onClick={() => void handleConfirmWithdraw(item.id)}
                            >
                              Confirm withdraw
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => setWithdrawTargetId(null)}
                            >
                              Cancel
                            </Button>
                          </Stack>
                        </Stack>
                      </Paper>
                    ) : null}

                    <Box>
                      <Typography variant="caption" fontWeight={700} color="text.secondary">
                        Notice Document Attachments ({item.documents.length})
                      </Typography>
                      {item.documents.length > 0 ? (
                        <Stack spacing={0.75} sx={{ mt: 0.75 }}>
                          {item.documents.map((doc) => (
                            <Stack
                              key={doc.id}
                              direction="row"
                              spacing={1}
                              alignItems="center"
                              justifyContent="space-between"
                            >
                              <Typography variant="body2">
                                {doc.title} ({formatMimeShort(doc.file_type)} ·{" "}
                                {formatDocumentBytes(doc.file_size)} · {doc.effective_visibility})
                              </Typography>
                              <Button
                                size="small"
                                color="error"
                                variant="text"
                                disabled={busy}
                                onClick={() => void handleDetachDoc(item.id, doc.id)}
                              >
                                Detach
                              </Button>
                            </Stack>
                          ))}
                        </Stack>
                      ) : null}
                      {attachableDocs.length > 0 ? (
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1 }}>
                          <TextField
                            select
                            size="small"
                            label="Attach Site document to notice"
                            value={attachDocByNotice[item.id] ?? ""}
                            onChange={(e) =>
                              setAttachDocByNotice((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            fullWidth
                            disabled={busy}
                          >
                            {attachableDocs.map((doc) => (
                              <MenuItem key={doc.id} value={doc.id}>
                                {doc.title} ({formatMimeShort(doc.file_type)} ·{" "}
                                {formatDocumentBytes(doc.file_size)})
                              </MenuItem>
                            ))}
                          </TextField>
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={busy || !attachDocByNotice[item.id]}
                            onClick={() => void handleAttachDoc(item.id)}
                            sx={{ whiteSpace: "nowrap" }}
                          >
                            Attach file
                          </Button>
                        </Stack>
                      ) : null}
                    </Box>

                    {historyByNotice[item.id] ? (
                      <Table size="small" aria-label={`Audit history for ${item.title}`}>
                        <TableHead>
                          <TableRow>
                            <TableCell>Version</TableCell>
                            <TableCell>Event</TableCell>
                            <TableCell>Status</TableCell>
                            <TableCell>Reason</TableCell>
                            <TableCell>Recorded at</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {historyByNotice[item.id].map((rev) => (
                            <TableRow key={rev.id}>
                              <TableCell>v{rev.version}</TableCell>
                              <TableCell>{rev.event_type}</TableCell>
                              <TableCell>{rev.status}</TableCell>
                              <TableCell>{rev.reason || "—"}</TableCell>
                              <TableCell>{rev.created_at ?? "—"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : null}
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
