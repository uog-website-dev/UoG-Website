"use client";

/**
 * Domains: every hostname registered across all Sites, with its Site,
 * organization, type and status. A domain record routes traffic; it does not
 * set up DNS or TLS.
 */
import { useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import OpenInBrowserOutlinedIcon from "@mui/icons-material/OpenInBrowserOutlined";
import {
  DataTable,
  FilterBar,
  Pagination,
  SelectFilter,
  TextFilter,
  useAsync,
} from "@uog/ui";
import type { SortState, TableColumn } from "@uog/ui";
import { DOMAINS_PAGE_SIZE } from "@uog/api-client";
import type {
  DomainRecord,
  PaginatedResponse,
  Site,
  SiteDomainStatus,
} from "@uog/types";

import {
  listAllDomains,
  listAllSites,
  listSiteDomains,
} from "@/app/sites/actions";
import { getOrganizationTree } from "@/app/organizations/actions";
import { unwrap } from "@/organizations/contract";
import { DomainFormDialog } from "@/domains/domain-form-dialog";
import { siteStatusChip } from "@/sites/validation";
import { RowActions, RowIconAction, StatusChip, TitleCell } from "@/admin/list-table";

interface DomainFilters {
  search: string;
  /** Select value: "" = every site. */
  site: string;
  /** Select value: "" | "primary" | "alias". */
  type: string;
  /** Select value: "" | SiteDomainStatus. */
  status: string;
}

const EMPTY_FILTERS: DomainFilters = { search: "", site: "", type: "", status: "" };

const TYPE_OPTIONS = [
  { value: "primary", label: "Primary" },
  { value: "alias", label: "Alias" },
];

const STATUS_OPTIONS = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
];

function domainStatusChip(status: SiteDomainStatus): {
  color: "success" | "default";
  label: string;
} {
  return status === "ACTIVE"
    ? { color: "success", label: "Active" }
    : { color: "default", label: "Inactive" };
}

