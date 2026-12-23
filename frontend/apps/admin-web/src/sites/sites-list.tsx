"use client";

/**
 * Sites list: filters, pagination and the lifecycle actions (activate,
 * suspend, archive). Filters, page and sort live in the URL so a view can be
 * shared and survives reload. Each lifecycle change is confirmed first and
 * sent with a fresh ETag, so a stale row never overwrites newer data.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";
import ViewModuleOutlinedIcon from "@mui/icons-material/ViewModuleOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ConfirmDialog,
  DataTable,
  FilterBar,
  Pagination,
  SelectFilter,
  TextFilter,
  useAsync,
  useToast,
} from "@uog/ui";
import type { FilterOption, SortState } from "@uog/ui";
import type {
  PaginatedResponse,
  Site,
  SiteListQuery,
  SiteStatus,
} from "@uog/types";

import {
  activateSite,
  archiveSite,
  listSites,
  listSiteDomains,
  suspendSite,
} from "@/app/sites/actions";
import { getOrganizationTree } from "@/app/organizations/actions";
import {
  runBulkLifecycle,
  summarizeBulkLifecycle,
} from "@/admin/bulk-lifecycle";
import { deserializeApiError, unwrap } from "@/organizations/contract";
import { DateCell, RowActions, RowMoreMenu, StatusChip, TitleCell } from "@/admin/list-table";
import { ownerInfoFor, relationLabel } from "@/sites/owner";
import { ViewPublicSite } from "@/sites/view-public-site";
import { ApiError } from "@uog/api-client";
import {
  draftFromQuery,
  draftToQuery,
  emptyDraft,
  orderingFromSort,
  parseListQuery,
  sortFromOrdering,
} from "@/sites/list-query";
import {
  SITE_STATUS_OPTIONS,
  siteStatusChip,
  siteStatusLabel,
} from "@/sites/validation";

type LifecycleAction = "activate" | "suspend" | "archive";

const PAGE_SIZE = 20;

function sameQuery(left: SiteListQuery, right: SiteListQuery): boolean {
  return (
    left.search === right.search &&
    left.code === right.code &&
    left.status === right.status &&
    left.organization_unit === right.organization_unit &&
    left.page === right.page &&
    left.ordering === right.ordering
  );
}

/** Next lifecycle steps per state, matching the backend transition rules. */
function availableActions(status: SiteStatus): LifecycleAction[] {
  switch (status) {
    case "DRAFT":
      return ["activate", "archive"];
    case "ACTIVE":
      return ["suspend", "archive"];
    case "SUSPENDED":
      return ["activate", "archive"];
    case "ARCHIVED":
      return [];
  }
}

const ACTION_LABELS: Record<LifecycleAction, string> = {
  activate: "Activate",
  suspend: "Suspend",
  archive: "Archive",
};

/** Primary hostname for a row; older API responses are read per Site. */
function PrimaryDomainCell({ siteId, primaryDomain }: { siteId: number; primaryDomain: Site["primary_domain"] }) {
  if (primaryDomain !== undefined) {
    return primaryDomain ? <PrimaryDomainLabel primary={primaryDomain} /> : <Typography variant="body2" color="text.secondary">No primary domain</Typography>;
  }
  return <LegacyPrimaryDomainCell siteId={siteId} />;
}

function LegacyPrimaryDomainCell({ siteId }: { siteId: number }) {
  const domains = useAsync(
    async () => unwrap(await listSiteDomains(siteId)),
    [siteId],
  );

  if (domains.loading) {
    return (
      <Typography variant="body2" color="text.disabled" aria-live="polite">
        …
      </Typography>
    );
  }
  if (domains.error) {
    return (
      <Tooltip title={domains.error.message}>
        <Typography variant="body2" color="text.disabled">
          Unavailable
        </Typography>
      </Tooltip>
    );
  }

  const results = domains.data?.results ?? [];
  const primary =
    results.find((domain) => domain.is_primary && domain.status === "ACTIVE") ??
    results.find((domain) => domain.is_primary);

  if (!primary) {
    return (
      <Typography variant="body2" color="text.secondary">
        No primary domain
      </Typography>
    );
  }

  return <PrimaryDomainLabel primary={primary} />;
}

