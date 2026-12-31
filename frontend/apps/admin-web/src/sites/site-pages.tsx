"use client";
import {loadSitePages, loadSitePageAuthors, loadSitePageStatusCounts} from "@/data/read-client";
import {usePageBoundary} from "@/data/page-boundary";
import {useSectionState} from "@/data/section-state";
import {useSiteQuery} from "@/data/query-cache";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AddIcon from "@mui/icons-material/Add";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import ButtonBase from "@mui/material/ButtonBase";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import HistoryIcon from "@mui/icons-material/History";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import RestoreIcon from "@mui/icons-material/Restore";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Typography from "@mui/material/Typography";
import { ApiError } from "@uog/api-client";
import {
  ConfirmDialog,
  DataTable,
  FilterBar,
  Pagination,
  PublicPageView,
  pageFromResponse,
  SelectFilter,
  TextFilter,
  useToast,
} from "@uog/ui";
import type {
  SortState,
  TableColumn,
} from "@uog/ui";
import { runBulkLifecycle, summarizeBulkLifecycle } from "@/admin/bulk-lifecycle";

import {
  deleteSitePage,
  duplicateSitePage,
  getSitePage,
  getSitePagePreview,
  loadSitePageRevisions,
  loadSitePageWorkflowHistory,
  restoreSitePageRevision,
  setSiteHomepage,
  transitionSitePage,
} from "@/app/sites/page-actions";
import type {
  SitePageListQuery,
  SitePageListResponse,
  SitePageRecord,
  SitePageStatus,
  SitePageWorkflowAction,
  SitePageWorkflowTransition,
  SitePagePreview,
  SitePageRevision,
} from "@/app/sites/page-actions";
import { unwrap } from "@/organizations/contract";
import { APP_BASE_PATH } from "@/base-path";
import { ContentWorkflowButtons, ContentWorkflowDialog } from "@/sites/content-workflow";
import { PanelFrame } from "@/page-header";
import { useOptionalSiteAdmin } from "@/sites/site-admin-frame";
import { sitePublicContentUrl } from "@/sites/site-public-content-url";
import type { WorkflowAction } from "@/sites/content-workflow";
import type { PageLanguages } from "@/sites/site-page-editor";
import {
  CONTENT_STATUSES, CONTENT_STATUS_LABELS, ContentDate, ContentRowActions, ContentStatusChip, ContentTitleCell, RowIconAction, RowMoreMenu,
} from "@/sites/content-list";

export type { PageLanguages };

const PAGE_SIZE = 20;
const STATUSES: readonly SitePageStatus[] = CONTENT_STATUSES;
const STATUS_LABELS: Record<SitePageStatus, string> = CONTENT_STATUS_LABELS;
const PERMISSIONS = {
  view: "content.pages.view",
  create: "content.pages.create",
  update: "content.pages.update",
} as const;
const EMPTY_PAGE_LIST = {
  count: 0,
  next: null,
  previous: null,
  results: [] as SitePageRecord[],
};
const EMPTY_STATUS_COUNTS: Record<SitePageStatus, number> = {
  DRAFT: 0,
  IN_REVIEW: 0,
  APPROVED: 0,
  PUBLISHED: 0,
  UNPUBLISHED: 0,
  ARCHIVED: 0,
};