export function DomainsList() {
  const [filters, setFilters] = useState<DomainFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<DomainFilters>(EMPTY_FILTERS);
  const [ordering, setOrdering] = useState<SortState | null>({
    field: "hostname",
    direction: "asc",
  });
  const [page, setPage] = useState(1);

  // Add/edit dialog: `record` null means "add".
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DomainRecord | null>(null);

  const domains = useAsync<PaginatedResponse<DomainRecord>>(
    async () =>
      unwrap(
        await listAllDomains({
          ...(filters.search ? { search: filters.search } : {}),
          ...(filters.site ? { site: Number(filters.site) } : {}),
          ...(filters.type
            ? { is_primary: filters.type === "primary" }
            : {}),
          ...(filters.status
            ? { status: filters.status as SiteDomainStatus }
            : {}),
          ...(ordering
            ? {
                ordering:
                  ordering.direction === "desc"
                    ? `-${ordering.field}`
                    : ordering.field,
              }
            : {}),
          page,
        }),
      ),
    [
      filters.search,
      filters.site,
      filters.type,
      filters.status,
      ordering?.field,
      ordering?.direction,
      page,
    ],
  );

  // Site filter options and organization labels come from their own reads;
  // a failure degrades to ids instead of guessing names.
  const sitesState = useAsync<Site[]>(
    async () => unwrap(await listAllSites()),
    [],
  );
  const orgsState = useAsync<{ results: { id: number; code: string; name: string }[] }>(
    async () => unwrap(await getOrganizationTree()),
    [],
  );

  const activeCount =
    (filters.search ? 1 : 0) +
    (filters.site ? 1 : 0) +
    (filters.type ? 1 : 0) +
    (filters.status ? 1 : 0);
  const filtered = activeCount > 0;

  const siteOptions = (sitesState.data ?? []).map((site) => ({
    value: String(site.id),
    label: `${site.code} — ${site.name}`,
  }));

  const orgById = new Map(
    (orgsState.data?.results ?? []).map((unit) => [unit.id, unit]),
  );

  const columns: TableColumn<DomainRecord>[] = [
    {
      field: "hostname",
      header: "Hostname",
      sortable: true,
      wrap: true,
      minWidth: 220,
      render: (row) => (
        <TitleCell title={row.hostname} />
      ),
    },
    {
      field: "site",
      header: "Site",
      sortable: true,
      wrap: true,
      render: (row) => (
        <TitleCell
          title={row.site_name}
          href={`/sites/${row.site}`}
          secondary={<Box component="span" sx={{ fontFamily: "monospace" }}>{row.site_code}</Box>}
        />
      ),
    },
    {
      field: "organization",
      header: "Organization",
      sortable: true,
      wrap: true,
      render: (row) => {
        const unit = orgById.get(row.organization_unit);
        return (
          <Typography variant="body2">
            {unit ? unit.name : `Unit #${row.organization_unit}`}
          </Typography>
        );
      },
    },
    {
      field: "type",
      header: "Type",
      sortable: true,
      render: (row) => (
        <Typography variant="body2">{row.is_primary ? "Primary" : "Alias"}</Typography>
      ),
    },
    {
      field: "status",
      header: "Status",
      sortable: true,
      render: (row) => {
        const chip = domainStatusChip(row.status);
        return <StatusChip label={chip.label} tone={chip.color} />;
      },
    },
    {
      field: "site_status",
      header: "Site status",
      sortable: true,
      render: (row) => {
        const chip = siteStatusChip(row.site_status);
        return <StatusChip label={chip.label} tone={chip.color} />;
      },
    },
  ];

  const renderActions = (row: DomainRecord) => (
    <RowActions
      title={row.hostname}
      primary={
        <Button
          size="small"
          variant="outlined"
          onClick={() => {
            setEditing(row);
            setDialogOpen(true);
          }}
          aria-label={`Edit ${row.hostname}`}
        >
          Edit
        </Button>
      }
      secondary={
        <RowIconAction
          label={`Open site ${row.site_name}`}
          tooltip="Open site details"
          icon={<OpenInBrowserOutlinedIcon fontSize="small" />}
          href={`/sites/${row.site}`}
          sameTab
        />
      }
    />
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          sx={{
            px: { xs: 2, sm: 3 },
            py: 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 1.5,
          }}
        >
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Domains
            </Typography>
            <Typography variant="body2" color="text.secondary" aria-live="polite">
              {domains.data
                ? `${domains.data.count} domain${domains.data.count === 1 ? "" : "s"} found`
                : "Loading domains…"}
            </Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            disabled={sitesState.error !== null}
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            Add domain
          </Button>
        </Box>
        {orgsState.error || sitesState.error ? (
          <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5 }}>
            <Typography variant="caption" color="warning.main">
              {sitesState.error
                ? "The site list couldn't be loaded, so the Site filter may be incomplete."
                : "Organization names couldn't be loaded."}
            </Typography>
          </Box>
        ) : null}
        <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 1.5, sm: 2.5 } }}>
          <FilterBar
            label="Domain filters"
            activeCount={activeCount}
            resetDisabled={domains.loading}
            onApply={() => {
              setFilters({ ...draft });
              setPage(1);
            }}
            onReset={() => {
              setDraft(EMPTY_FILTERS);
              setFilters(EMPTY_FILTERS);
              setPage(1);
            }}
          >
            <TextFilter
              label="Search"
              value={draft.search}
              onChange={(value) =>
                setDraft((previous) => ({ ...previous, search: value }))
              }
              placeholder="uog.edu.et"
              hint="Hostname or site name."
            />
            <SelectFilter
              label="Site"
              value={draft.site}
              options={siteOptions}
              onChange={(value) =>
                setDraft((previous) => ({ ...previous, site: value }))
              }
              includeAll
              allLabel="All sites"
            />
            <SelectFilter
              label="Type"
              value={draft.type}
              options={TYPE_OPTIONS}
              onChange={(value) =>
                setDraft((previous) => ({ ...previous, type: value }))
              }
              includeAll
              allLabel="All types"
            />
            <SelectFilter
              label="Status"
              value={draft.status}
              options={STATUS_OPTIONS}
              onChange={(value) =>
                setDraft((previous) => ({ ...previous, status: value }))
              }
              includeAll
              allLabel="All statuses"
            />
          </FilterBar>
        </Box>

        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
        <DataTable
          caption="Configured domains"
          columns={columns}
          rows={domains.data?.results ?? []}
          getRowKey={(row) => row.id}
          renderActions={renderActions}
          loading={domains.loading}
          error={domains.error}
          onRetry={() => domains.reload()}
          sort={ordering}
          onSortChange={(next) => {
            setOrdering(next);
            setPage(1);
          }}
          emptyState={
            <Box
              sx={{
                display: "grid",
                justifyItems: "center",
                gap: 1.5,
                py: 6,
                px: 3,
                textAlign: "center",
              }}
            >
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                {filtered
                  ? "No domains match these filters"
                  : "No domains yet"}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {filtered
                  ? "Clear the filters to see every domain."
                  : "Add a domain to make a Site reachable at its own address."}
              </Typography>
              {filtered ? (
                <Button
                  variant="outlined"
                  onClick={() => {
                    setDraft(EMPTY_FILTERS);
                    setFilters(EMPTY_FILTERS);
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </Box>
          }
        />
        </Box>

        {domains.data && domains.data.count > (domains.data.results?.length ?? 0) ? (
          <Pagination
            page={page}
            count={domains.data.count}
            pageSize={DOMAINS_PAGE_SIZE}
            onPageChange={(next) => setPage(next)}
            label="Domains pagination"
          />
        ) : null}
      </Paper>

      <DomainFormDialog
        open={dialogOpen}
        record={editing}
        sites={sitesState.data ?? []}
        onClose={() => setDialogOpen(false)}
        onSaved={() => {
          domains.reload();
        }}
      />
    </Box>
  );
}
