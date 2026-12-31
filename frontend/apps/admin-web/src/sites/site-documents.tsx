"use client";

import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import PublishIcon from "@mui/icons-material/Publish";
import UnpublishedOutlinedIcon from "@mui/icons-material/UnpublishedOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { ApiError } from "@uog/api-client";
import { ConfirmDialog, DataTable, Pagination, SelectFilter, TextFilter, useConfirmDialog, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { DateCell, RowActions, RowIconAction, RowMoreMenu } from "@/admin/list-table";
import type { RowMenuAction } from "@/admin/list-table";
import {
  deleteSiteDocument,
  documentWorkflow,
  getSiteDocument,
  getSiteDocumentCategories,
  listSiteDocuments,
  saveSiteDocument,
  saveSiteDocumentCategory,
} from "@/app/sites/document-actions";
import type { DocumentCategory, DocumentQuery, SiteDocument, SiteDocumentStatus } from "@/app/sites/document-actions";
import { useSiteQuery } from "@/data/query-cache";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { unwrap } from "@/organizations/contract";
import { PageHeader } from "@/page-header";
import { CONTENT_STATUSES, CONTENT_STATUS_LABELS, ContentStatusChip } from "@/sites/content-list";
import { MediaLibrary } from "@/sites/media-library";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { sitePublicContentUrl } from "@/sites/site-public-content-url";

const PAGE_SIZE = 20;

const FILE_TYPES: { label: string; mime: string }[] = [
  { label: "PDF", mime: "application/pdf" },
  { label: "Word", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  { label: "Excel", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  { label: "ZIP", mime: "application/zip" },
];

const VISIBILITY_LABELS: Record<SiteDocument["visibility"], string> = {
  PUBLIC: "Public",
  UNLISTED: "Unlisted",
  HIDDEN: "Private",
};

const SECTION_SX = {
  display: "grid",
  gap: 2,
  p: { xs: 2, sm: 3 },
  border: 1,
  borderColor: "divider",
  borderRadius: 3,
  bgcolor: "background.paper",
} as const;

const fileTypeLabel = (mime: string, filename = "") =>
  FILE_TYPES.find((row) => row.mime === mime)?.label ?? (filename.split(".").pop()?.toUpperCase() || "File");

const fileSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;

function DocumentDescriptionEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const editor = useRef<HTMLDivElement>(null);
  const { prompt, dialog } = useConfirmDialog();
  useEffect(() => {
    if (editor.current && document.activeElement !== editor.current && editor.current.innerHTML !== value) {
      editor.current.innerHTML = value;
    }
  }, [value]);
  const format = (command: string, arg?: string) => {
    editor.current?.focus();
    document.execCommand(command, false, arg);
    if (editor.current) onChange(editor.current.innerHTML);
  };
  const tools: [string, string, string][] = [
    ["Bold", "bold", "B"],
    ["Italic", "italic", "I"],
    ["Underline", "underline", "U"],
    ["Bullet list", "insertUnorderedList", "• List"],
    ["Numbered list", "insertOrderedList", "1. List"],
    ["Insert link", "createLink", "Link"],
  ];
  const insertLink = async () => {
    const href = await prompt({
      title: "Insert link",
      description: "Enter the web address for the selected text.",
      label: "Link address",
      confirmLabel: "Insert link",
    });
    if (href) format("createLink", href);
  };
  return (
    <>
      <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
        <Box role="toolbar" aria-label="Description formatting" sx={{ display: "flex", gap: 0.5, p: 1, borderBottom: 1, borderColor: "divider", flexWrap: "wrap" }}>
          {tools.map(([label, command, text]) => (
            <Button
              key={command}
              size="small"
              type="button"
              aria-label={label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => (command === "createLink" ? void insertLink() : format(command))}
            >
              {text}
            </Button>
          ))}
        </Box>
        <Box
          ref={editor}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label="Document Description"
          aria-multiline="true"
          onInput={(event) => onChange(event.currentTarget.innerHTML)}
          sx={{ minHeight: 130, p: 2, outline: "none", "&:empty:before": { content: '"What the document covers and who it is for…"', color: "text.disabled" } }}
        />
      </Box>
      {dialog}
    </>
  );
}

function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Box component="section" sx={SECTION_SX}>
      <Box>
        <Typography variant="h6" component="h2">{title}</Typography>
        {description ? <Typography variant="body2" color="text.secondary">{description}</Typography> : null}
      </Box>
      {children}
    </Box>
  );
}

