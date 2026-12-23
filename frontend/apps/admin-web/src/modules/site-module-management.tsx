"use client";

/**
 * Site modules: one row per Site, one switch per module.
 *
 * Flipping a switch changes that module on that Site. To change many Sites
 * at once, select rows (or every Site matching the filters), pick a module
 * and turn it on or off. Every change is checked by the backend first and
 * shown for confirmation, so dependencies and blocked Sites are never a
 * surprise.
 */
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { ApiErrorState, EmptyState, FilterBar, Pagination, SelectFilter, TextFilter, useAsync, useToast } from "@uog/ui";
import { SITES_PAGE_SIZE } from "@uog/api-client";
import type { OrganizationHierarchy, PaginatedResponse } from "@uog/types";

import { listSiteModuleActivation } from "@/app/modules/actions";
import { getOrganizationTree } from "@/app/organizations/actions";
import { StatusChip, TitleCell } from "@/admin/list-table";
import { BulkOperationDialog } from "@/modules/bulk-operation-dialog";
import {
  SITE_STATUS_OPTIONS,
  cleanFilters,
  hasFilters,
  organizationOptions,
} from "@/modules/bulk-contract";
import type {
  ApplyResult,
  ModuleAction,
  ModuleActivationSummary,
  OperationScope,
  SiteActivationRow,
  SiteFilters,
} from "@/modules/bulk-contract";
import { unwrap } from "@/organizations/contract";
import { siteStatusChip } from "@/sites/validation";

interface Draft {
  search: string;
  status: string;
  organization: string;
  include_descendants: boolean;
}

const EMPTY_DRAFT: Draft = { search: "", status: "", organization: "", include_descendants: false };

function filtersFrom(draft: Draft): SiteFilters {
  return cleanFilters({
    search: draft.search,
    status: (draft.status || undefined) as SiteFilters["status"],
    organization: draft.organization ? Number(draft.organization) : undefined,
    include_descendants: draft.include_descendants,
  });
}

function sitesLabel(count: number): string {
  return `${count} ${count === 1 ? "site" : "sites"}`;
}

interface PendingChange {
  action: ModuleAction;
  modules: string[];
  scope: OperationScope;
  scopeLabel: string;
}

