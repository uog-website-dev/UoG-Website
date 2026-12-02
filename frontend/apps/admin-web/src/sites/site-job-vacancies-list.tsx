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
import type { VacancyCategoryRecord, VacancyRecord, VacancyStatus } from "@uog/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  duplicateSiteVacancy,
  listSiteVacancies,
  listSiteVacancyCategories,
  transitionSiteVacancy,
} from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage } from "@/sites/staff-error";

const PAGE_SIZE = 20;

function statusChipColor(
  status: VacancyStatus,
): "default" | "success" | "warning" | "info" | "error" {
  switch (status) {
    case "PUBLISHED":
      return "success";
    case "ARCHIVED":
      return "warning";
    case "CLOSED":
      return "info";
    case "CANCELLED":
      return "error";
    default:
      return "default";
  }
}

export function SiteJobVacanciesList() {
  const { site } = useSiteAdmin();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<VacancyStatus | "CURRENT">("CURRENT");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [siteCategories, setSiteCategories] = useState<VacancyCategoryRecord[]>([]);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<VacancyRecord[]>([]);
  const [count, setCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    setError(null);
    const result = await listSiteVacancies(site.id, {
      search: appliedSearch,
      status: statusFilter === "CURRENT" ? "" : statusFilter,
      includeArchived: statusFilter === "ARCHIVED",
      category: categoryFilter || undefined,
      page,
      pageSize: PAGE_SIZE,
    });
    if (result.ok) {
      setRows(result.data.results);
      setCount(result.data.count);
      setHasNext(Boolean(result.data.next));
      setHasPrevious(Boolean(result.data.previous));
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [appliedSearch, categoryFilter, page, site.id, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onDuplicate(vacancy: VacancyRecord) {
    setBusyId(vacancy.id);
    setError(null);
    setNotice(null);
    const result = await duplicateSiteVacancy(site.id, vacancy.id);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`Created draft copy "${result.data.data.reference_number}".`);
    router.push(jobNoticesAdminHref(site.id, `/${result.data.data.id}/edit`));
  }

  async function onArchive(vacancy: VacancyRecord) {
    if (!vacancy.etag) {
      setError("Reload the vacancy before archiving.");
      return;
    }
    setBusyId(vacancy.id);
    setError(null);
    setNotice(null);
    const result = await transitionSiteVacancy(site.id, vacancy.id, "archive", vacancy.etag);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`Archived "${vacancy.reference_number}". It remains in Archived history.`);
    void load();
  }

  const errorMessage = staffErrorMessage(error);
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="All Vacancies"
        description={`Create, classify, preview, duplicate, and archive vacancy notices owned by ${site.name}.`}
      />

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {notice ? <Alert severity="success">{notice}</Alert> : null}

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack
          component="form"
          direction={{ xs: "column", md: "row" }}
          spacing={2}
          alignItems={{ md: "center" }}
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
            sx={{ flexGrow: 1 }}
          />
          <TextField
            select
            label="Listing view"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as VacancyStatus | "CURRENT");
            }}
            size="small"
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="CURRENT">Current (Excludes Archived)</MenuItem>
            <MenuItem value="DRAFT">Draft</MenuItem>
            <MenuItem value="PUBLISHED">Published</MenuItem>
            <MenuItem value="CLOSED">Closed</MenuItem>
            <MenuItem value="CANCELLED">Cancelled</MenuItem>
            <MenuItem value="ARCHIVED">Archived History</MenuItem>
          </TextField>
          <TextField
            select
            label="Site category"
            value={categoryFilter}
            onChange={(e) => {
              setPage(1);
              setCategoryFilter(e.target.value);
            }}
            size="small"
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="">All categories</MenuItem>
            {siteCategories.map((cat) => (
              <MenuItem key={cat.id} value={cat.slug}>
                {cat.name}
                {!cat.is_active ? " (Inactive)" : ""}
              </MenuItem>
            ))}
          </TextField>
          <Button type="submit" variant="outlined" size="medium">
            Search
          </Button>
          <Button
            component={Link}
            href={jobNoticesAdminHref(site.id, "/new")}
            variant="contained"
            size="medium"
          >
            Add Vacancy
          </Button>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Site vacancies">
          <TableHead>
            <TableRow>
              <TableCell>Reference</TableCell>
              <TableCell>Title</TableCell>
              <TableCell>Organization</TableCell>
              <TableCell>Categories &amp; Type</TableCell>
              <TableCell>Positions</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    Loading vacancies…
                  </Typography>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    {statusFilter === "ARCHIVED"
                      ? "No archived vacancies match this filter."
                      : "No current vacancies match this filter."}
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((vacancy) => (
                <TableRow key={vacancy.id} hover>
                  <TableCell sx={{ fontFamily: "monospace", whiteSpace: "nowrap" }}>
                    {vacancy.reference_number}
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {vacancy.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[vacancy.location, vacancy.workplace_mode].filter(Boolean).join(" · ")}
                    </Typography>
                  </TableCell>
                  <TableCell>{vacancy.organization_name ?? `#${vacancy.organization}`}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap mb={0.5}>
                      {(vacancy.category_items ?? []).map((cat) => (
                        <Chip key={cat.id} size="small" label={cat.name} variant="outlined" />
                      ))}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      {vacancy.employment_type}
                    </Typography>
                  </TableCell>
                  <TableCell>{vacancy.positions_count}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                      <Chip
                        size="small"
                        label={vacancy.editorial_status ?? vacancy.status}
                        color={statusChipColor(vacancy.editorial_status ?? vacancy.status)}
                      />
                      {vacancy.application_status &&
                      vacancy.application_status !== (vacancy.editorial_status ?? vacancy.status) ? (
                        <Chip
                          size="small"
                          variant="outlined"
                          label={vacancy.application_status}
                          color={
                            vacancy.application_status === "OPEN"
                              ? "success"
                              : vacancy.application_status === "CANCELLED"
                                ? "error"
                                : vacancy.application_status === "CLOSED"
                                  ? "warning"
                                  : "info"
                          }
                        />
                      ) : null}
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button
                        component={Link}
                        href={jobNoticesAdminHref(site.id, `/${vacancy.id}/edit`)}
                        size="small"
                      >
                        Edit
                      </Button>
                      <Button
                        component={Link}
                        href={jobNoticesAdminHref(site.id, `/${vacancy.id}/preview`)}
                        size="small"
                      >
                        Preview
                      </Button>
                      <Button
                        size="small"
                        disabled={busyId === vacancy.id}
                        onClick={() => void onDuplicate(vacancy)}
                      >
                        Duplicate
                      </Button>
                      {vacancy.status !== "ARCHIVED" ? (
                        <Button
                          size="small"
                          color="warning"
                          disabled={busyId === vacancy.id}
                          onClick={() => void onArchive(vacancy)}
                        >
                          Archive
                        </Button>
                      ) : null}
                    </Stack>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Paper>

      <Box display="flex" justifyContent="space-between" alignItems="center">
        <Typography variant="body2" color="text.secondary">
          Showing {rows.length} of {count} vacancies (page {page} of {totalPages})
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button
            size="small"
            variant="outlined"
            disabled={!hasPrevious || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            size="small"
            variant="outlined"
            disabled={!hasNext || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </Stack>
      </Box>
    </Stack>
  );
}
