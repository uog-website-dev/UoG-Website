"use client";
import { PanelFrame } from "@/page-header";
import {loadSitePosts, loadSiteTaxonomy, loadSitePostAuthors} from "@/data/read-client";
import {usePageBoundary} from "@/data/page-boundary";
import {useSectionState} from "@/data/section-state";
import {useSiteQuery} from "@/data/query-cache";

import { useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import Alert from "@mui/material/Alert";
import { APP_BASE_PATH } from "@/base-path";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import HistoryIcon from "@mui/icons-material/History";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { ApiError } from "@uog/api-client";
import {
  ConfirmDialog, DataTable, FilterBar, Pagination, SelectFilter, TextFilter, useToast,
} from "@uog/ui";
import type { SortState, TableColumn } from "@uog/ui";
import Link from "next/link";
import { runBulkLifecycle, summarizeBulkLifecycle } from "@/admin/bulk-lifecycle";

import {
  deleteSitePost,
  getSitePost,
  loadSitePostWorkflowHistory,
  transitionSitePost,
} from "@/app/sites/post-actions";
import type {
  SitePostListQuery,
  SitePostListResponse,
  SitePostRecord,
  SitePostStatus,
  SitePostWorkflowAction,
  SiteTaxonomyRecord,
} from "@/app/sites/post-actions";
import { unwrap } from "@/organizations/contract";
import { ContentWorkflowButtons, ContentWorkflowDialog, ContentWorkflowHistory } from "@/sites/content-workflow";
import { useOptionalSiteAdmin } from "@/sites/site-admin-frame";
import { sitePublicContentUrl } from "@/sites/site-public-content-url";
import type { WorkflowAction, WorkflowTransition } from "@/sites/content-workflow";
import {
  CONTENT_STATUSES, CONTENT_STATUS_LABELS, ContentDate, ContentRowActions, ContentStatusChip, ContentTitleCell, RowIconAction, RowMoreMenu,
} from "@/sites/content-list";

const PAGE_SIZE = 20;
const STATUSES: readonly SitePostStatus[] = CONTENT_STATUSES;
const STATUS_LABELS: Record<SitePostStatus, string> = CONTENT_STATUS_LABELS;
const PERMISSIONS = {
  view: "content.posts.view",
  create: "content.posts.create",
  update: "content.posts.update",
} as const;
const EMPTY_LIST: SitePostListResponse = { count: 0, next: null, previous: null, results: [] };
const EMPTY_TAXONOMY: SiteTaxonomyRecord[] = [];

interface PostFilters {
  search: string;
  status: SitePostStatus | "";
  author: string;
  category: string;
  tag: string;
}

function apiErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError && cause.fieldErrors) {
    const fields = Object.entries(cause.fieldErrors)
      .map(([field, messages]) => `${field}: ${messages.join(" ")}`)
      .join(" ");
    return fields || cause.message;
  }
  return cause instanceof Error ? cause.message : fallback;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function orderingForSort(sort: SortState): SitePostListQuery["ordering"] {
  const field = sort.field === "title" ? "title" : sort.field === "published_at" ? "published_at" : "created_at";
  return sort.direction === "desc" ? `-${field}` as SitePostListQuery["ordering"] : field;
}

export function SitePostsPanel({
  siteId,
  postsEnabled,
  mediaEnabled = false,
  permissions = [],
  asPage = false,
}: {
  siteId: number;
  postsEnabled: boolean | null;
  mediaEnabled?: boolean;
  permissions?: readonly string[];
  /** Render as the whole Site section, with the page title above the card. */
  asPage?: boolean;
}) {
  return (
    <SitePostsPanelContent
      asPage={asPage}
      key={siteId}
      siteId={siteId}
      postsEnabled={postsEnabled}
      mediaEnabled={mediaEnabled}
      permissions={permissions}
    />
  );
}

