"use client";

import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  VACANCY_EMPLOYMENT_TYPES,
  VACANCY_WORKPLACE_MODES,
} from "@uog/types";
import type { VacancyApplicationState, VacancyCategoryRecord, VacancyRecord, VacancyStatus } from "@uog/types";
import { ApiError } from "@uog/api-client";
import { ConfirmDialog, DataTable, Pagination, SelectFilter, TextFilter, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { DateCell, RowActions, RowMoreMenu, StatusChip, TitleCell } from "@/admin/list-table";
import type { RowMenuAction, StatusTone } from "@/admin/list-table";
import {
  duplicateSiteVacancy,
  listSiteVacancies,
  listSiteVacancyCategories,
  transitionSiteVacancy,
} from "@/app/sites/job-vacancy-actions";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { normalizeStaffApiError, staffErrorMessage } from "@/sites/staff-error";

const PAGE_SIZE = 20;

type ListingView = VacancyStatus | "CURRENT";

const VIEW_OPTIONS: { value: ListingView; label: string }[] = [
  { value: "CURRENT", label: "All current" },
  { value: "DRAFT", label: "Drafts" },
  { value: "PUBLISHED", label: "Published" },
  { value: "CLOSED", label: "Closed" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "ARCHIVED", label: "Archived" },
];

const STATUS_TEXT: Record<VacancyStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Draft", tone: "default" },
  PUBLISHED: { label: "Published", tone: "success" },
  CLOSED: { label: "Closed", tone: "default" },
  CANCELLED: { label: "Cancelled", tone: "error" },
  ARCHIVED: { label: "Archived", tone: "warning" },
};

const APPLICATION_TEXT: Record<VacancyApplicationState, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Not open", tone: "default" },
  UPCOMING: { label: "Opens soon", tone: "info" },
  OPEN: { label: "Accepting applications", tone: "success" },
  CLOSED: { label: "Applications closed", tone: "warning" },
  CANCELLED: { label: "Cancelled", tone: "error" },
};

const employmentLabel = (value: string | null | undefined) =>
  VACANCY_EMPLOYMENT_TYPES.find((row) => row.value === value)?.label ?? "";
const workplaceLabel = (value: string | null | undefined) =>
  VACANCY_WORKPLACE_MODES.find((row) => row.value === value)?.label ?? "";