export function SiteModuleManagement({
  modules,
  onApplied,
  onShowHistory,
}: {
  modules: ModuleActivationSummary[];
  onApplied: (result: ApplyResult) => void;
  onShowHistory: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<SiteFilters>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<number, SiteActivationRow>>(new Map());
  const [allMatching, setAllMatching] = useState(false);
  const [bulkModule, setBulkModule] = useState("");
  const [pending, setPending] = useState<PendingChange | null>(null);

  const matrix = useAsync<PaginatedResponse<SiteActivationRow>>(
    async () => unwrap(await listSiteModuleActivation({ ...applied, page })),
    [JSON.stringify(applied), page],
  );
  const organizations = useAsync<OrganizationHierarchy>(async () => unwrap(await getOrganizationTree()), []);
  const orgOptions = useMemo(() => organizationOptions(organizations.data?.results ?? []), [organizations.data]);

  const rows = matrix.data?.results ?? [];
  const total = matrix.data?.count ?? 0;
  const visibleModules = modules.filter((module) => module.status !== "PLANNED");
  const filtersActive = hasFilters(applied);
  const pageSelected = rows.filter((row) => selected.has(row.id)).length;
  const allPageSelected = rows.length > 0 && pageSelected === rows.length;
  const selectionCount = allMatching ? total : selected.size;

  const clearSelection = () => {
    setSelected(new Map());
    setAllMatching(false);
  };

  const applyFilters = (next: SiteFilters) => {
    setApplied(next);
    setPage(1);
    clearSelection();
  };

  const toggle = (row: SiteActivationRow) => {
    setAllMatching(false);
    setSelected((previous) => {
      const next = new Map(previous);
      if (next.has(row.id)) next.delete(row.id);
      else next.set(row.id, row);
      return next;
    });
  };

  const togglePage = () => {
    setAllMatching(false);
    setSelected((previous) => {
      const next = new Map(previous);
      if (allPageSelected) rows.forEach((row) => next.delete(row.id));
      else rows.forEach((row) => next.set(row.id, row));
      return next;
    });
  };

  /** One switch: one module on one Site. */
  const flip = (row: SiteActivationRow, module: ModuleActivationSummary, on: boolean) => {
    setPending({
      action: on ? "ENABLE" : "DISABLE",
      modules: [module.code],
      scope: { type: "SITE", site_ids: [row.id] },
      scopeLabel: row.name,
    });
  };

  /** The selection bar: one module on every selected (or matching) Site. */
  const bulkChange = (action: ModuleAction) => {
    if (!bulkModule || selectionCount === 0) return;
    let scope: OperationScope;
    let scopeLabel: string;
    if (allMatching) {
      scope = filtersActive ? { type: "FILTER", filters: applied } : { type: "ALL" };
      scopeLabel = filtersActive ? `All ${sitesLabel(total)} matching the filters` : "All sites";
    } else {
      const ids = [...selected.keys()].sort((a, b) => a - b);
      scope = ids.length === 1 ? { type: "SITE", site_ids: ids } : { type: "SELECTED", site_ids: ids };
      scopeLabel = ids.length === 1 ? selected.get(ids[0])?.name ?? "1 site" : `${ids.length} selected sites`;
    }
    setPending({ action, modules: [bulkModule], scope, scopeLabel });
  };

  const moduleName = (code: string) => visibleModules.find((module) => module.code === code)?.name ?? code;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
            Modules on each site
          </Typography>
          <Typography variant="body2" color="text.secondary" aria-live="polite">
            {matrix.loading ? "Loading sites…" : `${sitesLabel(total)} found. Use a switch to turn a module on or off.`}
          </Typography>
        </Box>

        <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 1.5, sm: 2.5 } }}>
          <FilterBar
            label="Site filters"
            activeCount={Object.keys(applied).length}
            resetDisabled={matrix.loading}
            onApply={() => applyFilters(filtersFrom(draft))}
            onReset={() => {
              setDraft(EMPTY_DRAFT);
              applyFilters({});
            }}
          >
            <TextFilter
              label="Site"
              value={draft.search}
              onChange={(value) => setDraft((previous) => ({ ...previous, search: value }))}
              placeholder="Name or code"
            />
            <SelectFilter
              label="Organization"
              value={draft.organization}
              options={orgOptions.map((option) => ({ value: String(option.value), label: `${"\u2003".repeat(option.depth)}${option.label}` }))}
              onChange={(value) => setDraft((previous) => ({ ...previous, organization: value, include_descendants: value ? previous.include_descendants : false }))}
              allLabel="Any"
            />
            <FormControlLabel
              control={
                <Switch
                  checked={draft.include_descendants}
                  disabled={!draft.organization}
                  onChange={(event) => setDraft((previous) => ({ ...previous, include_descendants: event.target.checked }))}
                />
              }
              label="Include sub-organizations"
            />
            <SelectFilter
              label="Site status"
              value={draft.status}
              options={SITE_STATUS_OPTIONS}
              onChange={(value) => setDraft((previous) => ({ ...previous, status: value }))}
              allLabel="Any"
            />
          </FilterBar>
        </Box>

        {selectionCount > 0 ? (
          <Box
            component="section"
            aria-label="Change selected sites"
            sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: 1, borderColor: "divider", display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", bgcolor: "action.hover" }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {allMatching
                ? `All ${sitesLabel(total)} ${filtersActive ? "matching the filters" : ""} selected`.replace("  ", " ")
                : `${sitesLabel(selected.size)} selected`}
            </Typography>
            {!allMatching && allPageSelected && total > rows.length ? (
              <Link component="button" type="button" variant="body2" onClick={() => setAllMatching(true)}>
                Select all {sitesLabel(total)}{filtersActive ? " matching the filters" : ""}
              </Link>
            ) : null}
            <Box sx={{ flex: 1 }} />
            <TextField
              select
              size="small"
              label="Module"
              value={bulkModule}
              onChange={(event) => setBulkModule(event.target.value)}
              sx={{ minWidth: 200 }}
            >
              {visibleModules.map((module) => (
                <MenuItem key={module.code} value={module.code}>{module.name}</MenuItem>
              ))}
            </TextField>
            <Button variant="contained" disabled={!bulkModule} onClick={() => bulkChange("ENABLE")}>
              Turn on
            </Button>
            <Button variant="outlined" color="warning" disabled={!bulkModule} onClick={() => bulkChange("DISABLE")}>
              Turn off
            </Button>
            <Button onClick={clearSelection}>Clear selection</Button>
          </Box>
        ) : null}

        <Box sx={{ borderTop: 1, borderColor: "divider" }}>
          {matrix.error ? (
            <ApiErrorState error={matrix.error} onRetry={() => matrix.reload()} />
          ) : (
            <TableContainer sx={{ overflowX: "auto" }}>
              <Table size="small" aria-label="Sites and module activation" sx={{ "& th": { whiteSpace: "nowrap" }, "& td": { verticalAlign: "middle" } }}>
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        checked={allPageSelected || allMatching}
                        indeterminate={pageSelected > 0 && !allPageSelected && !allMatching}
                        disabled={rows.length === 0}
                        onChange={togglePage}
                        slotProps={{ input: { "aria-label": "Select every site on this page" } }}
                      />
                    </TableCell>
                    <TableCell scope="col" sx={{ fontWeight: 700, minWidth: 240 }}>Site</TableCell>
                    <TableCell scope="col" sx={{ fontWeight: 700 }}>Status</TableCell>
                    {visibleModules.map((module) => (
                      <TableCell key={module.code} scope="col" align="center" sx={{ fontWeight: 700 }}>
                        <Tooltip title={module.implementation_status === "AVAILABLE" ? module.code : `${module.code} · turned off for the platform`}>
                          <span>{module.name}</span>
                        </Tooltip>
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {matrix.loading
                    ? Array.from({ length: 4 }).map((_, index) => (
                        <TableRow key={`loading-${index}`}>
                          {Array.from({ length: 3 + visibleModules.length }).map((__, cell) => (
                            <TableCell key={cell}><Skeleton variant="text" width={cell === 0 ? 20 : 90} /></TableCell>
                          ))}
                        </TableRow>
                      ))
                    : rows.map((row) => {
                        const chip = siteStatusChip(row.status);
                        const rowSelected = allMatching || selected.has(row.id);
                        return (
                          <TableRow key={row.id} hover selected={rowSelected}>
                            <TableCell padding="checkbox">
                              <Checkbox
                                size="small"
                                checked={rowSelected}
                                onChange={() => toggle(row)}
                                slotProps={{ input: { "aria-label": `Select ${row.name}` } }}
                              />
                            </TableCell>
                            <TableCell>
                              <TitleCell
                                title={row.name}
                                secondary={<>
                                  <Box component="span" sx={{ fontFamily: "monospace" }}>{row.code}</Box>
                                  <span>{row.organization.name}</span>
                                </>}
                              />
                            </TableCell>
                            <TableCell><StatusChip label={chip.label} tone={chip.color} /></TableCell>
                            {visibleModules.map((module) => {
                              const on = row.modules[module.code] === "ENABLED";
                              // A module that is off platform-wide can still be turned off, never on.
                              const canTurnOn = module.implementation_status === "AVAILABLE" && row.status !== "ARCHIVED";
                              return (
                                <TableCell key={module.code} align="center">
                                  <Switch
                                    size="small"
                                    checked={on}
                                    disabled={!on && !canTurnOn}
                                    onChange={(event) => flip(row, module, event.target.checked)}
                                    slotProps={{ input: { "aria-label": `${module.name} on ${row.name}` } }}
                                  />
                                </TableCell>
                              );
                            })}
                          </TableRow>
                        );
                      })}
                </TableBody>
              </Table>
              {!matrix.loading && rows.length === 0 ? (
                <Box sx={{ borderTop: 1, borderColor: "divider" }}>
                  <EmptyState
                    title={filtersActive ? "No sites match these filters" : "No sites yet"}
                    description={filtersActive ? "Change or reset the filters." : "Create a site before turning on modules."}
                  />
                </Box>
              ) : null}
            </TableContainer>
          )}
        </Box>
        {total > SITES_PAGE_SIZE ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: { xs: 1, sm: 2 } }}>
            <Pagination page={page} count={total} pageSize={SITES_PAGE_SIZE} onPageChange={(next) => { setPage(next); setAllMatching(false); }} label="Site pagination" />
          </Box>
        ) : null}
      </Paper>

      {pending ? (
        <BulkOperationDialog
          action={pending.action}
          modules={pending.modules}
          moduleNames={pending.modules.map(moduleName)}
          scope={pending.scope}
          scopeLabel={pending.scopeLabel}
          onClose={() => setPending(null)}
          onShowHistory={() => {
            setPending(null);
            onShowHistory();
          }}
          onApplied={(result) => {
            const names = pending.modules.map(moduleName).join(", ");
            toast.success(`${names} turned ${pending.action === "ENABLE" ? "on" : "off"} for ${pending.scopeLabel}.`);
            clearSelection();
            matrix.reload();
            onApplied(result);
          }}
        />
      ) : null}
    </Box>
  );
}
