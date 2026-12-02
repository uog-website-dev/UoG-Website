"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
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
import type { VacancyOverviewPayload, VacancyStatus } from "@uog/types";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import {
  exportSiteVacancyOverviewCsv,
  fetchSiteVacancyOverview,
} from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage } from "@/sites/staff-error";

const PAGE_SIZE = 20;

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        p: 2,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        minWidth: 120,
        flex: "1 1 120px",
      }}
    >
      <Typography component="dt" variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography component="dd" variant="h5" sx={{ m: 0, fontWeight: 700 }}>
        {value}
      </Typography>
    </Box>
  );
}

export function SiteJobVacancyOverview() {
  const { site } = useSiteAdmin();
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<VacancyStatus | "">("");
  const [applicationStatus, setApplicationStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [closingWithinDays, setClosingWithinDays] = useState(7);
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState<VacancyOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await fetchSiteVacancyOverview(site.id, {
      search: appliedSearch,
      status: statusFilter,
      applicationStatus: applicationStatus || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      dateField: "updated_at",
      closingWithinDays,
      page,
      pageSize: PAGE_SIZE,
    });
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      setPayload(null);
      return;
    }
    setPayload(result.data);
  }, [
    appliedSearch,
    applicationStatus,
    closingWithinDays,
    dateFrom,
    dateTo,
    page,
    site.id,
    statusFilter,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onExport() {
    setBusy(true);
    setError(null);
    const result = await exportSiteVacancyOverviewCsv(site.id, {
      search: appliedSearch,
      status: statusFilter,
      applicationStatus: applicationStatus || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      dateField: "updated_at",
      closingWithinDays,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const blob = new Blob([result.data.content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.data.filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const errorMessage = staffErrorMessage(error);
  const counts = payload?.counts;
  const totalPages = Math.max(1, Math.ceil((payload?.count ?? 0) / PAGE_SIZE));

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="Vacancy Overview"
        description={`Monitor publication activity for ${site.name} without accessing applicant data. Counts use the Site timezone (${payload?.timezone ?? "configured"}).`}
      />

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack
          component="form"
          direction={{ xs: "column", md: "row" }}
          spacing={2}
          alignItems={{ md: "center" }}
          flexWrap="wrap"
          useFlexGap
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setAppliedSearch(search);
          }}
        >
          <TextField
            label="Search vacancies"
            placeholder="Reference, title, location, or organization"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            size="small"
            sx={{ flexGrow: 1, minWidth: 220 }}
          />
          <TextField
            select
            label="Editorial status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as VacancyStatus | "");
            }}
            size="small"
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">All statuses</MenuItem>
            <MenuItem value="DRAFT">Draft</MenuItem>
            <MenuItem value="PUBLISHED">Published</MenuItem>
            <MenuItem value="CLOSED">Closed</MenuItem>
            <MenuItem value="CANCELLED">Cancelled</MenuItem>
            <MenuItem value="ARCHIVED">Archived</MenuItem>
          </TextField>
          <TextField
            select
            label="Application status"
            value={applicationStatus}
            onChange={(e) => {
              setPage(1);
              setApplicationStatus(e.target.value);
            }}
            size="small"
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">All</MenuItem>
            <MenuItem value="DRAFT">Draft</MenuItem>
            <MenuItem value="UPCOMING">Upcoming</MenuItem>
            <MenuItem value="OPEN">Open</MenuItem>
            <MenuItem value="CLOSED">Closed</MenuItem>
            <MenuItem value="CANCELLED">Cancelled</MenuItem>
          </TextField>
          <TextField
            label="Updated from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setPage(1);
              setDateFrom(e.target.value);
            }}
            size="small"
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Updated to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setPage(1);
              setDateTo(e.target.value);
            }}
            size="small"
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Closing soon (days)"
            type="number"
            value={closingWithinDays}
            onChange={(e) => {
              setPage(1);
              setClosingWithinDays(Math.max(1, Number(e.target.value) || 7));
            }}
            size="small"
            inputProps={{ min: 1, max: 90 }}
            sx={{ width: 150 }}
          />
          <Button type="submit" variant="outlined">
            Apply
          </Button>
          <Button variant="contained" onClick={() => void onExport()} disabled={busy || loading}>
            Export CSV
          </Button>
        </Stack>
      </Paper>

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
        <MetricCard label="Total (window)" value={counts?.total ?? 0} />
        <MetricCard label="Draft" value={counts?.editorial?.DRAFT ?? 0} />
        <MetricCard label="Published" value={counts?.editorial?.PUBLISHED ?? 0} />
        <MetricCard label="Open" value={counts?.application?.OPEN ?? 0} />
        <MetricCard label="Upcoming" value={counts?.application?.UPCOMING ?? 0} />
        <MetricCard label="Closed (apps)" value={counts?.application?.CLOSED ?? 0} />
        <MetricCard label={`Closing ≤${payload?.closing_within_days ?? closingWithinDays}d`} value={counts?.closing_soon ?? 0} />
      </Box>

      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        <Paper variant="outlined" sx={{ p: 2, flex: 1 }}>
          <Typography variant="subtitle1" fontWeight={700} gutterBottom>
            By organization
          </Typography>
          {(payload?.by_organization ?? []).length === 0 ? (
            <Typography color="text.secondary" variant="body2">
              No organization breakdown for this window.
            </Typography>
          ) : (
            <Stack spacing={1}>
              {(payload?.by_organization ?? []).slice(0, 8).map((row) => (
                <Stack key={row.id} direction="row" justifyContent="space-between" spacing={2}>
                  <Typography variant="body2">{row.name}</Typography>
                  <Chip size="small" label={row.count} />
                </Stack>
              ))}
            </Stack>
          )}
        </Paper>
        <Paper variant="outlined" sx={{ p: 2, flex: 1 }}>
          <Typography variant="subtitle1" fontWeight={700} gutterBottom>
            By category
          </Typography>
          {(payload?.by_category ?? []).length === 0 ? (
            <Typography color="text.secondary" variant="body2">
              No category breakdown for this window.
            </Typography>
          ) : (
            <Stack spacing={1}>
              {(payload?.by_category ?? []).slice(0, 8).map((row) => (
                <Stack key={row.id} direction="row" justifyContent="space-between" spacing={2}>
                  <Typography variant="body2">{row.name}</Typography>
                  <Chip size="small" label={row.count} />
                </Stack>
              ))}
            </Stack>
          )}
        </Paper>
      </Stack>

      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Vacancy overview">
          <TableHead>
            <TableRow>
              <TableCell>Reference</TableCell>
              <TableCell>Title</TableCell>
              <TableCell>Organization</TableCell>
              <TableCell>Editorial</TableCell>
              <TableCell>Applications</TableCell>
              <TableCell>Closes</TableCell>
              <TableCell align="right">Open</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    Loading overview…
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (payload?.results ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    No vacancies match these filters.
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              (payload?.results ?? []).map((row) => (
                <TableRow key={row.id} hover>
                  <TableCell sx={{ fontFamily: "monospace", whiteSpace: "nowrap" }}>
                    {row.reference_number}
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {row.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {row.location}
                    </Typography>
                  </TableCell>
                  <TableCell>{row.organization_name ?? "—"}</TableCell>
                  <TableCell>
                    <Chip size="small" label={row.editorial_status} />
                  </TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" label={row.application_status} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">
                      {row.closes_at_display || row.closes_at || "—"}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Button
                      component={Link}
                      href={jobNoticesAdminHref(site.id, `/${row.id}/edit`)}
                      size="small"
                    >
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Paper>

      <Stack direction="row" spacing={2} alignItems="center" justifyContent="flex-end">
        <Typography variant="body2" color="text.secondary">
          Page {page} of {totalPages} · {payload?.count ?? 0} matching
        </Typography>
        <Button disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
          Previous
        </Button>
        <Button
          disabled={page >= totalPages || loading}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </Button>
      </Stack>
    </Stack>
  );
}