function PrimaryDomainLabel({ primary }: { primary: NonNullable<Site["primary_domain"]> }) {
  return (
    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
      <Typography variant="body2" sx={{ fontFamily: "monospace" }}>
        {primary.hostname}
      </Typography>
      {primary.status !== "ACTIVE" ? (
        <Typography variant="caption" color="text.disabled">
          Inactive
        </Typography>
      ) : null}
    </Box>
  );
}

const CONFIRM_COPY: Record<
  LifecycleAction,
  { title: string; description: string }
> = {
  activate: {
    title: "Activate site?",
    description:
      "The site goes live on its domains. Its owning organization must be active.",
  },
  suspend: {
    title: "Suspend site?",
    description:
      "The site goes offline but keeps its content and settings. You can activate it again later.",
  },
  archive: {
    title: "Archive site?",
    description:
      "Archiving is final: the site can't be activated again. Its content is kept as history.",
  },
};

export function SitesList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [applied, setApplied] = useState<SiteListQuery>(() => {
    const { page: _page, ordering: _ordering, ...filters } = parseListQuery(searchParams);
    return filters;
  });
  const [page, setPage] = useState(() => parseListQuery(searchParams).page ?? 1);
  const [sort, setSort] = useState<SortState>(() =>
    sortFromOrdering(searchParams.get("ordering")),
  );
  const [draft, setDraft] = useState(() => draftFromQuery(parseListQuery(searchParams)));
  const urlQuery = searchParams.toString();

  // Keep back/forward navigation in sync with the controls and the query.
  useEffect(() => {
    const parsed = parseListQuery(new URLSearchParams(urlQuery));
    const { page: nextPage, ordering, ...filters } = parsed;
    setApplied((current) => (sameQuery(current, filters) ? current : filters));
    setPage((current) => (current === (nextPage ?? 1) ? current : nextPage ?? 1));
    const nextSort = sortFromOrdering(ordering);
    setSort((current) =>
      current.field === nextSort.field && current.direction === nextSort.direction
        ? current
        : nextSort,
    );
    const nextDraft = draftFromQuery(filters);
    setDraft((current) =>
      current.search === nextDraft.search &&
      current.code === nextDraft.code &&
      current.status === nextDraft.status &&
      current.organization_unit === nextDraft.organization_unit
        ? current
        : nextDraft,
    );
  }, [urlQuery]);

  const writeUrl = useCallback(
    (patch: Record<string, string | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === "") params.delete(key);
        else params.set(key, value);
      }
      const queryString = params.toString();
      router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  const query = useMemo<SiteListQuery>(
    () => ({ ...applied, page, ordering: orderingFromSort(sort) }),
    [applied, page, sort],
  );

  const sites = useAsync<PaginatedResponse<Site>>(
    async () => unwrap(await listSites(query)),
    [query],
    { isEmpty: (data) => data.count === 0 },
  );

  const [pending, setPending] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkError, setBulkError] = useState<ApiError | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    site: Site;
    action: LifecycleAction;
  } | null>(null);
  const [confirmError, setConfirmError] = useState<ApiError | null>(null);

  const applyFilters = useCallback(() => {
    const code = draft.code.trim();
    if (code && !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(code)) return;
    const next = draftToQuery(draft);
    setApplied(next);
    setPage(1);
    writeUrl({
      search: next.search,
      code: next.code,
      status: next.status,
      organization_unit:
        next.organization_unit === undefined
          ? undefined
          : String(next.organization_unit),
      page: undefined,
    });
  }, [draft, writeUrl]);

  const resetFilters = useCallback(() => {
    setDraft(emptyDraft());
    setApplied({});
    setPage(1);
    writeUrl({
      search: undefined,
      code: undefined,
      status: undefined,
      organization_unit: undefined,
      page: undefined,
    });
  }, [writeUrl]);

  const changePage = useCallback(
    (nextPage: number) => {
      setPage(nextPage);
      writeUrl({ page: nextPage > 1 ? String(nextPage) : undefined });
    },
    [writeUrl],
  );

  const changeSort = useCallback(
    (nextSort: SortState) => {
      setSort(nextSort);
      setPage(1);
      writeUrl({ ordering: orderingFromSort(nextSort), page: undefined });
    },
    [writeUrl],
  );

  const activeFilterCount = useMemo(
    () =>
      Object.values(applied).filter((value) => value !== undefined && value !== "").length,
    [applied],
  );
  const invalidCode = Boolean(
    draft.code.trim() && !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(draft.code.trim()),
  );

  // Owner choices for the filter, plus the full unit list the rows use to
  // label each site's owner organization. If the hierarchy read fails, rows
  // degrade to "Unit #id" with an unknown relation — never a guess.
  const ownerTree = useAsync(async () => unwrap(await getOrganizationTree()), []);
  const units = useMemo(() => ownerTree.data?.results ?? [], [ownerTree.data]);

  const ownerChoices = useMemo<FilterOption[]>(
    () =>
      units.map((unit) => ({
        value: String(unit.id),
        label: `${unit.code} — ${unit.name}`,
      })),
    [units],
  );

  const ownerOptions = useMemo<FilterOption[]>(() => {
    if (
      draft.organization_unit &&
      !ownerChoices.some((option) => option.value === draft.organization_unit)
    ) {
      return [...ownerChoices, { value: draft.organization_unit, label: `Unit #${draft.organization_unit}` }];
    }
    return ownerChoices;
  }, [draft.organization_unit, ownerChoices]);

  async function confirmLifecycle() {
    if (!confirmTarget) return;
    const { site, action } = confirmTarget;

    setPending(true);
    setConfirmError(null);
    try {
      const result =
        action === "activate"
          ? await activateSite(site.id)
          : action === "suspend"
            ? await suspendSite(site.id)
            : await archiveSite(site.id);

      if (!result.ok) {
        setConfirmError(deserializeApiError(result.error));
        return;
      }

      const pastTense: Record<LifecycleAction, string> = {
        activate: "activated",
        suspend: "suspended",
        archive: "archived",
      };
      toast.success(`${site.name} ${pastTense[action]}.`);
      setConfirmTarget(null);
      sites.reload();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const rows = sites.data?.results ?? [];
  const count = sites.data?.count ?? 0;
  const selectedSites = rows.filter((row) => selectedIds.has(row.id) && row.status !== "ARCHIVED");
  const canBulkDelete = selectedSites.length > 0;

  async function confirmBulkDelete() {
    if (!canBulkDelete) return;
    setPending(true);
    setBulkError(null);
    try {
      const summary = await runBulkLifecycle(selectedSites, {
        labelOf: (site) => `${site.code} — ${site.name}`,
        apply: (site) => archiveSite(site.id),
      });
      const message = summarizeBulkLifecycle(summary, "site");
      if (summary.failed.length === 0) toast.success(message);
      else if (summary.succeeded === 0) {
        setBulkError(new ApiError(`${message} ${summary.failed.map((item) => `${item.label}: ${item.message}`).join(" ")}`, 400));
        return;
      } else {
        toast.warning(message);
        setBulkError(new ApiError(summary.failed.map((item) => `${item.label}: ${item.message}`).join(" "), 400));
      }
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      sites.reload();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const columns = [
    {
      field: "name",
      header: "Site",
      sortable: true,
      wrap: true,
      minWidth: 220,
      render: (row: Site) => (
        <TitleCell
          title={row.name}
          href={`/sites/${row.id}`}
          secondary={<>
            <Box component="span" sx={{ fontFamily: "monospace" }}>{row.code}</Box>
            {row.short_name && row.short_name !== row.code ? <span>{row.short_name}</span> : null}
          </>}
        />
      ),
    },
    {
      field: "organization_unit",
      header: "Owner",
      wrap: true,
      minWidth: 180,
      render: (row: Site) => {
        const owner = ownerInfoFor(row, units);
        return (
          <Box sx={{ display: "grid", gap: 0.25, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {owner.name ?? `Unit #${owner.unitId}`}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {owner.code ? `${owner.code} · ` : ""}
              {owner.typeLabel ?? "Type unknown"}
              {" · "}
              <Box
                component="span"
                title={owner.relation === "child" && owner.rootName ? `Under ${owner.rootName}` : undefined}
                sx={{ color: owner.relation === "unknown" ? "warning.main" : undefined }}
              >
                {relationLabel(owner.relation)}
              </Box>
            </Typography>
          </Box>
        );
      },
    },
    {
      field: "primary_domain",
      header: "Primary domain",
      render: (row: Site) => <PrimaryDomainCell siteId={row.id} primaryDomain={row.primary_domain} />,
    },
    {
      field: "status",
      header: "Status",
      sortable: true,
      render: (row: Site) => {
        const chip = siteStatusChip(row.status);
        return <StatusChip label={chip.label} tone={chip.color} />;
      },
    },
    {
      field: "updated_at",
      header: "Updated",
      sortable: true,
      render: (row: Site) => <DateCell value={row.updated_at} />,
    },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
            px: { xs: 2, sm: 3 },
            py: 2,
          }}
        >
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Managed sites
            </Typography>
            <Typography variant="body2" color="text.secondary" aria-live="polite">
              {sites.loading
                ? "Loading sites…"
                : `${count} site${count === 1 ? "" : "s"} found`}
            </Typography>
          </Box>
          <Button
            component={Link}
            href="/sites/new"
            variant="contained"
            startIcon={<AddIcon />}
          >
            New site
          </Button>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 1.5, sm: 2.5 } }}>
          <FilterBar
            label="Site filters"
            activeCount={activeFilterCount}
            onApply={applyFilters}
            onReset={resetFilters}
            resetDisabled={sites.loading}
          >
            <TextFilter
              label="Search"
              value={draft.search ?? ""}
              onChange={(value) => setDraft((prev) => ({ ...prev, search: value }))}
              placeholder="Name or code"
              hint="Matches part of the name or code."
            />
            <TextFilter
              label="Code"
              value={draft.code}
              onChange={(value) => setDraft((prev) => ({ ...prev, code: value }))}
              placeholder="Exact site code"
              hint={
                invalidCode
                  ? "Use 1-64 letters, digits, underscores or hyphens; start with a letter."
                  : "The full code."
              }
              invalid={invalidCode}
            />
            <SelectFilter
              label="Status"
              value={draft.status ?? ""}
              options={[...SITE_STATUS_OPTIONS]}
              onChange={(value) => setDraft((prev) => ({ ...prev, status: value }))}
            />
            <SelectFilter
              label="Owner"
              value={draft.organization_unit}
              options={ownerOptions}
              onChange={(value) =>
                setDraft((prev) => ({ ...prev, organization_unit: value }))
              }
              allLabel="Any owner"
            />
          </FilterBar>
        </Box>
        {canBulkDelete ? (
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: 1, borderColor: "divider", display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", bgcolor: "action.hover" }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              {selectedSites.length} site{selectedSites.length === 1 ? "" : "s"} selected
            </Typography>
            <Button size="small" color="error" variant="contained" disabled={pending} onClick={() => { setBulkError(null); setBulkConfirmOpen(true); }}>
              Delete selected
            </Button>
            <Button size="small" disabled={pending} onClick={() => setSelectedIds(new Set())}>Clear selection</Button>
          </Box>
        ) : null}
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<Site>
            caption="Managed sites"
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            sort={sort}
            onSortChange={changeSort}
            selection={{
              selected: selectedIds,
              onChange: setSelectedIds,
              isRowSelectable: (row) => row.status !== "ARCHIVED",
              getCheckboxLabel: (row) => `Select ${row.name}`,
            }}
            loading={sites.loading}
            error={sites.error}
            onRetry={sites.reload}
            emptyState={
              activeFilterCount > 0 ? (
                <Box sx={{ py: 5, px: 3, textAlign: "center" }}>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    No sites match these filters
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    Adjust or reset the filters to see more results.
                  </Typography>
                  <Button onClick={resetFilters} sx={{ mt: 2 }} variant="outlined">
                    Reset filters
                  </Button>
                </Box>
              ) : undefined
            }
            renderActions={(row) => {
              const actions = availableActions(row.status);
              const openConfirm = (action: LifecycleAction) => {
                setConfirmError(null);
                setConfirmTarget({ site: row, action });
              };
              return (
                <RowActions
                  title={row.name}
                  primary={<>
                    <Button
                      component={Link}
                      href={`/sites/${row.id}/edit`}
                      size="small"
                      variant="outlined"
                      aria-label={`Edit ${row.name}`}
                      disabled={row.status === "ARCHIVED"}
                    >
                      Edit
                    </Button>
                    {actions.includes("activate") ? (
                      <Button size="small" variant="outlined" color="success" onClick={() => openConfirm("activate")}>
                        Activate
                      </Button>
                    ) : null}
                  </>}
                  secondary={<>
                    <ViewPublicSite siteName={row.name} siteStatus={row.status} primaryDomain={row.primary_domain} compact />
                    <RowMoreMenu
                      title={row.name}
                      actions={[
                        { key: "modules", label: "Modules", icon: <ViewModuleOutlinedIcon fontSize="small" />, onClick: () => router.push(`/sites/${row.id}/modules`) },
                        ...(actions.includes("suspend") ? [{ key: "suspend", label: "Suspend", icon: <PauseCircleOutlineIcon fontSize="small" />, onClick: () => openConfirm("suspend") }] : []),
                        ...(actions.includes("archive") ? [{ key: "archive", label: "Archive", icon: <ArchiveOutlinedIcon fontSize="small" />, color: "error" as const, onClick: () => openConfirm("archive") }] : []),
                      ]}
                    />
                  </>}
                />
              );
            }}
          />
        </Box>
        {count > 0 ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: { xs: 1, sm: 2 } }}>
            <Pagination
              page={page}
              count={count}
              pageSize={PAGE_SIZE}
              onPageChange={changePage}
              label="Sites pagination"
              disabled={sites.loading}
            />
          </Box>
        ) : null}
      </Paper>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={confirmTarget ? CONFIRM_COPY[confirmTarget.action].title : ""}
        description={
          confirmTarget ? CONFIRM_COPY[confirmTarget.action].description : ""
        }
        confirmColor={confirmTarget?.action === "archive" ? "error" : "primary"}
        confirmLabel={
          confirmTarget ? ACTION_LABELS[confirmTarget.action] : "Confirm"
        }
        pending={pending}
        error={confirmError}
        onConfirm={confirmLifecycle}
        onCancel={() => {
          if (!pending) {
            setConfirmTarget(null);
            setConfirmError(null);
          }
        }}
      >
        {confirmTarget ? (
          <Typography variant="body2" sx={{ fontFamily: "monospace" }}>
            {confirmTarget.site.code} — {confirmTarget.site.name} ·{" "}
            {siteStatusLabel(confirmTarget.site.status)}
          </Typography>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={bulkConfirmOpen}
        title="Delete selected sites?"
        description="Each selected site is archived: it goes offline permanently and its content is kept as history."
        confirmColor="error"
        confirmLabel="Delete selected"
        pending={pending}
        error={bulkError}
        onConfirm={confirmBulkDelete}
        onCancel={() => {
          if (!pending) {
            setBulkConfirmOpen(false);
            setBulkError(null);
          }
        }}
      >
        <Box component="ul" sx={{ m: 0, pl: 2 }}>
          {selectedSites.map((site) => (
            <Typography key={site.id} component="li" variant="body2" sx={{ fontFamily: "monospace" }}>
              {site.code} — {site.name}
            </Typography>
          ))}
        </Box>
      </ConfirmDialog>
    </Box>
  );
}
