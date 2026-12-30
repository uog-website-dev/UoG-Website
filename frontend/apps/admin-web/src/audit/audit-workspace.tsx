"use client";

import { useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import DialogActions from "@mui/material/DialogActions";
import Typography from "@mui/material/Typography";

import { DataTable, Pagination, TextFilter } from "@uog/ui";
import { DateCell, TitleCell } from "@/admin/list-table";
import {
  exportAuditHistory,
  loadAuditAccess,
  loadAuditEvents,
  loadAuditIntegrity,
  type AuditAccessRecord,
  type AuditEventRecord,
  type AuditIntegrity,
} from "@/app/audit/actions";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { unwrap } from "@/organizations/contract";

type Props = { siteId?: number; canExport: boolean };
const emptyFilters = { from: "", to: "", actor: "", request_id: "", outcome: "", action: "" };

function siteLabel(row: { site_id?: number | string | null; site_name?: string | null }) {
  if (row.site_name) return row.site_name;
  if (row.site_id) return String(row.site_id);
  return "Platform";
}

export function AuditWorkspace(props: Props) {
  return <History key={props.siteId ?? "platform"} {...props} />;
}

function History({ siteId, canExport }: Props) {
  const [filters, setFilters] = useState(emptyFilters);
  const [draft, setDraft] = useState(emptyFilters);
  const [expanded, setExpanded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [checking, setChecking] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [tab, setTab] = useState<"changes" | "access">("changes");
  const [search, setSearch] = useState("");
  const applied = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [access, setAccess] = useState<AuditAccessRecord[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [integrity, setIntegrity] = useState<AuditIntegrity | null>(null);
  const [selected, setSelected] = useState<AuditEventRecord | AuditAccessRecord | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSelected(null);
    setEvents([]);
    setAccess([]);
    setCount(0);
    setError("");
    const query = { ...filters, q: applied, page: page + 1 };
    async function load() {
      try {
        if (tab === "changes") {
          const payload = unwrap(await loadAuditEvents(query, siteId));
          if (cancelled) return;
          setEvents(payload.results);
          setCount(payload.count);
        } else {
          const payload = unwrap(await loadAuditAccess(query, siteId));
          if (cancelled) return;
          setAccess(payload.results);
          setCount(payload.count);
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Unable to load history.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [applied, filters, page, refresh, siteId, tab]);

  async function verify() {
    setChecking(true);
    setIntegrity(null);
    setError("");
    try {
      setIntegrity(unwrap(await loadAuditIntegrity()));
    } catch {
      setError("Integrity verification failed to run. No result is available.");
    } finally { setChecking(false); }
  }

  function reset() {
    setSearch("");
    setFilters(emptyFilters);
    setDraft(emptyFilters);
    setPage(0);
  }

  const download = async () => {
    setExporting(true);
    setError("");
    try {
      const csv = unwrap(await exportAuditHistory({ ...filters, q: applied, kind: tab }, siteId));
      if (!active.current) return;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-${siteId ?? "platform"}-${tab}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The activity history could not be exported.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
        <Typography variant="body2" color="text.secondary" role="status" sx={{ flex: 1 }}>
          {loading ? "Loading history..." : error ? "Check the message below" : `${count.toLocaleString()} matching records`}
        </Typography>
        <Button disabled={loading} onClick={() => setRefresh(v => v + 1)}>Refresh</Button>
        {siteId === undefined && <Button disabled={checking} onClick={() => void verify()} variant="outlined">
          {checking ? "Checking..." : "Verify integrity"}
        </Button>}
      </Stack>
      {integrity ? (
        <Alert severity={integrity.ok ? "success" : "error"}>
          {integrity.ok
            ? `At the last check the stored history was intact. ${integrity.changes.checked} changes and ${integrity.access.checked} access decisions were checked.`
            : [integrity.changes, integrity.access].filter(chain => !chain.ok).map(chain => chain.detail + " Record " + chain.broken_id).join(" ")}
        </Alert>
      ) : null}
      {integrity?.monitor && <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
        {(["daily", "access"] as const).map(name => {
          const check = integrity.monitor![name];
          const stale = !check || Date.now() - Date.parse(check.checked_at) > (name === "daily" ? 26 * 60 : 15) * 60000;
          const warning = stale || (check && ("archive" in check ? check.archive !== "protected" : Boolean(check.flagged)));
          return <Alert key={name} sx={{ flex: 1 }} severity={check && !check.ok ? "error" : warning ? "warning" : "success"}>
            <Typography fontWeight={600}>{name === "daily" ? "Daily verification" : "Access monitoring"}</Typography>
            {check ? <>
              <Typography variant="body2">{new Date(check.checked_at).toLocaleString()} {stale && "(overdue)"}</Typography>
              {!check.ok ? "Check failed. Review worker logs." : "archive" in check
                ? "Archive " + check.archive
                : `${check.flagged ?? 0} groups flagged for repeated denials. ${check.notification ? "Notification " + check.notification : ""}`}
            </> : "No recent worker result available."}
          </Alert>;
        })}
      </Stack>}
      {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}
      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: "hidden" }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2, alignItems: { md: "center" } }}>
          <Tabs value={tab} onChange={(_, value: "changes" | "access") => { setTab(value); setPage(0);
            const shared = { ...filters, outcome: "", actor: value === "access" && /\D/.test(filters.actor) ? "" : filters.actor };
            setDraft(shared); setFilters(shared); }} aria-label="Activity history">
            <Tab value="changes" label="Changes" />
            <Tab value="access" label="Access" />
          </Tabs>
          <Box sx={{ flex: 1 }}>
            <TextFilter label="Search" placeholder="Action, record or person" value={search} onChange={(value) => { setSearch(value); setPage(0); }} />
          </Box>
          <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Filters</Button>
          {(search || Object.values(filters).some(Boolean)) && <Button onClick={reset}>Clear filters</Button>}
          {canExport ? (
            <Button variant="outlined" onClick={() => void download()} disabled={exporting || loading || search !== applied || count === 0 || count > 5000}>{exporting ? "Exporting…" : "Export CSV"}</Button>
          ) : null}
        </Stack>
        {expanded && <Box component="form" aria-label="History filters" onSubmit={event => {
          event.preventDefault(); setPage(0); setFilters({ ...draft });
        }} sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 1.5, p: 2 }}>
          {(["from", "to"] as const).map(key => <TextField key={key} size="small" type="date"
            label={key === "from" ? "From (UTC)" : "Through (UTC)"} InputLabelProps={{ shrink: true }}
            value={draft[key]} inputProps={key === "to" ? { min: draft.from } : { max: draft.to }}
            onChange={e => setDraft({ ...draft, [key]: e.target.value })} />)}
          <TextField size="small" label="Actor ID" value={draft.actor} onChange={e => setDraft({ ...draft, actor: e.target.value })} />
          <TextField size="small" label="Action code" value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })} />
          <TextField size="small" label="Request ID" value={draft.request_id} onChange={e => setDraft({ ...draft, request_id: e.target.value.trim() })} />
          {tab === "access" && <TextField select size="small" label="Outcome" value={draft.outcome} onChange={e => setDraft({ ...draft, outcome: e.target.value })}>
            <MenuItem value="">All outcomes</MenuItem>
            <MenuItem value="ALLOW">Allowed</MenuItem><MenuItem value="DENY">Denied</MenuItem><MenuItem value="CHANGE">Changed</MenuItem>
          </TextField>}
          <Button type="submit" variant="contained">Apply filters</Button>
        </Box>}
        {canExport && count > 5000 && <Alert severity="info">Narrow the results to 5,000 records or fewer to export.</Alert>}
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }} aria-busy={loading}>
          {tab === "changes" ? (
            <DataTable<AuditEventRecord>
              caption="Change history"
              rows={events}
              getRowKey={(row) => row.id}
              loading={loading && events.length === 0}
              emptyState={<Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>No changes match this search.</Typography>}
              renderActions={(row) => <Button size="small" onClick={() => setSelected(row)}>View</Button>}
              columns={[
                { field: "when", header: "When", render: (row) => <DateCell value={row.timestamp} /> },
                { field: "action", header: "Action", render: (row) => <TitleCell title={row.action.replaceAll("_", " ")} secondary={row.entity_type} /> },
                { field: "record", header: "Record", render: (row) => row.entity_id },
                { field: "actor", header: "Actor", render: (row) => row.actor_kind === "SYSTEM" ? `System · ${row.actor_id}` : `User ${row.actor_id}` },
                { field: "site", header: "Site", render: (row) => siteLabel(row) },
                { field: "seal", header: "Seal", render: (row) => <Chip size="small" label={row.entry_hash ? row.entry_hash.slice(0, 8) : "Unsealed"} /> },
              ]}
            />
          ) : (
            <DataTable<AuditAccessRecord>
              caption="Access history"
              rows={access}
              renderActions={(row) => <Button size="small" onClick={() => setSelected(row)}>View</Button>}
              getRowKey={(row) => row.id}
              loading={loading && access.length === 0}
              emptyState={<Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>No access decisions match this search.</Typography>}
              columns={[
                { field: "when", header: "When", render: (row) => <DateCell value={row.timestamp} /> },
                { field: "action", header: "Decision", render: (row) => <TitleCell title={row.action.replaceAll("_", " ")} secondary={row.permission_code || row.role_code} /> },
                { field: "outcome", header: "Outcome", render: (row) => <Chip size="small" color={row.outcome === "DENY" ? "warning" : "default"} label={row.outcome} /> },
                { field: "person", header: "Person", render: (row) => row.subject_user_id || row.actor_id || "—" },
                { field: "site", header: "Site", render: (row) => siteLabel(row) },
                { field: "seal", header: "Seal", render: (row) => <Chip size="small" label={row.entry_hash ? row.entry_hash.slice(0, 8) : "Unsealed"} /> },
              ]}
            />
          )}
        </Box>
        {count > 25 ? (
          <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
            <Pagination page={page + 1} count={count} pageSize={25} onPageChange={(next) => setPage(next - 1)} label="History pages" disabled={loading} />
          </Box>
        ) : null}
      </Paper>
      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} fullWidth maxWidth="md">
        <DialogTitle>{selected?.action.replaceAll("_", " ")}</DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5, pb: 3 }}>
          {selected && <Box sx={{ overflowWrap: "anywhere" }}>
            <Typography>Record #{selected.id} / {new Date(selected.timestamp).toLocaleString()}</Typography>
            <Typography>Actor {selected.actor_id || "System"} / Site {siteLabel(selected)}</Typography>
            {selected.request_id && <>
              <Typography variant="body2">Request ID {selected.request_id}</Typography>
              <Button onClick={() => {
                const next = { ...emptyFilters, request_id: selected.request_id! };
                setSearch(""); setPage(0); setSelected(null); setFilters(next); setDraft(next); setExpanded(true);
              }}>Trace this request</Button>
            </>}
          </Box>}
          {selected && "entity_type" in selected && <>
          <Typography variant="body2" color="text.secondary">{selected?.entity_type} · {selected?.entity_id}</Typography>
          <Typography variant="body2">Changed fields: {(selected?.changed_fields ?? []).join(", ") || "None recorded"}</Typography>
          <Typography variant="subtitle2">Before</Typography>
          <Box component="pre" sx={{ m: 0, p: 1.5, bgcolor: "action.hover", borderRadius: 1, overflow: "auto", fontSize: 13 }}>{JSON.stringify(selected?.before ?? null, null, 2)}</Box>
          <Typography variant="subtitle2">After</Typography>
          <Box component="pre" sx={{ m: 0, p: 1.5, bgcolor: "action.hover", borderRadius: 1, overflow: "auto", fontSize: 13 }}>{JSON.stringify(selected?.after ?? null, null, 2)}</Box>
          </>}
          {selected && "outcome" in selected && <>
            <Typography>{selected.outcome} / {selected.permission_code || selected.role_code}</Typography>
            <Typography>Subject {selected.subject_user_id || "Unspecified"} / {selected.scope}</Typography>
            <Typography>{selected.resource_type} {selected.resource_id}</Typography>
            <Box component="pre" sx={{ overflow: "auto", p: 1.5, bgcolor: "action.hover" }}>{JSON.stringify(selected.details, null, 2)}</Box>
          </>}
          <Typography variant="caption" sx={{ overflowWrap: "anywhere" }} color="text.secondary">Seal {selected?.entry_hash}</Typography>
        </DialogContent>
      <DialogActions><Button onClick={() => setSelected(null)}>Close</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