function SitePostsPanelContent({
  siteId,
  postsEnabled,
  permissions,
  asPage,
}: {
  siteId: number;
  postsEnabled: boolean | null;
  mediaEnabled: boolean;
  permissions: readonly string[];
  asPage: boolean;
}) {
  const toast = useToast();
  const canView = permissions.includes(PERMISSIONS.view);
  const siteAdmin = useOptionalSiteAdmin();
  const canCreate = permissions.includes(PERMISSIONS.create);
  const canEdit = permissions.includes(PERMISSIONS.update);
  const [draftFilters, setDraftFilters] = useSectionState<PostFilters>(siteId, "posts", "draftFilters", { search: "", status: "", author: "", category: "", tag: "" });
  const [appliedFilters, setAppliedFilters] = useSectionState<PostFilters>(siteId, "posts", "appliedFilters", { search: "", status: "", author: "", category: "", tag: "" });
  const [page, setPage] = useSectionState(siteId, "posts", "page", 1);
  const [sort, setSort] = useSectionState<SortState>(siteId, "posts", "sort", { field: "created_at", direction: "desc" });
  const [pendingWorkflow, setPendingWorkflow] = useState<{ post: SitePostRecord; action: SitePostWorkflowAction } | null>(null);
  const [workflowComment, setWorkflowComment] = useState("");
  const [workflowError, setWorkflowError] = useState("");
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [historyPost, setHistoryPost] = useState<SitePostRecord | null>(null);
  const [history, setHistory] = useState<WorkflowTransition[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SitePostRecord | null>(null);

  const ordering = orderingForSort(sort);
  const posts = useSiteQuery<SitePostListResponse>(siteId, "posts", {search: appliedFilters.search, status: appliedFilters.status, author: appliedFilters.author, page, page_size: PAGE_SIZE, ordering, category: appliedFilters.category, tag: appliedFilters.tag},
    async (signal) => canView && postsEnabled === true
      ? unwrap(await loadSitePosts(siteId, {
          search: appliedFilters.search || undefined,
          status: appliedFilters.status || undefined,
          author: appliedFilters.author ? Number(appliedFilters.author) : undefined,
          category: appliedFilters.category || undefined,
          tag: appliedFilters.tag || undefined,
          page,
          page_size: PAGE_SIZE,
          ordering,
        }, signal))
      : EMPTY_LIST,
    {enabled: canView && postsEnabled === true, isEmpty: (data) => data.count === 0},
  );
  usePageBoundary(page, setPage, posts.data, posts.error);
  const taxonomy = useSiteQuery<{ categories: SiteTaxonomyRecord[]; tags: SiteTaxonomyRecord[] }>(siteId, "taxonomy", {},
    async (signal) => canView && postsEnabled === true
      ? await Promise.all([loadSiteTaxonomy(siteId, "categories", signal), loadSiteTaxonomy(siteId, "tags", signal)]).then(([categories,tags])=>({categories:unwrap(categories),tags:unwrap(tags)}))
      : { categories: EMPTY_TAXONOMY, tags: EMPTY_TAXONOMY },
    {enabled: canView && postsEnabled === true},
  );
  const authors = useSiteQuery<{count:number;next:null;previous:null;results:{id:number;name:string;site:number}[]}>(siteId,"post-authors",{},async signal=>canView&&postsEnabled===true?unwrap(await loadSitePostAuthors(siteId,signal)):({count:0,next:null,previous:null,results:[]}),{enabled:canView&&postsEnabled===true});

  const categories = taxonomy.data?.categories ?? EMPTY_TAXONOMY;
  const tags = taxonomy.data?.tags ?? EMPTY_TAXONOMY;
  const categoryNames = useMemo(() => new Map(categories.map((row) => [row.id, row.name])), [categories]);
  const tagNames = useMemo(() => new Map(tags.map((row) => [row.id, row.name])), [tags]);
  const authorNames = useMemo(
    () => new Map((authors.data?.results ?? []).filter((row) => row.site === siteId).map((row) => [row.id, row.name])),
    [authors.data, siteId],
  );
  const rows = (posts.data?.results ?? []).filter((row) => row.site === siteId);
  const enabled = postsEnabled === true && busyPostId === null && !bulkBusy;
  const selectedPosts = rows.filter((row) => selectedIds.has(row.id) && canDeletePost(row));
  const canBulkDelete = selectedPosts.length > 0 && canEdit;

  function canEditPost(row: SitePostRecord) {
    return canEdit && ["DRAFT", "UNPUBLISHED", "PUBLISHED"].includes(row.status) && !row.draft_of;
  }

  function canDeletePost(row: SitePostRecord) {
    if (!canEdit) return false;
    if ((row.available_actions ?? []).includes("archive")) return true;
    return ["DRAFT", "IN_REVIEW", "UNPUBLISHED", "ARCHIVED"].includes(row.status);
  }

  async function deletePost(row: SitePostRecord) {
    const current = unwrap(await getSitePost(siteId, row.id));
    if ((current.available_actions ?? []).includes("archive")) {
      unwrap(await transitionSitePost(siteId, current.id, "archive", "", current.etag ?? ""));
      return;
    }
    if (!["DRAFT", "IN_REVIEW", "UNPUBLISHED", "ARCHIVED"].includes(current.status)) {
      throw new Error("This Post cannot be deleted from its current status.");
    }
    unwrap(await deleteSitePost(siteId, current.id));
  }

  async function confirmSingleDelete() {
    if (!deleteTarget) return;
    setBulkBusy(true);
    try {
      await deletePost(deleteTarget);
      toast.success(`Deleted ${deleteTarget.title}.`);
      setDeleteTarget(null);
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(deleteTarget.id);
        return next;
      });
      posts.reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "The Post could not be deleted.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmBulkDelete() {
    if (!canBulkDelete) return;
    setBulkBusy(true);
    try {
      const summary = await runBulkLifecycle(selectedPosts, {
        labelOf: (row) => row.title,
        apply: async (row) => {
          try {
            await deletePost(row);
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
      toast.success(summarizeBulkLifecycle(summary, "post"));
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      posts.reload();
    } finally {
      setBulkBusy(false);
    }
  }
  const activeFilterCount = Number(Boolean(appliedFilters.search))
    + Number(Boolean(appliedFilters.status))
    + Number(Boolean(appliedFilters.author))
    + Number(Boolean(appliedFilters.category))
    + Number(Boolean(appliedFilters.tag));

  function applyFilters() {
    setAppliedFilters({
      search: draftFilters.search.trim(), status: draftFilters.status,
      author: draftFilters.author,
      category: draftFilters.category, tag: draftFilters.tag,
    });
    setPage(1);
  }

  function resetFilters() {
    const cleared = { search: "", status: "" as const, author: "", category: "", tag: "" };
    setDraftFilters(cleared);
    setAppliedFilters(cleared);
    setPage(1);
  }

  function queueWorkflow(row: SitePostRecord, action: WorkflowAction) {
    if (!enabled || action === "revise") return;
    setWorkflowComment("");
    setWorkflowError("");
    setPendingWorkflow({ post: row, action });
  }

  async function openHistory(row: SitePostRecord) {
    setHistoryPost(row);
    setHistory([]);
    setHistoryError("");
    setHistoryLoading(true);
    try {
      setHistory(unwrap(await loadSitePostWorkflowHistory(siteId, row.id)));
    } catch (cause) {
      setHistoryError(apiErrorText(cause, "History could not be loaded."));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function confirmWorkflow() {
    if (!pendingWorkflow || !enabled) return;
    const { post: row, action } = pendingWorkflow;
    if (action === "reject" && !workflowComment.trim()) return;
    setBusyPostId(row.id);
    setWorkflowError("");
    try {
      unwrap(await transitionSitePost(siteId, row.id, action, workflowComment.trim()));
      setPendingWorkflow(null);
      posts.reload();
      toast.success(`Post ${action} completed.`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) posts.reload();
      setWorkflowError(apiErrorText(cause, "The post's status could not be changed."));
    } finally {
      setBusyPostId(null);
    }
  }

  const columns: TableColumn<SitePostRecord>[] = [
    {
      field: "title", header: "Title", sortable: true, wrap: true, minWidth: 240,
      render: (row) => (
        <ContentTitleCell
          title={row.title}
          href={canEditPost(row) ? `/sites/${siteId}/admin/posts/${row.id}/edit` : null}
          badges={<>
            {row.draft_of ? <Chip size="small" variant="outlined" label="Working draft" /> : null}
            {row.featured_media ? (
              <Tooltip title="Has a featured image">
                <ImageOutlinedIcon aria-label="Has a featured image" fontSize="small" sx={{ color: "text.secondary" }} />
              </Tooltip>
            ) : null}
          </>}
          secondary={<span>/posts/{row.publication_slug || row.slug}</span>}
        />
      ),
    },
    { field: "status", header: "Status", render: (row) => <ContentStatusChip status={row.status} /> },
    {
      field: "author", header: "Author",
      render: (row) => {
        const name = row.author == null ? "—" : row.author_name || authorNames.get(Number(row.author)) || `User ${row.author}`;
        return (
          <Tooltip title={name}>
            <Box component="span" sx={{ display: "block", maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis" }}>{name}</Box>
          </Tooltip>
        );
      },
    },
    {
      field: "categories", header: "Categories & tags", wrap: true, minWidth: 120,
      render: (row) => {
        const categoryLabels = row.categories.map((id) => categoryNames.get(id) ?? (taxonomy.loading ? "…" : "Removed category"));
        const tagLabels = row.tags.map((id) => tagNames.get(id) ?? (taxonomy.loading ? "…" : "Removed tag"));
        if (!categoryLabels.length && !tagLabels.length) return <Typography variant="body2" color="text.secondary" component="span">—</Typography>;
        return (
          <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center" }}>
            {categoryLabels.map((label, index) => <Chip key={`c-${row.categories[index]}`} size="small" label={label} />)}
            {tagLabels.map((label, index) => <Chip key={`t-${row.tags[index]}`} size="small" variant="outlined" label={label} />)}
          </Box>
        );
      },
    },
    {
      // One date column: the publication date when published, otherwise the
      // creation date. Sorting follows creation date, the list default.
      field: "created_at", header: "Date", sortable: true,
      render: (row) => (
        <Box sx={{ display: "grid", lineHeight: 1.3 }}>
          <ContentDate value={row.published_at ?? row.created_at} />
          <Typography variant="caption" color="text.secondary">{row.published_at ? "Published" : "Created"}</Typography>
        </Box>
      ),
    },
  ];

  function renderActions(row: SitePostRecord) {
    if (postsEnabled !== true || !canView) return null;
    const publicHref = row.status === "PUBLISHED" && siteAdmin?.site.id === siteId
      ? sitePublicContentUrl(siteAdmin.site, `/posts/${row.publication_slug || row.slug}`)
      : null;
    return (
      <ContentRowActions
        title={row.title}
        primary={<>
          {canEditPost(row) ? (
            <Button component={Link} href={`/sites/${siteId}/admin/posts/${row.id}/edit`} size="small" variant="outlined" aria-label={`Edit ${row.title}`} disabled={!enabled}>
              Edit
            </Button>
          ) : null}
          {!canEdit && row.available_actions?.length ? (
            <Button component={Link} href={`/sites/${siteId}/admin/posts/${row.id}/edit`} size="small" variant="outlined" aria-label={`Review ${row.title}`} disabled={!enabled}>
              Review
            </Button>
          ) : null}
          <ContentWorkflowButtons
            title={row.title}
            available={(row.available_actions ?? []).filter((action) => action !== "archive")}
            disabled={!enabled}
            onAction={(action) => queueWorkflow(row, action)}
          />
        </>}
        secondary={<>
          {publicHref ? <RowIconAction label={`View public ${row.title}`} tooltip="View on the public website" icon={<OpenInNewIcon fontSize="small" />} href={publicHref} external /> : null}
          <RowMoreMenu
            title={row.title}
            actions={[
              { key: "history", label: "Workflow history", icon: <HistoryIcon fontSize="small" />, onClick: () => void openHistory(row) },
              ...(canDeletePost(row) ? [{ key: "delete", label: "Delete", icon: <DeleteOutlineIcon fontSize="small" />, color: "error" as const, disabled: !enabled, onClick: () => setDeleteTarget(row) }] : []),
            ]}
          />
        </>}
      />
    );
  }

  return (
    <PanelFrame
      asPage={asPage}
      dataAttributes={{ "data-perf-section": "posts", "data-perf-pending": posts.loading || taxonomy.loading ? "true" : "false" }}
      title="Posts"
      description="Write, review and publish news and announcements for this Site."
      actions={
        canCreate && postsEnabled === true ? (
          <Button
            component={Link}
            href={`/sites/${siteId}/admin/posts/new`}
            variant="contained"
            startIcon={<AddIcon />}
            disabled={!enabled}
          >
            Create post
          </Button>
        ) : null
      }
    >
      {posts.error && posts.data ? <Alert severity="warning" action={<Button onClick={posts.reload}>Retry refresh</Button>}>Refresh failed. Showing previously loaded posts.</Alert> : null}
      {posts.refreshing || taxonomy.refreshing ? <Typography role="status" variant="caption">Refreshing Posts…</Typography> : null}
      {postsEnabled === null ? <Typography role="status">Checking whether Posts is enabled…</Typography> : null}
      {postsEnabled === false ? <Alert severity="warning">Posts are disabled for this Site. Create and edit actions are blocked.</Alert> : null}
      {!canView ? <Alert severity="warning">You do not have permission to view Posts for this Site.</Alert> : null}
      {taxonomy.error ? <Alert severity="error" role="alert">Category and Tag filters could not be loaded: {taxonomy.error.message}</Alert> : null}

      {canView ? (
        <>
          <FilterBar label="Post filters" activeCount={activeFilterCount} onApply={applyFilters} onReset={resetFilters} resetDisabled={posts.loading && !posts.data}>
            <TextFilter label="Search Posts" placeholder="Title, slug, excerpt or content" value={draftFilters.search} onChange={(search) => setDraftFilters((current) => ({ ...current, search }))} />
            <SelectFilter label="Status" value={draftFilters.status} options={STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))} onChange={(status) => setDraftFilters((current) => ({ ...current, status: STATUSES.find((candidate) => candidate === status) ?? "" }))} />
            <SelectFilter label="Author" value={draftFilters.author} options={(authors.data?.results ?? []).filter(row=>row.site===siteId).map(row=>({value:String(row.id),label:row.name}))} onChange={(author) => setDraftFilters((current) => ({ ...current, author }))} />
            <SelectFilter label="Category" value={draftFilters.category} options={categories.map((row) => ({ value: row.id, label: row.name }))} onChange={(category) => setDraftFilters((current) => ({ ...current, category }))} />
            <SelectFilter label="Tag" value={draftFilters.tag} options={tags.map((row) => ({ value: row.id, label: row.name }))} onChange={(tag) => setDraftFilters((current) => ({ ...current, tag }))} />
          </FilterBar>

          {canBulkDelete ? (
            <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", p: 1.5, bgcolor: "action.hover", borderRadius: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>
                {selectedPosts.length} post{selectedPosts.length === 1 ? "" : "s"} selected
              </Typography>
              <Button size="small" color="error" variant="contained" disabled={bulkBusy} onClick={() => setBulkConfirmOpen(true)}>
                Delete selected
              </Button>
              <Button size="small" disabled={bulkBusy} onClick={() => setSelectedIds(new Set())}>Clear selection</Button>
            </Box>
          ) : null}
          <Box data-testid="posts-table-scroll" sx={{ overflowX: "auto", width: "100%" }}>
            <DataTable
              caption="Posts for this Site"
              columns={columns}
              rows={rows}
              getRowKey={(row) => row.id}
              selection={canEdit ? {
                selected: selectedIds,
                onChange: setSelectedIds,
                isRowSelectable: (row) => canDeletePost(row),
                getCheckboxLabel: (row) => `Select ${row.title}`,
              } : undefined}
              renderActions={renderActions}
              sort={sort}
              onSortChange={(next) => { setSort(next); setPage(1); }}
              loading={posts.loading}
              error={posts.data ? null : posts.error}
              onRetry={posts.reload}
              emptyState={<Typography role="status" color="text.secondary" sx={{ p: 3 }}>{activeFilterCount ? "No Posts match these filters." : "This Site does not have any Posts yet."}</Typography>}
            />
          </Box>
          {posts.data ? <Pagination page={page} count={posts.data.count} pageSize={PAGE_SIZE} onPageChange={setPage} label="Posts pagination" disabled={posts.loading} /> : null}
        </>
      ) : null}

      <ContentWorkflowDialog
        noun="Post"
        action={pendingWorkflow?.action ?? null}
        title={pendingWorkflow?.post.title ?? ""}
        comment={workflowComment}
        error={workflowError}
        busy={busyPostId !== null}
        onComment={setWorkflowComment}
        onClose={() => { if (busyPostId === null) setPendingWorkflow(null); }}
        onConfirm={() => void confirmWorkflow()}
      />
      <ContentWorkflowHistory
        title={historyPost?.title ?? ""}
        open={historyPost !== null}
        loading={historyLoading}
        error={historyError}
        transitions={history}
        formatWhen={formatDate}
        statusLabel={(status) => STATUS_LABELS[status as SitePostStatus] ?? status}
        onClose={() => setHistoryPost(null)}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete post?"
        description="Published Posts are archived so they leave public service. Drafts and archived Posts are permanently removed."
        confirmLabel="Delete post"
        confirmColor="error"
        pending={bulkBusy}
        onConfirm={() => void confirmSingleDelete()}
        onCancel={() => { if (!bulkBusy) setDeleteTarget(null); }}
      >
        {deleteTarget ? <Typography variant="body2">{deleteTarget.title}</Typography> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={bulkConfirmOpen}
        title="Delete selected posts?"
        description="Published Posts are archived. Drafts and archived Posts are permanently removed."
        confirmLabel="Delete selected"
        confirmColor="error"
        pending={bulkBusy}
        onConfirm={() => void confirmBulkDelete()}
        onCancel={() => { if (!bulkBusy) setBulkConfirmOpen(false); }}
      >
        <Box component="ul" sx={{ m: 0, pl: 2 }}>
          {selectedPosts.map((row) => <li key={row.id}>{row.title}</li>)}
        </Box>
      </ConfirmDialog>
    </PanelFrame>
  );
}