function DocForm({
  site,
  id,
  record,
  onClose,
  canManageCategories,
  canPublish,
}: {
  site: number;
  id?: string;
  record?: SiteDocument | null;
  onClose: () => void;
  canManageCategories: boolean;
  canPublish: boolean;
}) {
  const toast = useToast();
  const [title, setTitle] = useState(record?.title ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [reference, setReference] = useState(record?.file_reference ?? "");
  const [filename, setFilename] = useState(record?.original_filename ?? "");
  const [byteCount, setByteCount] = useState(record?.file_size ?? 0);
  const [version, setVersion] = useState(record?.version ?? "");
  const [date, setDate] = useState(record?.effective_date ?? "");
  const [visible, setVisible] = useState(record?.visible_to_public ?? record?.visibility === "PUBLIC");
  const [requiresLogin, setRequiresLogin] = useState(record?.require_login_to_download ?? false);
  const [categories, setCategories] = useState<string[]>(record?.categories ?? []);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<DocumentCategory | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [categoryPosition, setCategoryPosition] = useState(0);
  const [categoryActive, setCategoryActive] = useState(true);
  const categoryQuery = useSiteQuery(site, "document-categories", {}, async () => unwrap(await getSiteDocumentCategories(site, true)));
  const isPublished = record?.status === "PUBLISHED";

  async function submit(publish: boolean) {
    if (!title.trim()) {
      setError("Enter a document title.");
      return;
    }
    if (!reference) {
      setError("Choose the document file.");
      return;
    }
    setBusy(true);
    setError("");
    const result = await saveSiteDocument(
      site,
      {
        title: title.trim(),
        description,
        file_reference: reference,
        version,
        effective_date: date || null,
        visible_to_public: visible,
        require_login_to_download: requiresLogin,
        categories,
      },
      id,
    );
    if (!result.ok) {
      setBusy(false);
      setError(result.error.message ?? "The document could not be saved.");
      return;
    }
    if (publish && result.data?.id) {
      const published = await documentWorkflow(site, result.data.id, "publish");
      setBusy(false);
      if (!published.ok) {
        toast.error(`Saved, but not published: ${published.error.message}`);
        onClose();
        return;
      }
      toast.success("Document published.");
      onClose();
      return;
    }
    setBusy(false);
    toast.success(id ? "Changes saved." : "Draft saved.");
    onClose();
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(false);
  };

  const openCategory = (category?: DocumentCategory) => {
    setEditingCategory(category ?? null);
    setCategoryName(category?.name ?? "");
    setCategorySlug(category?.slug ?? "");
    setCategoryDescription(category?.description ?? "");
    setCategoryPosition(category?.position ?? 0);
    setCategoryActive(category?.is_active ?? true);
    setCategoryOpen(true);
  };

  const saveCategory = async () => {
    const saved = await saveSiteDocumentCategory(
      site,
      { name: categoryName, slug: categorySlug, description: categoryDescription, position: categoryPosition, is_active: categoryActive },
      editingCategory?.id,
    );
    if (!saved.ok) {
      setError(saved.error.message ?? "The category could not be saved.");
      return;
    }
    const existing = categoryQuery.data ?? [];
    categoryQuery.setData(editingCategory ? existing.map((row) => (row.id === saved.data.id ? saved.data : row)) : [...existing, saved.data]);
    setCategoryOpen(false);
    setError("");
  };

  const availableCategories = (categoryQuery.data ?? []).filter((row) => row.is_active || categories.includes(row.id));

  return (
    <>
      <Box component="form" onSubmit={onSubmit} sx={{ display: "grid", gap: 3, maxWidth: 920 }}>
        <PageHeader
          title={id ? "Edit document" : "Add document"}
          description={id ? record?.title : "Upload a policy, form, report or other file for this site."}
        />
        {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}

        <FormSection title="Document">
          <TextField required label="Document title" value={title} onChange={(event) => setTitle(event.target.value)} inputProps={{ maxLength: 255 }} helperText="Use the official title, e.g. Academic Calendar 2026/27." />
          <Box sx={{ display: "grid", gap: 1 }}>
            <Typography variant="subtitle2">File</Typography>
            {reference ? (
              <Paper variant="outlined" sx={{ display: "flex", alignItems: "center", gap: 1.5, p: 1.5, borderRadius: 2 }}>
                <InsertDriveFileOutlinedIcon color="action" />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }} role="status">Selected file: {filename}</Typography>
                  <Typography variant="caption" color="text.secondary">{fileTypeLabel("", filename)} · {fileSize(byteCount)}</Typography>
                </Box>
                <Button onClick={() => setPicker(true)} variant="outlined" size="small">Replace file</Button>
              </Paper>
            ) : (
              <Box>
                <Button onClick={() => setPicker(true)} variant="outlined" startIcon={<AddIcon />}>Choose or upload a document</Button>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>PDF, Word, Excel or ZIP.</Typography>
              </Box>
            )}
          </Box>
          <Box sx={{ display: "grid", gap: 1 }}>
            <Typography variant="subtitle2">Description</Typography>
            <DocumentDescriptionEditor value={description} onChange={setDescription} />
          </Box>
        </FormSection>

        <FormSection title="Categories" description="Help visitors find the document by topic.">
          <TextField
            select
            SelectProps={{ multiple: true }}
            label="Categories"
            value={categories}
            onChange={(event) => setCategories(event.target.value as unknown as string[])}
            helperText={availableCategories.length ? "Choose one or more." : "No categories yet."}
          >
            {availableCategories.map((row) => (
              <MenuItem key={row.id} value={row.id}>{row.name}{row.is_active ? "" : " (inactive)"}</MenuItem>
            ))}
          </TextField>
          {canManageCategories ? (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
              {(categoryQuery.data ?? []).map((row) => (
                <Chip
                  key={row.id}
                  label={row.is_active ? row.name : `${row.name} (inactive)`}
                  variant="outlined"
                  onClick={() => openCategory(row)}
                  aria-label={`Edit category ${row.name}`}
                />
              ))}
              <Button type="button" size="small" startIcon={<AddIcon />} onClick={() => openCategory()}>Add category</Button>
            </Box>
          ) : null}
        </FormSection>

        <FormSection title="Access">
          <Box sx={{ display: "grid", gap: 0.5 }}>
            <FormControlLabel control={<Switch checked={visible} onChange={(event) => setVisible(event.target.checked)} />} label="Visible to the public" />
            <FormControlLabel control={<Switch checked={requiresLogin} onChange={(event) => setRequiresLogin(event.target.checked)} disabled={!visible} />} label="Require sign-in to download" />
            <Typography variant="caption" color="text.secondary">
              Private documents are only available to site editors. Requiring sign-in never makes an unpublished or private document available.
            </Typography>
          </Box>
        </FormSection>

        <FormSection title="Details">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
            <TextField label="Effective date" type="date" value={date} onChange={(event) => setDate(event.target.value)} InputLabelProps={{ shrink: true }} helperText="Optional. When the document takes effect." />
            <TextField label="Version" value={version} onChange={(event) => setVersion(event.target.value)} inputProps={{ maxLength: 40 }} helperText="Optional, e.g. 2.1." />
          </Box>
        </FormSection>

        <Box sx={{ ...SECTION_SX, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, py: 1.5, position: "sticky", bottom: 0, zIndex: 2, boxShadow: 3 }}>
          <Button type="submit" variant="contained" disabled={busy}>
            {busy ? "Saving…" : isPublished ? "Save changes" : "Save as draft"}
          </Button>
          {canPublish && !isPublished ? (
            <Button type="button" variant="outlined" disabled={busy} onClick={() => void submit(true)}>Save and publish</Button>
          ) : null}
          <Box sx={{ flex: 1 }} />
          <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
        </Box>
      </Box>

      <Dialog open={picker} onClose={() => setPicker(false)} fullWidth maxWidth="lg">
        <DialogTitle>Choose the document file</DialogTitle>
        <DialogContent>
          <MediaLibrary
            siteId={site}
            canUpload
            documentsOnly
            onSelect={(asset) => {
              setReference(`sites/${site}/assets/${asset.id}`);
              setFilename(asset.original_filename);
              setByteCount(asset.byte_count);
              setPicker(false);
            }}
          />
        </DialogContent>
        <DialogActions><Button onClick={() => setPicker(false)}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={categoryOpen} onClose={() => setCategoryOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{editingCategory ? "Edit category" : "Add category"}</DialogTitle>
        <DialogContent sx={{ display: "grid", gap: 2, pt: "12px !important" }}>
          <TextField required label="Name" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} />
          <TextField label="Web address" value={categorySlug} onChange={(event) => setCategorySlug(event.target.value)} helperText="Optional. Created from the name when left blank." />
          <TextField label="Description" multiline minRows={2} value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} />
          <TextField label="Display order" type="number" value={categoryPosition} onChange={(event) => setCategoryPosition(Number(event.target.value))} helperText="Lower numbers are listed first." />
          {editingCategory ? (
            <FormControlLabel control={<Switch checked={categoryActive} onChange={(event) => setCategoryActive(event.target.checked)} />} label="Active" />
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCategoryOpen(false)}>Cancel</Button>
          <Button onClick={() => void saveCategory()} variant="contained" disabled={!categoryName.trim()}>Save category</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export function SiteDocuments() {
  const { site, permissions } = useSiteAdmin();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const appliedSearch = useDebouncedValue(search);
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [fileTypeFilter, setFileTypeFilter] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SiteDocument | null>(null);
  const canCreate = permissions.includes("content.documents.create");
  const canEdit = permissions.includes("content.documents.update");
  const canDelete = permissions.includes("content.documents.delete");
  const canView = permissions.includes("content.documents.view");
  const canPublish = permissions.includes("content.documents.publish");
  const categoryQuery = useSiteQuery(site.id, "document-categories", {}, async () => unwrap(await getSiteDocumentCategories(site.id)));
  const query: DocumentQuery = {
    search: appliedSearch,
    status: (status as SiteDocumentStatus) || undefined,
    category: category || undefined,
    file_type: fileTypeFilter || undefined,
    visibility: visibility || undefined,
    page,
    page_size: PAGE_SIZE,
  };
  const listed = useSiteQuery(site.id, "documents", { ...query, refresh }, async () => unwrap(await listSiteDocuments(site.id, query)));
  const detail = useSiteQuery(
    site.id,
    "document-detail",
    { id: editing },
    async () => (editing ? unwrap(await getSiteDocument(site.id, editing)) : null),
    { enabled: Boolean(editing) },
  );

  async function runWorkflow(row: SiteDocument, action: "publish" | "unpublish") {
    setBusyId(row.id);
    const result = await documentWorkflow(site.id, row.id, action);
    setBusyId(null);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    toast.success(action === "publish" ? "Document published." : "Document unpublished.");
    setRefresh((value) => value + 1);
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusyId(deleting.id);
    const result = await deleteSiteDocument(site.id, deleting.id);
    setBusyId(null);
    setDeleting(null);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    toast.success("Document deleted.");
    setRefresh((value) => value + 1);
  }

  const columns: TableColumn<SiteDocument>[] = [
    {
      field: "title",
      header: "Document",
      wrap: true,
      minWidth: 260,
      render: (row) => (
        <Box sx={{ display: "grid", gap: 0.25, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{row.title}</Typography>
          <Typography variant="caption" color="text.secondary">
            {[fileTypeLabel(row.file_type, row.original_filename), row.file_size ? fileSize(row.file_size) : null, row.version ? `Version ${row.version}` : null].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
      ),
    },
    {
      field: "category",
      header: "Category",
      wrap: true,
      render: (row) => row.categories_detail?.map((item) => item.name).join(", ") || "—",
    },
    {
      field: "visibility",
      header: "Access",
      render: (row) => (
        <Box sx={{ display: "grid" }}>
          <span>{VISIBILITY_LABELS[row.visibility] ?? row.visibility}</span>
          {row.require_login_to_download ? <Typography variant="caption" color="text.secondary">Sign-in required</Typography> : null}
        </Box>
      ),
    },
    { field: "status", header: "Status", render: (row) => <ContentStatusChip status={row.status} /> },
    { field: "updated_at", header: "Last updated", render: (row) => <DateCell value={row.updated_at} /> },
  ];

  const renderActions = (row: SiteDocument) => {
    const busy = busyId === row.id;
    const publicUrl = row.status === "PUBLISHED" && row.visibility === "PUBLIC" && row.visible_to_public
      ? sitePublicContentUrl(site, `/documents?search=${encodeURIComponent(row.title)}`)
      : null;
    const menu: RowMenuAction[] = [];
    if (canPublish && row.status === "PUBLISHED") {
      menu.push({ key: "unpublish", label: "Unpublish", icon: <UnpublishedOutlinedIcon fontSize="small" />, disabled: busy, onClick: () => void runWorkflow(row, "unpublish") });
    }
    if (canPublish && row.status !== "PUBLISHED") {
      menu.push({ key: "publish", label: "Publish", icon: <PublishIcon fontSize="small" />, disabled: busy, onClick: () => void runWorkflow(row, "publish") });
    }
    if (canDelete) {
      menu.push({ key: "delete", label: "Delete", icon: <DeleteOutlineIcon fontSize="small" />, color: "error", disabled: busy, onClick: () => setDeleting(row) });
    }
    return (
      <RowActions
        title={row.title}
        primary={canEdit ? <Button onClick={() => setEditing(row.id)} size="small" variant="outlined">Edit</Button> : null}
        secondary={<>
          {canView ? (
            <RowIconAction label="Preview" tooltip="Preview" icon={<VisibilityOutlinedIcon fontSize="small" />} href={`/sites/${site.id}/admin/documents/${row.id}/preview`} sameTab />
          ) : null}
          {publicUrl ? (
            <RowIconAction label={`View public ${row.title}`} tooltip="View on the public website" icon={<OpenInNewIcon fontSize="small" />} href={publicUrl} external />
          ) : null}
          <RowMoreMenu title={row.title} actions={menu} />
        </>}
      />
    );
  };

  if (creating || editing) {
    return (
      <Box>
        {editing && detail.loading ? (
          <Typography role="status">Loading document…</Typography>
        ) : (
          <DocForm
            key={editing ?? "new"}
            site={site.id}
            id={editing || undefined}
            record={editing ? detail.data : null}
            canManageCategories={permissions.includes("sites.update")}
            canPublish={canPublish}
            onClose={() => { setCreating(false); setEditing(null); setRefresh((value) => value + 1); }}
          />
        )}
      </Box>
    );
  }

  const filtered = Boolean(appliedSearch || status || category || fileTypeFilter || visibility);
  const listError = listed.error && !listed.data
    ? (listed.error instanceof ApiError ? listed.error : new ApiError("Documents could not be loaded.", 0))
    : null;

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <PageHeader
        title="Documents"
        description="Policies, forms, reports and other files this site publishes."
        actions={canCreate ? <Button startIcon={<AddIcon />} variant="contained" onClick={() => setCreating(true)}>Add document</Button> : null}
      />
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          role="search"
          aria-label="Document filters"
          sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr repeat(4, 1fr)" }, p: { xs: 1.5, sm: 2.5 } }}
        >
          <TextFilter label="Search documents" placeholder="Title or description" value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SelectFilter label="Category" allLabel="All categories" value={category} onChange={(value) => { setCategory(value); setPage(1); }} options={(categoryQuery.data ?? []).map((row) => ({ value: row.id, label: row.name }))} />
          <SelectFilter label="Status" allLabel="All statuses" value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={CONTENT_STATUSES.map((value) => ({ value, label: CONTENT_STATUS_LABELS[value] }))} />
          <SelectFilter label="File type" allLabel="All file types" value={fileTypeFilter} onChange={(value) => { setFileTypeFilter(value); setPage(1); }} options={FILE_TYPES.map((row) => ({ value: row.mime, label: row.label }))} />
          <SelectFilter label="Access" allLabel="Any access" value={visibility} onChange={(value) => { setVisibility(value); setPage(1); }} options={(Object.keys(VISIBILITY_LABELS) as SiteDocument["visibility"][]).map((value) => ({ value, label: VISIBILITY_LABELS[value] }))} />
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable
            caption="Documents"
            rows={listed.data?.results ?? []}
            columns={columns}
            getRowKey={(row) => row.id}
            renderActions={renderActions}
            loading={!listed.data && !listed.error}
            error={listError}
            onRetry={() => setRefresh((value) => value + 1)}
            emptyState={(
              <Typography role="status" color="text.secondary" sx={{ p: 3 }}>
                {filtered ? "No documents match these filters." : "There are no documents yet."}
              </Typography>
            )}
          />
        </Box>
        {listed.data?.count ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: 1 }}>
            <Pagination page={page} pageSize={PAGE_SIZE} count={listed.data.count} onPageChange={setPage} label="Documents pagination" disabled={listed.loading} />
          </Box>
        ) : null}
      </Paper>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this document?"
        description="It is removed from the document library and the public website. This can't be undone."
        confirmLabel="Delete document"
        confirmColor="error"
        pending={busyId !== null}
        onConfirm={() => void confirmDelete()}
        onCancel={() => { if (busyId === null) setDeleting(null); }}
      >
        {deleting ? <Typography variant="body2" sx={{ fontWeight: 600 }}>{deleting.title}</Typography> : null}
      </ConfirmDialog>
    </Box>
  );
}

/** Route entry for the /documents/new and /documents/{id}/edit pages. */
export function SiteDocumentEditor() {
  const { site, permissions } = useSiteAdmin();
  const params = useParams<{ documentId?: string }>();
  const router = useRouter();
  const id = params.documentId;
  const canManage = id ? permissions.includes("content.documents.update") : permissions.includes("content.documents.create");
  const detail = useSiteQuery(
    site.id,
    "document-detail",
    { id },
    async () => (id ? unwrap(await getSiteDocument(site.id, id)) : null),
    { enabled: Boolean(id && canManage) },
  );
  if (!canManage) return <Alert severity="error">You don&apos;t have permission to edit this document.</Alert>;
  if (id && detail.loading) return <Typography role="status">Loading document…</Typography>;
  return (
    <DocForm
      key={id ?? "new-route"}
      site={site.id}
      id={id}
      record={id ? detail.data : null}
      canManageCategories={permissions.includes("sites.update")}
      canPublish={permissions.includes("content.documents.publish")}
      onClose={() => router.push(`/sites/${site.id}/admin/documents`)}
    />
  );
}