interface PageFilters {
  search: string;
  status: SitePageStatus | "";
  author: string;
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

/** Status total that doubles as a one-click status filter. */
function StatusCard({ label, count, active, onClick, actionLabel }: {
  label: string; count: number; active: boolean; onClick: () => void; actionLabel: string;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-pressed={active}
      aria-label={`${actionLabel} (${count})`}
      sx={{
        display: "block", textAlign: "left", p: 1.5, borderRadius: 2, border: 1,
        borderColor: active ? "primary.main" : "divider",
        bgcolor: active ? "rgba(23, 59, 27, 0.06)" : "background.paper",
        transition: "border-color 120ms ease, background-color 120ms ease",
        "&:hover": { borderColor: "primary.main" },
        "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 },
      }}
    >
      <Typography variant="caption" color="text.secondary" component="span" sx={{ display: "block" }}>{label}</Typography>
      <Typography variant="h6" component="span" sx={{ display: "block" }}>{count}</Typography>
    </ButtonBase>
  );
}

function orderingForSort(sort: SortState): SitePageListQuery["ordering"] {
  if (sort.field === "title") return sort.direction === "desc" ? "-title" : "title";
  return sort.direction === "desc" ? "-updated_at" : "updated_at";
}

export function SitePagesPanel({
  siteId,
  pagesEnabled,
  builderEnabled = null,
  permissions = [],
  languages,
  visualBuilderMode = false,
  asPage = false,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
  /** VISUAL_BUILDER Site module. Builder actions stay hidden when false. */
  builderEnabled?: boolean | null;
  permissions?: readonly string[];
  languages?: PageLanguages;
  visualBuilderMode?: boolean;
  /** Render as the whole Site section, with the page title above the card. */
  asPage?: boolean;
}) {
  return (
    <SitePagesPanelContent
      asPage={asPage}
      key={siteId}
      siteId={siteId}
      pagesEnabled={pagesEnabled}
      builderEnabled={builderEnabled}
      permissions={permissions}
      languages={languages}
      visualBuilderMode={visualBuilderMode}
    />
  );
}

function SitePagesPanelContent({
  siteId,
  pagesEnabled,
  builderEnabled,
  permissions,
  visualBuilderMode,
  asPage,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
  builderEnabled: boolean | null;
  permissions: readonly string[];
  languages?: PageLanguages;
  visualBuilderMode: boolean;
  asPage: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const canView = permissions.includes(PERMISSIONS.view);
  const siteAdmin = useOptionalSiteAdmin();
  const canCreate = permissions.includes(PERMISSIONS.create);
  const canEdit = permissions.includes(PERMISSIONS.update);
  const [draftFilters, setDraftFilters] = useSectionState<PageFilters>(siteId, visualBuilderMode ? "builder" : "pages", "draftFilters", { search: "", status: "", author: "" });
  const [appliedFilters, setAppliedFilters] = useSectionState<PageFilters>(siteId, visualBuilderMode ? "builder" : "pages", "appliedFilters", { search: "", status: "", author: "" });
  const [page, setPage] = useSectionState(siteId, visualBuilderMode ? "builder" : "pages", "page", 1);
  const [sort, setSort] = useSectionState<SortState>(siteId, visualBuilderMode ? "builder" : "pages", "sort", { field: "updated_at", direction: "desc" });
  const [reviewQueue, setReviewQueue] = useSectionState(siteId, visualBuilderMode ? "builder" : "pages", "reviewQueue", false);
  const [pendingWorkflow, setPendingWorkflow] = useState<{ page: SitePageRecord; action: SitePageWorkflowAction } | null>(null);
  const [workflowComment, setWorkflowComment] = useState("");
  const [workflowError, setWorkflowError] = useState("");
  const [historyPage, setHistoryPage] = useState<SitePageRecord | null>(null);
  const [workflowHistory, setWorkflowHistory] = useState<SitePageWorkflowTransition[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [revisionPage, setRevisionPage] = useState<SitePageRecord | null>(null);
  const [revisions, setRevisions] = useState<SitePageRevision[]>([]);
  const [revisionEtag, setRevisionEtag] = useState("");
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionError, setRevisionError] = useState("");
  const [restoreTarget, setRestoreTarget] = useState<SitePageRevision | null>(null);
  const [restoreError, setRestoreError] = useState("");
  const [saving, setSaving] = useState(false);
  const [workflowPreview, setWorkflowPreview] = useState<SitePagePreview | null>(null);
  const workflowSequence = useRef(0);
  const [busyPageId, setBusyPageId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SitePageRecord | null>(null);

  const ordering = orderingForSort(sort);
  const pages = useSiteQuery<SitePageListResponse>(siteId, "pages", {search: appliedFilters.search, status: appliedFilters.status, author: appliedFilters.author, page, page_size: PAGE_SIZE, ordering},
    async (signal) => canView
      ? unwrap(await loadSitePages(siteId, {
          search: appliedFilters.search || undefined,
          status: appliedFilters.status || undefined,
          author: appliedFilters.author ? Number(appliedFilters.author) : undefined,
          page,
          page_size: PAGE_SIZE,
          ordering,
        }, signal))
      : EMPTY_PAGE_LIST,
    {enabled: canView && pagesEnabled === true, isEmpty: (data) => data.count === 0},
  );
  const authors = useSiteQuery<{count:number;next:null;previous:null;results:{id:number;name:string;site:number}[]}>(siteId,"page-authors",{},async signal=>canView?unwrap(await loadSitePageAuthors(siteId,signal)):({count:0,next:null,previous:null,results:[]}),{enabled:canView&&pagesEnabled===true});
  usePageBoundary(page, setPage, pages.data, pages.error);
  const statusCounts = useSiteQuery<Record<SitePageStatus, number>>(siteId, "page-counts", {},
    async (signal) => canView
      ? unwrap(await loadSitePageStatusCounts(siteId, signal))
      : EMPTY_STATUS_COUNTS,
    {enabled: canView && pagesEnabled === true, scopeProtected: true},
  );

  const rows = (pages.data?.results ?? []).filter((row) => row.site === siteId);
  const enabled = pagesEnabled === true && !saving && busyPageId === null && !bulkBusy;
  const selectedPages = rows.filter((row) => selectedIds.has(row.id) && canDeletePage(row));
  const canBulkDelete = selectedPages.length > 0 && canEdit;

  function canDeletePage(row: SitePageRecord) {
    if (!canEdit) return false;
    if ((row.available_actions ?? []).includes("archive")) return true;
    return ["DRAFT", "IN_REVIEW", "UNPUBLISHED", "ARCHIVED"].includes(row.status);
  }

  async function deletePage(row: SitePageRecord) {
    const current = unwrap(await getSitePage(siteId, row.id));
    if ((current.available_actions ?? []).includes("archive")) {
      unwrap(await transitionSitePage(siteId, current.id, "archive", "", current.etag ?? ""));
      return;
    }
    if (!["DRAFT", "IN_REVIEW", "UNPUBLISHED", "ARCHIVED"].includes(current.status)) {
      throw new Error("This Page cannot be deleted from its current status.");
    }
    unwrap(await deleteSitePage(siteId, current.id));
  }

  async function confirmSingleDelete() {
    if (!deleteTarget) return;
    setBulkBusy(true);
    try {
      await deletePage(deleteTarget);
      toast.success(`Deleted ${deleteTarget.title}.`);
      setDeleteTarget(null);
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(deleteTarget.id);
        return next;
      });
      pages.reload();
      statusCounts.reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "The Page could not be deleted.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmBulkDelete() {
    if (!canBulkDelete) return;
    setBulkBusy(true);
    try {
      const summary = await runBulkLifecycle(selectedPages, {
        labelOf: (row) => row.title,
        apply: async (row) => {
          try {
            await deletePage(row);
            return { ok: true, data: null };
          } catch (cause) {
            return {
              ok: false,
              error: {
                status: cause instanceof ApiError ? cause.status : 500,
                code: "delete_failed",
                message: cause instanceof Error ? cause.message : "Delete failed.",
                details: null,
                requestId: null,
              },
            };
          }
        },
      });
      toast.success(summarizeBulkLifecycle(summary, "page"));
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      pages.reload();
      statusCounts.reload();
    } finally {
      setBulkBusy(false);
    }
  }
  const activeFilterCount = Number(Boolean(appliedFilters.search)) + Number(Boolean(appliedFilters.status)) + Number(Boolean(appliedFilters.author));

  function applyFilters() {
    setAppliedFilters({
      search: draftFilters.search.trim(),
      status: draftFilters.status,
      author: draftFilters.author,
    });
    setPage(1);
  }

  function resetFilters() {
    setReviewQueue(false);
    setDraftFilters({ search: "", status: "", author: "" });
    setAppliedFilters({ search: "", status: "", author: "" });
    setPage(1);
  }

  async function runPageAction(row: SitePageRecord, action: () => Promise<unknown>): Promise<boolean> {
    setBusyPageId(row.id);
    try {
      await action();
      pages.reload();
      statusCounts.reload();
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        toast.error("Someone changed this page's status first. Showing the latest status.");
        pages.reload();
        statusCounts.reload();
      } else {
        const details = cause instanceof ApiError && cause.fieldErrors ? [...new Set(Object.values(cause.fieldErrors).flat())].join(" ") : "";
        const message = details || (cause instanceof Error ? cause.message : "The Page could not be updated.");
        if (pendingWorkflow) setWorkflowError(message);
        toast.error(message);
      }
      return false;
    } finally {
      setBusyPageId(null);
    }
  }

  async function openWorkflowHistory(row: SitePageRecord) {
    setHistoryPage(row);
    setWorkflowHistory([]);
    setHistoryError("");
    setHistoryLoading(true);
    try {
      const result = unwrap(await loadSitePageWorkflowHistory(siteId, row.id));
      setWorkflowHistory(result);
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "History could not be loaded.");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openRevisionHistory(row: SitePageRecord) {
    setRevisionPage(row);
    setRevisions([]);
    setRevisionEtag("");
    setRevisionError("");
    setRevisionLoading(true);
    try {
      const result = unwrap(await loadSitePageRevisions(siteId, row.id));
      setRevisions(result.results);
      setRevisionEtag(result.etag);
    } catch (cause) {
      setRevisionError(cause instanceof Error ? cause.message : "Page revisions could not be loaded.");
    } finally {
      setRevisionLoading(false);
    }
  }

  async function confirmRevisionRestore() {
    if (!revisionPage || !restoreTarget || !revisionEtag || saving) return;
    setSaving(true);
    setRestoreError("");
    try {
      unwrap(await restoreSitePageRevision(siteId, revisionPage.id, restoreTarget.revision_number, revisionEtag));
      toast.success(`Revision ${restoreTarget.revision_number} restored as a new draft.`);
      setRestoreTarget(null);
      setRevisionPage(null);
      pages.reload();
      statusCounts.reload();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The Page revision could not be restored.";
      setRestoreError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function queueWorkflowAction(row: SitePageRecord, action: WorkflowAction) {
    const sequence = ++workflowSequence.current;
    setWorkflowComment("");
    setWorkflowError("");
    setWorkflowPreview(null);
    setPendingWorkflow({ page: row, action });
    if (row.metadata?.visual_layout && (action === "approve" || action === "publish" || action === "revise")) {
      setBusyPageId(row.id);
      try {
        const preview = unwrap(await getSitePagePreview(siteId, row.id, row.revision_number));
        if (sequence !== workflowSequence.current) return;
        setWorkflowPreview(preview);
        setPendingWorkflow({ page: { ...row, etag: preview.etag }, action });
      } catch (cause) {
        if (sequence === workflowSequence.current) {
          toast.error(cause instanceof Error ? cause.message : "Revision preview could not be loaded.");
          setPendingWorkflow(null);
        }
      } finally {
        if (sequence === workflowSequence.current) setBusyPageId(null);
      }
    }
  }

  async function confirmWorkflowAction() {
    if (!pendingWorkflow) return;
    const { page: row, action } = pendingWorkflow;
    const succeeded = await runPageAction(row, async () => unwrap(await (row.metadata?.visual_layout
      ? transitionSitePage(siteId, row.id, action, workflowComment.trim(), row.etag)
      : transitionSitePage(siteId, row.id, action, workflowComment.trim()))));
    if (succeeded) setPendingWorkflow(null);
  }

  const authorNames = new Map((authors.data?.results ?? []).filter((row) => row.site === siteId).map((row) => [row.id, row.name]));

  function canEditPage(row: SitePageRecord) {
    return canEdit && ["DRAFT", "UNPUBLISHED", "PUBLISHED"].includes(row.status) && !row.draft_of;
  }

  const columns: TableColumn<SitePageRecord>[] = [
    {
      field: "title",
      header: "Title",
      sortable: true,
      wrap: true,
      minWidth: 240,
      render: (row) => (
        <ContentTitleCell
          title={row.title}
          href={canEditPage(row) ? (visualBuilderMode && builderEnabled === true ? `/sites/${siteId}/admin/pages/${row.id}/builder` : `/sites/${siteId}/admin/pages/${row.id}/edit`) : null}
          badges={<>
            {row.is_homepage ? <Chip size="small" label="Homepage" color="primary" variant="outlined" /> : null}
            {row.draft_of ? <Chip size="small" label="Working draft" variant="outlined" /> : null}
          </>}
          secondary={<>
            <span>{row.path}</span>
            {row.locale ? <span aria-label={`Language ${row.locale}`}>· {row.locale}</span> : null}
          </>}
        />
      ),
    },
    { field: "status", header: "Status", render: (row) => <ContentStatusChip status={row.status} /> },
    {
      field: "created_by",
      header: "Author",
      render: (row) => row.created_by == null ? "—" : row.created_by_name || authorNames.get(Number(row.created_by)) || `User ${row.created_by}`,
    },
    {
      field: "updated_at",
      header: "Updated",
      sortable: true,
      render: (row) => <ContentDate value={row.updated_at} />,
    },
  ];

  function renderActions(row: SitePageRecord) {
    if (!canView || pagesEnabled !== true) return null;
    const editable = canEditPage(row);
    const publicUrl = row.status === "PUBLISHED" && siteAdmin?.site.id === siteId ? sitePublicContentUrl(siteAdmin.site, row.path) : null;
    const builder = editable && builderEnabled === true ? (
      <Button key="builder" component={Link} href={`/sites/${siteId}/admin/pages/${row.id}/builder`} size="small" variant={visualBuilderMode ? "contained" : "outlined"} disabled={!enabled} aria-label={`Open Visual Builder for ${row.title}`}>
        Visual Builder
      </Button>
    ) : null;
    const edit = editable ? (
      <Button key="edit" component={Link} href={`/sites/${siteId}/admin/pages/${row.id}/edit`} size="small" variant="outlined" aria-label={`Edit ${row.title}`} disabled={!enabled}>
        Edit
      </Button>
    ) : null;
    return (
      <ContentRowActions
        title={row.title}
        primary={<>
          {visualBuilderMode ? <>{builder}{edit}</> : <>{edit}{builder}</>}
          <ContentWorkflowButtons
            title={row.title}
            available={(row.available_actions ?? []).filter((action) => action !== "archive")}
            disabled={!enabled}
            onAction={(action) => queueWorkflowAction(row, action)}
          />
        </>}
        secondary={<>
          <RowIconAction
            label={`Preview ${row.title}`}
            tooltip="Preview"
            icon={<VisibilityOutlinedIcon fontSize="small" />}
            href={`/sites/${siteId}/admin/pages/${row.id}/preview${row.revision_number ? `?revision=${row.revision_number}` : ""}`}
          />
          {publicUrl ? <RowIconAction label={`View public ${row.title}`} tooltip="View on the public website" icon={<OpenInNewIcon fontSize="small" />} href={publicUrl} external /> : null}
          <RowMoreMenu
            title={row.title}
            actions={[
              ...(row.can_set_homepage && row.status === "PUBLISHED" && !row.is_homepage ? [{
                key: "homepage", label: "Set as homepage", icon: <HomeOutlinedIcon fontSize="small" />, disabled: !enabled,
                onClick: () => void runPageAction(row, async () => {
                  unwrap(await setSiteHomepage(siteId, row.id));
                  toast.success(`Homepage assigned: ${row.title}`);
                }),
              }] : []),
              { key: "history", label: "Workflow history", icon: <HistoryIcon fontSize="small" />, onClick: () => void openWorkflowHistory(row) },
              ...(canCreate ? [{
                key: "duplicate", label: "Duplicate", icon: <ContentCopyIcon fontSize="small" />, disabled: !enabled || busyPageId === row.id,
                onClick: () => void runPageAction(row, async () => {
                  const copy = unwrap(await duplicateSitePage(siteId, row.id));
                  toast.success(`Duplicated ${row.title} as a draft.`);
                  router.push(`/sites/${siteId}/admin/pages/${copy.id}/edit`);
                }),
              }] : []),
              ...(canEdit ? [{ key: "revisions", label: "Revisions", icon: <RestoreIcon fontSize="small" />, onClick: () => void openRevisionHistory(row) }] : []),
              ...(canDeletePage(row) ? [{ key: "delete", label: "Delete", icon: <DeleteOutlineIcon fontSize="small" />, color: "error" as const, disabled: !enabled, onClick: () => setDeleteTarget(row) }] : []),
            ]}
          />
        </>}
      />
    );
  }

  function showStatus(status: SitePageStatus | "") {
    setReviewQueue(status === "IN_REVIEW");
    setDraftFilters((current) => ({ ...current, status }));
    setAppliedFilters((current) => ({ ...current, status }));
    setPage(1);
  }

  return (
    <PanelFrame
      asPage={asPage}
      dataAttributes={{ "data-perf-section": "pages", "data-perf-pending": pages.loading || statusCounts.loading || !pages.data || !statusCounts.data ? "true" : "false" }}
      title={visualBuilderMode ? "Visual Builder" : "Pages"}
      description={visualBuilderMode ? "Choose a Page and open it in Visual Builder. Published Pages open as a private working draft; Pages in review stay locked." : "Create and manage the Pages of this Site."}
      actions={<>
          {permissions.includes("sites.update") && !visualBuilderMode ? (
            <Button component={Link} href={`/sites/${siteId}/admin/homepage`} variant="outlined" disabled={!enabled}>
              Homepage Settings
            </Button>
          ) : null}
          {canCreate ? (
            <Button
              component={Link}
              href={`/sites/${siteId}/admin/pages/new${visualBuilderMode ? "?editor=builder" : ""}`}
              variant="contained"
              startIcon={<AddIcon />}
              disabled={!enabled}
            >
              Create page
            </Button>
          ) : null}
      </>}
    >
      {pages.error && pages.data ? <Alert severity="warning" action={<Button onClick={pages.reload}>Retry refresh</Button>}>Refresh failed. Showing previously loaded pages.</Alert> : null}
      {pages.refreshing || statusCounts.refreshing ? <Typography role="status" variant="caption">Refreshing Pages…</Typography> : null}
      {pagesEnabled === null ? (
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          Checking whether Pages is enabled…
        </Typography>
      ) : null}
      {pagesEnabled === false ? (
        <Alert severity="warning">
          Pages are off for this Site. Create, edit and workflow changes are blocked. Existing Pages are preserved.
        </Alert>
      ) : null}
      {visualBuilderMode && builderEnabled === false ? (
        <Alert severity="warning">
          Visual Builder is turned off for this Site. Ask a platform administrator to turn it on. Existing layouts are kept.
        </Alert>
      ) : null}
      {!canView ? (
        <Alert severity="warning">You do not have permission to view Pages for this Site.</Alert>
      ) : (
        <>
          <Box component="section" aria-label="Page status dashboard">
            <Typography id="page-status-heading" component="h3" variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>
              Status overview
            </Typography>
            {statusCounts.error ? (
              <Alert severity="error">
                Status totals could not be loaded: {statusCounts.error.message}
              </Alert>
            ) : statusCounts.loading ? (
              <Typography variant="body2" color="text.secondary" aria-live="polite">
                Loading page status totals…
              </Typography>
            ) : statusCounts.data ? (
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 1 }}>
                <StatusCard
                  label="Total"
                  count={Object.values(statusCounts.data).reduce((total, count) => total + count, 0)}
                  active={!appliedFilters.status}
                  onClick={() => showStatus("")}
                  actionLabel="Show all Pages"
                />
                {STATUSES.map((status) => (
                  <StatusCard
                    key={status}
                    label={STATUS_LABELS[status]}
                    count={statusCounts.data?.[status] ?? 0}
                    active={appliedFilters.status === status}
                    onClick={() => showStatus(appliedFilters.status === status ? "" : status)}
                    actionLabel={`Show ${STATUS_LABELS[status].toLowerCase()} Pages`}
                  />
                ))}
              </Box>
            ) : null}
          </Box>

          <FilterBar
            label="Page filters"
            activeCount={activeFilterCount}
            onApply={applyFilters}
            onReset={resetFilters}
            resetDisabled={pages.loading && !pages.data}
          >
            <TextFilter
              label="Search Pages"
              placeholder="Title or slug"
              value={draftFilters.search}
              onChange={(search) => setDraftFilters((current) => ({ ...current, search }))}
            />
            <SelectFilter
              label="Status"
              value={draftFilters.status}
              options={STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
              onChange={(status) => setDraftFilters((current) => ({
                ...current,
                status: STATUSES.find((candidate) => candidate === status) ?? "",
              }))}
            />
            <SelectFilter label="Author" value={draftFilters.author} options={(authors.data?.results ?? []).filter(row=>row.site===siteId).map(row=>({value:String(row.id),label:row.name}))} onChange={(author) => setDraftFilters((current) => ({ ...current, author }))} />
          </FilterBar>

          <Button
            sx={{ alignSelf: "flex-start" }}
            variant={reviewQueue ? "contained" : "outlined"}
            aria-pressed={reviewQueue}
            onClick={() => {
              const next = !reviewQueue;
              setReviewQueue(next);
              setDraftFilters((current) => ({ ...current, status: next ? "IN_REVIEW" : "" }));
              setAppliedFilters((current) => ({ ...current, status: next ? "IN_REVIEW" : "" }));
              setPage(1);
            }}
          >
            {reviewQueue ? "Show all Pages" : "Review queue"}
          </Button>

          {canBulkDelete ? (
            <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", p: 1.5, bgcolor: "action.hover", borderRadius: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>
                {selectedPages.length} page{selectedPages.length === 1 ? "" : "s"} selected
              </Typography>
              <Button size="small" color="error" variant="contained" disabled={bulkBusy} onClick={() => setBulkConfirmOpen(true)}>
                Delete selected
              </Button>
              <Button size="small" disabled={bulkBusy} onClick={() => setSelectedIds(new Set())}>Clear selection</Button>
            </Box>
          ) : null}
          <Box sx={{ overflowX: "auto" }}>
            <DataTable
              caption="Pages for this Site"
              columns={columns}
              rows={rows}
              getRowKey={(row) => row.id}
              renderActions={renderActions}
              selection={canEdit ? {
                selected: selectedIds,
                onChange: setSelectedIds,
                isRowSelectable: (row) => canDeletePage(row),
                getCheckboxLabel: (row) => `Select ${row.title}`,
              } : undefined}
              sort={sort}
              onSortChange={(nextSort) => {
                setSort(nextSort);
                setPage(1);
              }}
              loading={pages.loading}
              error={pages.data ? null : pages.error}
              onRetry={pages.reload}
              emptyState={
                <Typography role="status" color="text.secondary" sx={{ p: 3 }}>
                  {activeFilterCount > 0
                    ? "No Pages match these filters."
                    : "This Site does not have any Pages yet."}
                </Typography>
              }
            />
          </Box>

          {pages.data ? (
            <Pagination
              page={page}
              count={pages.data.count}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              label="Pages pagination"
              disabled={pages.loading}
            />
          ) : null}
        </>
      )}

      <ContentWorkflowDialog
        noun="Page"
        action={pendingWorkflow?.action ?? null}
        title={pendingWorkflow?.page.title ?? ""}
        comment={workflowComment}
        error={workflowError}
        busy={busyPageId !== null || !enabled}
        onComment={setWorkflowComment}
        onClose={() => setPendingWorkflow(null)}
        onConfirm={() => void confirmWorkflowAction()}
      >
        {workflowPreview && pendingWorkflow ? <Box><Typography variant="overline">Private revision {workflowPreview.revision_number}</Typography><PublicPageView page={pageFromResponse(200, workflowPreview.page)} privateMediaBase={`${APP_BASE_PATH}/sites/${siteId}/pages/${pendingWorkflow.page.id}/preview-media/${workflowPreview.revision_number}`} /></Box> : null}
      </ContentWorkflowDialog>

      <Dialog open={revisionPage !== null} onClose={() => { if (!saving) setRevisionPage(null); }} fullWidth maxWidth="sm" aria-labelledby="page-revision-history-title">
        <DialogTitle id="page-revision-history-title">Revisions: {revisionPage?.title}</DialogTitle>
        <DialogContent dividers>
          {revisionLoading ? <Typography role="status">Loading Page revisions…</Typography> : null}
          {revisionError ? <Alert severity="error" role="alert">{revisionError}</Alert> : null}
          {!revisionLoading && !revisionError && revisions.length === 0 ? <Typography color="text.secondary">No revisions are available.</Typography> : null}
          {revisionPage && !["DRAFT", "UNPUBLISHED"].includes(revisionPage.status) ? <Alert severity="info" sx={{ mb: 1 }}>You can restore a version once this page is back in draft.</Alert> : null}
          <Box component="ol" aria-label="Page revisions" sx={{ m: 0, pl: 3 }}>
            {revisions.map((revision) => <Box component="li" key={revision.id} sx={{ mb: 1.5 }}>
              <Typography fontWeight={600}>Revision {revision.revision_number} · {revision.status}</Typography>
              <Typography variant="body2" color="text.secondary">{new Date(revision.created_at).toLocaleString()} · Editor {revision.editor}{revision.restored_from_revision ? ` · restored from revision ${revision.restored_from_revision}` : ""}</Typography>
              <Typography variant="caption" color="text.secondary">Changed: {revision.changed_fields.join(", ") || "No recorded field changes"}</Typography>
              {canEdit && revisionPage && ["DRAFT", "UNPUBLISHED"].includes(revisionPage.status) && revisionPage.revision_number !== undefined && revision.revision_number < revisionPage.revision_number ? <Button size="small" onClick={() => { setRestoreError(""); setRestoreTarget(revision); }}>Restore as draft</Button> : null}
            </Box>)}
          </Box>
        </DialogContent>
        <DialogActions><Button disabled={saving} onClick={() => setRevisionPage(null)}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={restoreTarget !== null} onClose={() => { if (!saving) setRestoreTarget(null); }} aria-labelledby="restore-page-revision-title">
        <DialogTitle id="restore-page-revision-title">Restore Page revision?</DialogTitle>
        <DialogContent>
          {restoreError ? <Alert severity="error" role="alert">{restoreError}</Alert> : null}
          <Typography>Revision {restoreTarget?.revision_number} will be copied into a new editable draft. The current published Page stays unchanged until the restored draft completes review and is published.</Typography>
        </DialogContent>
        <DialogActions><Button disabled={saving} onClick={() => setRestoreTarget(null)}>Cancel</Button><Button variant="contained" disabled={saving || !revisionEtag} onClick={() => void confirmRevisionRestore()}>{saving ? "Restoring…" : "Confirm restore"}</Button></DialogActions>
      </Dialog>

      <Dialog
        open={historyPage !== null}
        onClose={() => setHistoryPage(null)}
        fullWidth maxWidth="sm"
        aria-labelledby="page-workflow-history-title"
      >
        <DialogTitle id="page-workflow-history-title">Workflow history: {historyPage?.title}</DialogTitle>
        <DialogContent dividers>
          {historyLoading ? <Typography role="status">Loading history…</Typography> : null}
          {historyError ? <Alert severity="error" role="alert">{historyError}</Alert> : null}
          {!historyLoading && !historyError && workflowHistory.length === 0 ? <Typography color="text.secondary">No history yet.</Typography> : null}
          <Box component="ol" aria-label="Page status timeline" sx={{ m: 0, pl: 3 }}>
            {workflowHistory.map((transition) => (
              <Box component="li" key={transition.id} sx={{ mb: 2 }}>
                <Typography fontWeight={600}>{STATUS_LABELS[transition.from_status]} → {STATUS_LABELS[transition.to_status]}</Typography>
                <Typography variant="body2" color="text.secondary">{formatUpdatedAt(transition.created_at)} · {transition.actor == null ? "Former user" : `User ${transition.actor}`}</Typography>
                {transition.comment ? <Typography sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>{transition.comment}</Typography> : null}
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions><Button onClick={() => setHistoryPage(null)}>Close</Button></DialogActions>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete page?"
        description="Published Pages are archived so they leave public service. Drafts and archived Pages are permanently removed."
        confirmLabel="Delete page"
        confirmColor="error"
        pending={bulkBusy}
        onConfirm={() => void confirmSingleDelete()}
        onCancel={() => { if (!bulkBusy) setDeleteTarget(null); }}
      >
        {deleteTarget ? <Typography variant="body2">{deleteTarget.title}</Typography> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={bulkConfirmOpen}
        title="Delete selected pages?"
        description="Published Pages are archived. Drafts and archived Pages are permanently removed."
        confirmLabel="Delete selected"
        confirmColor="error"
        pending={bulkBusy}
        onConfirm={() => void confirmBulkDelete()}
        onCancel={() => { if (!bulkBusy) setBulkConfirmOpen(false); }}
      >
        <Box component="ul" sx={{ m: 0, pl: 2 }}>
          {selectedPages.map((row) => <li key={row.id}>{row.title}</li>)}
        </Box>
      </ConfirmDialog>
    </PanelFrame>
  );
}
