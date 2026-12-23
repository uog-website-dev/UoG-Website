"use client";

/**
 * Organizations list: filters, pagination and the lifecycle actions.
 * Filters, page and sort live in the URL. The lifecycle only moves forward
 * (Active → Inactive → Archived); each change is confirmed and sent with a
 * fresh ETag. The root organization can't be deactivated.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import AccountTreeRoundedIcon from "@mui/icons-material/AccountTreeRounded";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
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
  Organization,
  OrganizationListQuery,
  OrganizationStatus,
  PaginatedResponse,
} from "@uog/types";

import {
  archiveOrganization,
  deactivateOrganization,
  getOrganization,
  getOrganizationTree,
  listOrganizations,
} from "@/app/organizations/actions";
import {
  runBulkLifecycle,
  summarizeBulkLifecycle,
} from "@/admin/bulk-lifecycle";
import { deserializeApiError, unwrap } from "@/organizations/contract";
import {
  draftFromQuery,
  draftToQuery,
  emptyDraft,
  orderingFromSort,
  parseListQuery,
  sortFromOrdering,
} from "@/organizations/list-query";
import { ApiError } from "@uog/api-client";
import { DateCell, RowActions, RowMoreMenu, StatusChip, TitleCell } from "@/admin/list-table";
import {
  ORGANIZATION_STATUS_OPTIONS,
  ORGANIZATION_TYPE_OPTIONS,
  organizationTypeLabel,
} from "@/organizations/validation";

type LifecycleAction = "deactivate" | "archive";

const PAGE_SIZE = 20;

function sameQuery(
  left: OrganizationListQuery,
  right: OrganizationListQuery,
): boolean {
  return (
    left.search === right.search &&
    left.name === right.name &&
    left.code === right.code &&
    left.type === right.type &&
    left.status === right.status &&
    left.parent === right.parent &&
    left.page === right.page &&
    left.ordering === right.ordering
  );
}

function statusChip(status: OrganizationStatus) {
  switch (status) {
    case "ACTIVE":
      return { color: "success" as const, label: "Active" };
    case "INACTIVE":
      return { color: "warning" as const, label: "Inactive" };
    case "ARCHIVED":
      return { color: "default" as const, label: "Archived" };
  }
}

export function OrganizationsList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const toast = useToast();

  // The URL is the shareable record of what is being viewed: hydrate from it
  // on first render, keep the applied state locally, and write every change
  // back so copy/paste, reload and back/forward all behave predictably.
  const [applied, setApplied] = useState<OrganizationListQuery>(() => {
    const { page: _page, ordering: _ordering, ...filters } = parseListQuery(searchParams);
    return filters;
  });
  const [page, setPage] = useState(() => parseListQuery(searchParams).page ?? 1);
  const [sort, setSort] = useState<SortState>(() =>
    sortFromOrdering(searchParams.get("ordering")),
  );
  // Draft filter values, applied only on Apply/Reset so the backend is not
  // queried per keystroke.
  const [draft, setDraft] = useState(() => draftFromQuery(parseListQuery(searchParams)));
  const urlQuery = searchParams.toString();

  // Keep browser back/forward navigation in sync with the controls and the
  // server query, not just the initial page load.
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
      current.name === nextDraft.name &&
      current.code === nextDraft.code &&
      current.type === nextDraft.type &&
      current.status === nextDraft.status &&
      current.parent === nextDraft.parent
        ? current
        : nextDraft,
    );
  }, [urlQuery]);

  /** Write the current view state into the URL (undefined deletes a key). */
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

  const query = useMemo<OrganizationListQuery>(
    () => ({
      ...applied,
      page,
      ordering: orderingFromSort(sort),
    }),
    [applied, page, sort],
  );

  const organizations = useAsync<PaginatedResponse<Organization>>(
    async () => unwrap(await listOrganizations(query)),
    [query],
    { isEmpty: (data) => data.count === 0 },
  );

  const [pending, setPending] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkError, setBulkError] = useState<ApiError | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    organization: Organization;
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
      name: next.name,
      code: next.code,
      type: next.type,
      status: next.status,
      parent: next.parent === undefined ? undefined : String(next.parent),
      page: undefined, // applying filters returns to the first page
    });
  }, [draft, writeUrl]);

  const resetFilters = useCallback(() => {
    setDraft(emptyDraft());
    setApplied({});
    setPage(1);
    writeUrl({
      search: undefined,
      name: undefined,
      code: undefined,
      type: undefined,
      status: undefined,
      parent: undefined,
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
      Object.values(applied).filter(
        (value) => value !== undefined && value !== "",
      ).length,
    [applied],
  );
  const invalidCode = Boolean(
    draft.code.trim() && !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(draft.code.trim()),
  );

  // Parent choices for the filter: the literal roots filter is always
  // available, and unit choices come from the flat hierarchy read. If that
  // read fails, only the roots filter degrades — the URL can still carry a
  // parent id, and the backend validates it either way.
  const parentTree = useAsync(async () => unwrap(await getOrganizationTree()), []);
  const unitById = useMemo(
    () => new Map((parentTree.data?.results ?? []).map((unit) => [unit.id, unit])),
    [parentTree.data],
  );
  const parentChoices = useMemo<FilterOption[]>(() => [
    { value: "null", label: "Top level only" },
    ...(parentTree.data?.results ?? []).map((unit) => ({
      value: String(unit.id), label: `${unit.code} — ${unit.name}`,
    })),
  ], [parentTree.data]);

  // A shared URL may name a parent the tree no longer (or yet) contains; keep
  // it selectable rather than showing a blank option.
  const parentOptions = useMemo<FilterOption[]>(() => {
    if (draft.parent && !parentChoices.some((option) => option.value === draft.parent)) {
      return [...parentChoices, { value: draft.parent, label: `Unit #${draft.parent}` }];
    }
    return parentChoices;
  }, [draft.parent, parentChoices]);

  /** The next lifecycle step for a row; the root and archived units have none. */
  function availableAction(org: Organization): LifecycleAction | null {
    if (org.parent === null) return null; // root is protected
    if (org.status === "ACTIVE") return "deactivate";
    if (org.status === "INACTIVE") return "archive";
    return null; // archived is terminal
  }

  async function confirmLifecycle() {
    if (!confirmTarget) return;
    const { organization, action } = confirmTarget;

    setPending(true);
    setConfirmError(null);
    try {
      // List rows carry no ETag, so read the current one before writing.
      const detail = await getOrganization(organization.id);
      if (!detail.ok) {
        setConfirmError(deserializeApiError(detail.error));
        return;
      }
      const etag = detail.data.etag;
      if (!etag) {
        setConfirmError(
          deserializeApiError({
            status: 428,
            code: "precondition_required",
            message:
              "This organization can't be changed right now. Reload the page and try again.",
            details: null,
            requestId: detail.data.requestId,
          }),
        );
        return;
      }

      const result =
        action === "deactivate"
          ? await deactivateOrganization(organization.id, etag)
          : await archiveOrganization(organization.id, etag);

      if (!result.ok) {
        setConfirmError(deserializeApiError(result.error));
        return;
      }

      toast.success(
        action === "deactivate"
          ? `${organization.name} deactivated.`
          : `${organization.name} archived.`,
      );
      setConfirmTarget(null);
      organizations.reload();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const rows = organizations.data?.results ?? [];
  const selectedOrganizations = rows.filter((row) => selectedIds.has(row.id) && row.parent !== null && row.status !== "ARCHIVED");
  const canBulkDelete = selectedOrganizations.length > 0;

  async function confirmBulkDelete() {
    if (!canBulkDelete) return;
    setPending(true);
    setBulkError(null);
    try {
      const summary = await runBulkLifecycle(selectedOrganizations, {
        labelOf: (organization) => `${organization.code} — ${organization.name}`,
        apply: async (organization) => {
          const detail = await getOrganization(organization.id);
          if (!detail.ok) return detail;
          const etag = detail.data.etag;
          if (!etag) {
            return {
              ok: false as const,
              error: {
                status: 428,
                code: "precondition_required",
                message: "This organization can't be changed right now. Reload the page and try again.",
                details: null,
                requestId: detail.data.requestId,
              },
            };
          }
          return organization.status === "ACTIVE"
            ? deactivateOrganization(organization.id, etag)
            : archiveOrganization(organization.id, etag);
        },
      });
      const message = summarizeBulkLifecycle(summary, "organization");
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
      organizations.reload();
      router.refresh();
    } finally {
      setPending(false);
    }
  }
  const count = organizations.data?.count ?? 0;

  const columns = [
    {
      field: "name",
      header: "Organization",
      sortable: true,
      wrap: true,
      minWidth: 220,
      render: (row: Organization) => (
        <TitleCell
          title={row.name}
          href={`/organizations/${row.id}`}
          secondary={<>
            <Box component="span" sx={{ fontFamily: "monospace" }}>{row.code}</Box>
            {row.short_name && row.short_name !== row.code ? <span>{row.short_name}</span> : null}
          </>}
        />
      ),
    },
    {
      field: "organization_type",
      header: "Type",
      render: (row: Organization) => (
        <Typography variant="body2">{organizationTypeLabel(row.organization_type)}</Typography>
      ),
    },
    {
      field: "parent",
      header: "Parent",
      wrap: true,
      render: (row: Organization) => {
        if (row.parent === null) {
          return <Typography variant="body2" color="text.secondary">Top level</Typography>;
        }
        const parent = unitById.get(row.parent);
        return parent ? (
          <Typography component={Link} href={`/organizations/${parent.id}`} variant="body2" sx={{ color: "text.primary", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
            {parent.name}
          </Typography>
        ) : (
          <Typography variant="body2" color="text.secondary">Unit #{row.parent}</Typography>
        );
      },
    },
    {
      field: "status",
      header: "Status",
      render: (row: Organization) => {
        const chip = statusChip(row.status);
        return <StatusChip label={chip.label} tone={chip.color} />;
      },
    },
    {
      field: "updated_at",
      header: "Updated",
      sortable: true,
      render: (row: Organization) => <DateCell value={row.updated_at} />,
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
              Organization directory
            </Typography>
            <Typography variant="body2" color="text.secondary" aria-live="polite">
              {organizations.loading
                ? "Loading organizations…"
                : `${count} organization${count === 1 ? "" : "s"} found`}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button
              component={Link}
              href="/organizations/hierarchy"
              variant="outlined"
              startIcon={<AccountTreeRoundedIcon />}
            >
              Hierarchy
            </Button>
            <Button
              component={Link}
              href="/organizations/new"
              variant="contained"
              startIcon={<AddIcon />}
            >
              New organization
            </Button>
          </Box>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 1.5, sm: 2.5 } }}>
          <FilterBar
            label="Organization filters"
            activeCount={activeFilterCount}
            onApply={applyFilters}
            onReset={resetFilters}
            resetDisabled={organizations.loading}
          >
            <TextFilter
              label="Search"
              value={draft.search ?? ""}
              onChange={(value) => setDraft((prev) => ({ ...prev, search: value }))}
              placeholder="Name or code"
              hint="Matches part of the name or code."
            />
            <TextFilter
              label="Name"
              value={draft.name}
              onChange={(value) => setDraft((prev) => ({ ...prev, name: value }))}
              placeholder="Organization name"
              hint="Part of the name."
            />
            <TextFilter
              label="Code"
              value={draft.code}
              onChange={(value) => setDraft((prev) => ({ ...prev, code: value }))}
              placeholder="Exact organization code"
              hint={
                invalidCode
                  ? "Use 1-64 letters, digits, underscores or hyphens; start with a letter."
                  : "The full code."
              }
              invalid={invalidCode}
            />
            <SelectFilter
              label="Type"
              value={draft.type ?? ""}
              options={[...ORGANIZATION_TYPE_OPTIONS]}
              onChange={(value) => setDraft((prev) => ({ ...prev, type: value }))}
            />
            <SelectFilter
              label="Status"
              value={draft.status ?? ""}
              options={[...ORGANIZATION_STATUS_OPTIONS]}
              onChange={(value) => setDraft((prev) => ({ ...prev, status: value }))}
            />
            <SelectFilter
              label="Parent"
              value={draft.parent}
              options={parentOptions}
              onChange={(value) => setDraft((prev) => ({ ...prev, parent: value }))}
              allLabel="Any parent"
            />
          </FilterBar>
        </Box>
        {canBulkDelete ? (
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: 1, borderColor: "divider", display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", bgcolor: "action.hover" }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              {selectedOrganizations.length} organization{selectedOrganizations.length === 1 ? "" : "s"} selected
            </Typography>
            <Button size="small" color="error" variant="contained" disabled={pending} onClick={() => { setBulkError(null); setBulkConfirmOpen(true); }}>
              Delete selected
            </Button>
            <Button size="small" disabled={pending} onClick={() => setSelectedIds(new Set())}>Clear selection</Button>
          </Box>
        ) : null}
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<Organization>
            caption="Organization units"
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            sort={sort}
            onSortChange={changeSort}
            selection={{
              selected: selectedIds,
              onChange: setSelectedIds,
              isRowSelectable: (row) => row.parent !== null && row.status !== "ARCHIVED",
              getCheckboxLabel: (row) => `Select ${row.name}`,
            }}
            loading={organizations.loading}
            error={organizations.error}
            onRetry={organizations.reload}
            emptyState={
              activeFilterCount > 0 ? (
                <Box sx={{ py: 5, px: 3, textAlign: "center" }}>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    No organizations match these filters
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
              const action = availableAction(row);
              return (
                <RowActions
                  title={row.name}
                  primary={
                    <Button
                      component={Link}
                      href={`/organizations/${row.id}/edit`}
                      size="small"
                      variant="outlined"
                      aria-label={`Edit ${row.name}`}
                    >
                      Edit
                    </Button>
                  }
                  secondary={
                    <RowMoreMenu
                      title={row.name}
                      actions={action ? [{
                        key: action,
                        label: action === "deactivate" ? "Deactivate" : "Archive",
                        icon: action === "deactivate" ? <PauseCircleOutlineIcon fontSize="small" /> : <ArchiveOutlinedIcon fontSize="small" />,
                        color: action === "archive" ? "error" as const : undefined,
                        onClick: () => {
                          setConfirmError(null);
                          setConfirmTarget({ organization: row, action });
                        },
                      }] : []}
                    />
                  }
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
              label="Organizations pagination"
              disabled={organizations.loading}
            />
          </Box>
        ) : null}
      </Paper>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget?.action === "deactivate"
            ? "Deactivate organization?"
            : "Archive organization?"
        }
        description={
          confirmTarget?.action === "deactivate"
            ? "The organization becomes inactive and can't be chosen as a parent. Deactivate its active sub-organizations first."
            : "Archiving is final. The organization can't be moved, changed or reactivated."
        }
        confirmColor={confirmTarget?.action === "archive" ? "error" : "primary"}
        confirmLabel={
          confirmTarget?.action === "deactivate" ? "Deactivate" : "Archive"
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
            {confirmTarget.organization.code} — {confirmTarget.organization.name}
          </Typography>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={bulkConfirmOpen}
        title="Delete selected organizations?"
        description="Active organizations are deactivated and inactive ones are archived. The top-level organization is never changed."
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
          {selectedOrganizations.map((organization) => (
            <Typography key={organization.id} component="li" variant="body2" sx={{ fontFamily: "monospace" }}>
              {organization.code} — {organization.name} · {statusChip(organization.status).label}
            </Typography>
          ))}
        </Box>
      </ConfirmDialog>
    </Box>
  );
}
