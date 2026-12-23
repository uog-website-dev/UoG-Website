"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Avatar from "@mui/material/Avatar";
import { SiteUserCreate } from "@/sites/site-user-create";
import AddIcon from "@mui/icons-material/Add";
import CreateIcon from "@mui/icons-material/PersonAddAlt1Outlined";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useParams } from "next/navigation";

import { DataTable, Pagination, SelectFilter, TextFilter } from "@uog/ui";
import { DateCell, TitleCell } from "@/admin/list-table";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { PageHeader } from "@/page-header";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { isSiteMembershipRole } from "@/sites/site-membership";
import { assignSiteRole, revokeSiteRole, searchSiteUsers } from "@/app/sites/user-actions";
import { loadSiteRoles, loadSiteUsers } from "@/data/read-client";
import { unwrap } from "@/organizations/contract";
import type { SiteAssignment, SiteDirectoryUser, SiteIdentity, SiteRole } from "@/app/sites/user-actions";

export default function SiteUsersPage() {
  const params=useParams<{id:string}>();
  return <SiteSection sectionKey="users"><UsersDirectory key={params.id} /></SiteSection>;
}

function UsersDirectory() {
  const { site } = useSiteAdmin();
  const params = useParams<{ id: string }>();
  const siteId = Number(params.id);
  const [revision,setRevision]=useState(0);
  const generation=useRef(0);
  const [people, setPeople] = useState<SiteDirectoryUser[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [ordering, setOrdering] = useState("name");
  const [roles, setRoles] = useState<SiteRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(false);
  const [creating,setCreating]=useState(false);
  const [needle, setNeedle] = useState("");
  const [identities, setIdentities] = useState<SiteIdentity[]>([]);
  const [selected, setSelected] = useState<SiteIdentity | null>(null);
  const [roleId, setRoleId] = useState<number | "">("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<SiteAssignment | null>(null);
  const [notice, setNotice] = useState("");

  // Search is applied after typing pauses rather than on every keystroke.
  const appliedSearch = useDebouncedValue(search);

  // The Site's roles do not depend on search, filter, sort or page. Reads use
  // the same-origin GET endpoint, so they run in parallel with the directory.
  useEffect(() => {
    const controller = new AbortController();
    loadSiteRoles(siteId, controller.signal)
      .then((result) => setRoles(unwrap(result).filter((role) => isSiteMembershipRole(role.code))))
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the roles for this site."); });
    return () => controller.abort();
  }, [siteId, revision]);

  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  const load = useCallback(async () => {
    const requestGeneration=++generation.current;
    // A newer page/filter/search supersedes the previous read: cancel it.
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true); setError("");
    try {
      const directory = unwrap(await loadSiteUsers(siteId, {search: appliedSearch, page: page + 1, role: filter, ordering}, controller.signal));
      if(requestGeneration!==generation.current)return;
      setPeople(directory.results); setCount(directory.count);
    } catch (cause) { if(requestGeneration===generation.current && !controller.signal.aborted)setError(cause instanceof Error ? cause.message : "Could not load the people for this site."); }
    finally { if(requestGeneration===generation.current)setLoading(false); }
  }, [filter, ordering, page, appliedSearch, siteId,revision]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!dialog || needle.trim().length < 2) { setIdentities([]); return; }
    let current = true;
    const timer = setTimeout(() => void searchSiteUsers(siteId, needle).then((items) => { if (current) setIdentities(items); }).catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : "User search failed."); }), 250);
    return () => { current = false; clearTimeout(timer); };
  }, [dialog, needle, siteId]);

  const canManage = roles.some((role) => role.assignable);
  const add = async () => {
    if (!selected || roleId === "") return;
    setBusy(true); setError("");
    try {
      await assignSiteRole(siteId, site.organizationId!, selected.id, roleId);
      setNotice(`Added ${selected.username} to ${site.name}.`); setDialog(false); setSelected(null); setNeedle(""); setRoleId(""); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not assign the role."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirming) return;
    setBusy(true); setError("");
    try { await revokeSiteRole(confirming.id); setNotice(`Removed ${confirming.role_name} access.`); setConfirming(null); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove the role."); }
    finally { setBusy(false); }
  };

  return <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
    <PageHeader title="Users" description={`People who can work on ${site.name}, and their roles.`} actions={canManage ? <Stack direction="row" gap={1} flexWrap="wrap"><Button variant="outlined" startIcon={<CreateIcon />} onClick={()=>setCreating(true)}>Create user</Button><Button variant="contained" startIcon={<AddIcon />} onClick={() => { setError(""); setDialog(true); }}>Add existing user</Button></Stack> : null} />
    {notice ? <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert> : null}
    {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}
    <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}>
        <TextFilter label="Search" placeholder="Name, email or username" value={search} onChange={(value) => { setSearch(value); setPage(0); }} />
        <SelectFilter label="Role" allLabel="Any role" value={filter} onChange={(value) => { setFilter(value); setPage(0); }} options={roles.map((role) => ({ value: String(role.id), label: role.name }))} />
        <SelectFilter label="Sort" includeAll={false} value={ordering} onChange={(value) => { setOrdering(value); setPage(0); }} options={[{ value: "name", label: "Name A–Z" }, { value: "-name", label: "Name Z–A" }, { value: "-assigned_at", label: "Recently added" }, { value: "assigned_at", label: "Oldest first" }]} />
      </Box>
      <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto", opacity: loading && people.length > 0 ? 0.6 : 1, transition: "opacity 120ms ease" }} aria-busy={loading}>
        <DataTable<SiteDirectoryUser>
          caption="Site users"
          rows={people}
          getRowKey={(person) => person.user}
          loading={loading && people.length === 0}
          emptyState={<Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>No one has access to this site yet, or no one matches the filters.</Typography>}
          columns={[
            {
              field: "person", header: "Person", wrap: true, minWidth: 240,
              render: (person) => (
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                  <Avatar src={person.profile_picture || undefined} alt="" sx={{ width: 36, height: 36 }} />
                  <TitleCell title={[person.user_first_name, person.user_last_name].filter(Boolean).join(" ") || person.user_name} secondary={<span>{[person.user_email || "No email on record", person.user_name].join(" · ")}</span>} />
                </Box>
              ),
            },
            {
              field: "roles", header: "Roles", wrap: true, minWidth: 220,
              render: (person) => (
                <Stack direction="row" gap={0.75} flexWrap="wrap">
                  {person.assignments.map((assignment) => (
                    <Chip
                      key={assignment.id}
                      size="small"
                      variant="outlined"
                      label={assignment.role_name}
                      aria-label={canManage ? `${assignment.role_name}. Remove from ${person.user_name}` : assignment.role_name}
                      onDelete={canManage ? () => setConfirming(assignment) : undefined}
                    />
                  ))}
                </Stack>
              ),
            },
            {
              field: "since", header: "Since",
              render: (person) => <DateCell value={person.assignments.map((assignment) => assignment.assigned_at).sort()[0]} />,
            },
          ]}
        />
      </Box>
      {count > 20 ? (
        <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
          <Pagination page={page + 1} count={count} pageSize={20} onPageChange={(next) => setPage(next - 1)} label="User pages" disabled={loading} />
        </Box>
      ) : null}
    </Paper>

    {creating ? <SiteUserCreate siteId={siteId} siteName={site.name} roles={roles} onClose={()=>setCreating(false)} onCreated={username=>{setCreating(false);setNotice(`Created ${username} with access to this site.`);setSearch("");setFilter("");setPage(0);setRevision(value=>value+1);}} /> : null}
    <Dialog open={dialog} onClose={() => !busy && setDialog(false)} fullWidth maxWidth="sm">
      <DialogTitle>Add someone who already has an account</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: "12px !important" }}>
        <Typography variant="body2" color="text.secondary">Find someone who already has an account and give them a role on this site.</Typography>
        <Autocomplete options={identities} value={selected} onChange={(_, value) => { setSelected(value); setRoleId(""); }} inputValue={needle} onInputChange={(_, value) => setNeedle(value)} getOptionLabel={(option) => `${option.first_name} ${option.last_name} (${option.username})`.trim()} isOptionEqualToValue={(a, b) => a.id === b.id} noOptionsText={needle.length < 2 ? "Type at least two characters" : "No matching people"} renderInput={(props) => <TextField {...props} label="Person" placeholder="Search by name, email or username" />} renderOption={(props, option) => <li {...props} key={option.id}><Box><Typography>{[option.first_name, option.last_name].filter(Boolean).join(" ") || option.username}</Typography><Typography variant="caption" color="text.secondary">{option.email} · {option.username}</Typography></Box></li>} />
        <TextField select label="Site role" value={roleId} onChange={(event) => setRoleId(Number(event.target.value))}>
          {roles.filter((role) => role.assignable && !selected?.assigned_role_ids.includes(role.id)).map((role) => <MenuItem key={role.id} value={role.id}>{role.name}</MenuItem>)}
        </TextField>
        {roles.every((role) => !role.assignable) ? <Alert severity="warning">You can't give roles on this site.</Alert> : null}
        {selected && roles.some((role) => role.assignable) && roles.filter((role) => role.assignable).every((role) => selected.assigned_role_ids.includes(role.id)) ? <Alert severity="info">This person already has every role you can give on this site.</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}><Button onClick={() => setDialog(false)} disabled={busy}>Cancel</Button><Button variant="contained" onClick={() => void add()} disabled={!selected || roleId === "" || roles.every((role) => !role.assignable) || busy}>{busy ? "Adding…" : "Add user"}</Button></DialogActions>
    </Dialog>
    <Dialog open={Boolean(confirming)} onClose={() => !busy && setConfirming(null)}>
      <DialogTitle>Remove this role?</DialogTitle><DialogContent><Typography>{confirming?.user_name} will lose {confirming?.role_name} on {site.name}. Their account and other access stay as they are.</Typography></DialogContent>
      <DialogActions sx={{ p: 2 }}><Button onClick={() => setConfirming(null)} disabled={busy}>Cancel</Button><Button color="error" variant="contained" onClick={() => void remove()} disabled={busy}>{busy ? "Removing…" : "Remove role"}</Button></DialogActions>
    </Dialog>
  </Box>;
}