export function SiteJobVacanciesList() {
  const { site } = useSiteAdmin();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const appliedSearch = useDebouncedValue(search);
  const [view, setView] = useState<ListingView>("CURRENT");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [siteCategories, setSiteCategories] = useState<VacancyCategoryRecord[]>([]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<VacancyRecord[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<VacancyRecord | null>(null);

  useEffect(() => {
    let active = true;
    void listSiteVacancyCategories(site.id, { includeInactive: true }).then((result) => {
      if (active && result.ok) setSiteCategories(result.data);
    });
    return () => {
      active = false;
    };
  }, [site.id]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await listSiteVacancies(site.id, {
      search: appliedSearch,
      status: view === "CURRENT" ? "" : view,
      includeArchived: view === "ARCHIVED",
      category: categoryFilter || undefined,
      page,
      pageSize: PAGE_SIZE,
    });
    if (result.ok) {
      setRows(result.data.results);
      setCount(result.data.count);
    } else {
      setLoadError(normalizeStaffApiError(result.error) ?? new ApiError("Vacancies could not be loaded.", 0));
    }
    setLoading(false);
  }, [appliedSearch, categoryFilter, page, site.id, view]);

  useEffect(() => {
    void load();
  }, [load]);

  const editHref = (vacancy: VacancyRecord) => jobNoticesAdminHref(site.id, `/${vacancy.id}/edit`);

  async function onDuplicate(vacancy: VacancyRecord) {
    setBusyId(vacancy.id);
    setActionError(null);
    const result = await duplicateSiteVacancy(site.id, vacancy.id);
    setBusyId(null);
    if (!result.ok) {
      setActionError(staffErrorMessage(result.error) ?? "The vacancy could not be duplicated.");
      return;
    }
    toast.success(`Draft copy ${result.data.data.reference_number} created.`);
    router.push(jobNoticesAdminHref(site.id, `/${result.data.data.id}/edit`));
  }

  async function onArchive(vacancy: VacancyRecord) {
    if (!vacancy.etag) {
      setArchiving(null);
      setActionError("This vacancy changed since the list loaded. Refresh and try again.");
      return;
    }
    setBusyId(vacancy.id);
    setActionError(null);
    const result = await transitionSiteVacancy(site.id, vacancy.id, "archive", vacancy.etag);
    setBusyId(null);
    setArchiving(null);
    if (!result.ok) {
      setActionError(staffErrorMessage(result.error) ?? "The vacancy could not be archived.");
      return;
    }
    toast.success(`${vacancy.reference_number} archived.`);
    void load();
  }

  const columns: TableColumn<VacancyRecord>[] = [
    {
      field: "title",
      header: "Vacancy",
      wrap: true,
      minWidth: 280,
      render: (vacancy) => (
        <TitleCell
          title={vacancy.title || "Untitled vacancy"}
          href={editHref(vacancy)}
          secondary={[vacancy.reference_number, vacancy.location, workplaceLabel(vacancy.workplace_mode)].filter(Boolean).join(" · ")}
        />
      ),
    },
    {
      field: "organization",
      header: "Organization",
      wrap: true,
      minWidth: 160,
      render: (vacancy) => vacancy.organization_name ?? "—",
    },
    {
      field: "categories",
      header: "Type",
      wrap: true,
      minWidth: 150,
      render: (vacancy) => (
        <Box sx={{ display: "grid", gap: 0.5, justifyItems: "start" }}>
          {(vacancy.category_items ?? []).length ? (
            <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
              {(vacancy.category_items ?? []).map((cat) => <Chip key={cat.id} size="small" label={cat.name} variant="outlined" />)}
            </Box>
          ) : null}
          <Typography variant="caption" color="text.secondary">
            {[employmentLabel(vacancy.employment_type), vacancy.positions_count > 1 ? `${vacancy.positions_count} positions` : null].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
      ),
    },
    {
      field: "closes_at",
      header: "Deadline",
      render: (vacancy) => <DateCell value={vacancy.closes_at} empty="No deadline" />,
    },
    {
      field: "status",
      header: "Status",
      render: (vacancy) => {
        const editorial = (vacancy.editorial_status ?? vacancy.status) as VacancyStatus;
        const status = STATUS_TEXT[editorial] ?? { label: editorial, tone: "default" as const };
        const application = vacancy.application_status ? APPLICATION_TEXT[vacancy.application_status] : null;
        return (
          <Box sx={{ display: "grid", gap: 0.5, justifyItems: "start" }}>
            <StatusChip label={status.label} tone={status.tone} />
            {editorial === "PUBLISHED" && application ? (
              <Typography variant="caption" color={application.tone === "success" ? "success.main" : "text.secondary"}>
                {application.label}
              </Typography>
            ) : null}
          </Box>
        );
      },
    },
  ];

  function renderActions(vacancy: VacancyRecord) {
    const busy = busyId === vacancy.id;
    const title = vacancy.title || vacancy.reference_number;
    const menu: RowMenuAction[] = [
      { key: "preview", label: "Preview", icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => router.push(jobNoticesAdminHref(site.id, `/${vacancy.id}/preview`)) },
      { key: "duplicate", label: "Duplicate", icon: <ContentCopyIcon fontSize="small" />, disabled: busy, onClick: () => void onDuplicate(vacancy) },
    ];
    if (vacancy.status !== "ARCHIVED") {
      menu.push({ key: "archive", label: "Archive", icon: <ArchiveOutlinedIcon fontSize="small" />, color: "error", disabled: busy, onClick: () => setArchiving(vacancy) });
    }
    return (
      <RowActions
        title={title}
        primary={<Button component={Link} href={editHref(vacancy)} size="small" variant="outlined" aria-label={`Edit ${title}`}>Edit</Button>}
        secondary={<RowMoreMenu title={title} actions={menu} />}
      />
    );
  }

  const filtered = Boolean(appliedSearch || categoryFilter || view !== "CURRENT");

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav title="Vacancies" />
      {actionError ? <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert> : null}

      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          role="search"
          aria-label="Vacancy filters"
          sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}
        >
          <TextFilter label="Search" placeholder="Reference, title, location or organization" value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SelectFilter label="Show" includeAll={false} value={view} onChange={(value) => { setView(value as ListingView); setPage(1); }} options={VIEW_OPTIONS} />
          <SelectFilter
            label="Category"
            allLabel="All categories"
            value={categoryFilter}
            onChange={(value) => { setCategoryFilter(value); setPage(1); }}
            options={siteCategories.map((cat) => ({ value: cat.slug, label: cat.is_active ? cat.name : `${cat.name} (inactive)` }))}
          />
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<VacancyRecord>
            caption="Vacancies"
            columns={columns}
            rows={rows}
            getRowKey={(vacancy) => vacancy.id}
            renderActions={renderActions}
            loading={loading && rows.length === 0}
            error={rows.length ? null : loadError}
            onRetry={() => void load()}
            emptyState={(
              <Box sx={{ p: 3, display: "grid", gap: 1.5, justifyItems: "start" }}>
                <Typography role="status" color="text.secondary">
                  {filtered ? "No vacancies match these filters." : "There are no vacancies yet."}
                </Typography>
                {filtered ? null : (
                  <Button component={Link} href={jobNoticesAdminHref(site.id, "/new")} variant="contained" size="small">Add the first vacancy</Button>
                )}
              </Box>
            )}
          />
        </Box>
        {count > 0 ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: 1 }}>
            <Pagination page={page} count={count} pageSize={PAGE_SIZE} onPageChange={setPage} label="Vacancy pagination" disabled={loading} />
          </Box>
        ) : null}
      </Paper>

      <ConfirmDialog
        open={archiving !== null}
        title="Archive this vacancy?"
        description="It is removed from the public job board and kept in the archive for the record."
        confirmLabel="Archive vacancy"
        confirmColor="error"
        pending={busyId !== null}
        onConfirm={() => { if (archiving) void onArchive(archiving); }}
        onCancel={() => { if (busyId === null) setArchiving(null); }}
      >
        {archiving ? (
          <Typography variant="body2"><strong>{archiving.title}</strong> · {archiving.reference_number}</Typography>
        ) : null}
      </ConfirmDialog>
    </Stack>
  );
}
