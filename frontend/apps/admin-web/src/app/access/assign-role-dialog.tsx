"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import type { Organization, Site } from "@uog/types";

import { assignRole, searchUsers } from "@/app/access/actions";
import type { AssignmentDefinition, RoleDefinition, UserIdentity } from "@/app/access/actions";

import { failureText, isActiveAssignment, personName, rolesForScope } from "./access-shared";
import type { AccessScope } from "./access-shared";

export interface AssignRoleDialogProps {
  roles: RoleDefinition[];
  assignments: AssignmentDefinition[];
  organizations: Organization[];
  sites: Site[];
  /** When set, the person is fixed (adding another role to someone). */
  person?: UserIdentity | null;
  /** Whole-platform roles are offered only to callers allowed to give them. */
  canAssignPlatform: boolean;
  callerUserId: number | null;
  onClose: () => void;
  onAssigned: (message: string) => void;
}

export function AssignRoleDialog({
  roles,
  assignments,
  organizations,
  sites,
  person = null,
  canAssignPlatform,
  callerUserId,
  onClose,
  onAssigned,
}: AssignRoleDialogProps) {
  const [user, setUser] = useState<UserIdentity | null>(person);
  const [needle, setNeedle] = useState("");
  const [matches, setMatches] = useState<UserIdentity[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [scope, setScope] = useState<AccessScope>("SITE");
  const [site, setSite] = useState<Site | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [roleId, setRoleId] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (person || needle.trim().length < 2) {
      setMatches([]);
      setSearching(false);
      return;
    }
    let current = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchUsers(needle).then((result) => {
        if (!current) return;
        setSearching(false);
        if (result.ok) {
          setMatches(result.data);
          setSearchError(null);
        } else {
          setMatches([]);
          setSearchError(failureText(result.error));
        }
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [needle, person]);

  const roleOptions = useMemo(() => rolesForScope(roles, scope), [roles, scope]);
  useEffect(() => {
    if (roleId && !roleOptions.some((role) => String(role.id) === roleId)) setRoleId("");
  }, [roleOptions, roleId]);

  const activeSites = useMemo(() => sites.filter((item) => item.status !== "ARCHIVED"), [sites]);
  const activeOrganizations = useMemo(() => organizations.filter((item) => item.status === "ACTIVE"), [organizations]);

  const placeChosen = scope === "PLATFORM" || (scope === "SITE" ? site !== null : organization !== null);
  const duplicate = Boolean(user && roleId && assignments.some((assignment) =>
    assignment.user === user.id
    && String(assignment.role) === roleId
    && assignment.scope === scope
    && (scope !== "SITE" || assignment.site === site?.id)
    && (scope !== "ORGANIZATION" || assignment.organization === organization?.id)
    && isActiveAssignment(assignment)));
  const self = user !== null && user.id === callerUserId;
  const ready = Boolean(user && roleId && placeChosen && !duplicate && !self);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !user || busy) return;
    const role = roleOptions.find((item) => String(item.id) === roleId);
    if (!role) return;
    setBusy(true);
    setError(null);
    try {
      const result = await assignRole({
        user: user.id,
        role: role.id,
        scope,
        ...(scope === "ORGANIZATION" && organization ? { organization: organization.id } : {}),
        ...(scope === "SITE" && site ? { site: site.id, organization: site.organization_unit } : {}),
        ...(endsOn ? { expires_at: new Date(`${endsOn}T23:59:59`).toISOString() } : {}),
      });
      if (!result.ok) {
        setError(failureText(result.error));
        return;
      }
      const where = scope === "PLATFORM" ? "the whole platform" : scope === "SITE" ? site?.name : organization?.name;
      onAssigned(`${personName(user)} is now ${role.name} on ${where}.`);
    } catch {
      setError("Could not confirm the change. Refresh the page before trying again.");
    } finally {
      setBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <Dialog open onClose={() => !busy && onClose()} fullWidth maxWidth="sm" aria-labelledby="assign-role-title">
      <Box component="form" onSubmit={submit} noValidate>
        <DialogTitle id="assign-role-title">{person ? `Give ${personName(person)} another role` : "Give access"}</DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2.5, pt: "12px !important" }}>
          {error ? <Alert severity="error">{error}</Alert> : null}

          {person ? null : (
            <Autocomplete
              options={matches}
              value={user}
              onChange={(_, value) => setUser(value)}
              inputValue={needle}
              onInputChange={(_, value) => setNeedle(value)}
              filterOptions={(options) => options}
              loading={searching}
              getOptionLabel={(option) => `${personName(option)} (${option.username})`}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              noOptionsText={needle.trim().length < 2 ? "Type at least two characters" : "No matching people"}
              renderOption={(props, option) => (
                <li {...props} key={option.id}>
                  <Box>
                    <Typography variant="body2">{personName(option)}</Typography>
                    <Typography variant="caption" color="text.secondary">{[option.email, option.username].filter(Boolean).join(" · ")}</Typography>
                  </Box>
                </li>
              )}
              renderInput={(params) => (
                <TextField
                  {...params}
                  autoFocus
                  label="Person"
                  placeholder="Search by name, email or username"
                  error={Boolean(searchError)}
                  helperText={searchError ?? "Can't find them? Close this and use Create user."}
                />
              )}
            />
          )}
          {self ? <Alert severity="warning">You can't change your own access. Ask another administrator.</Alert> : null}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }} id="assign-where-label">Where does it apply?</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={scope}
              aria-labelledby="assign-where-label"
              onChange={(_, value: AccessScope | null) => { if (value) setScope(value); }}
            >
              <ToggleButton value="SITE">One site</ToggleButton>
              <ToggleButton value="ORGANIZATION">An organization</ToggleButton>
              {canAssignPlatform ? <ToggleButton value="PLATFORM">Whole platform</ToggleButton> : null}
            </ToggleButtonGroup>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {scope === "SITE" && "The role works on this site only."}
              {scope === "ORGANIZATION" && "The role covers the organization, its sub-organizations and their sites."}
              {scope === "PLATFORM" && "The role covers every organization and site."}
            </Typography>
          </Box>

          {scope === "SITE" ? (
            <Autocomplete
              options={activeSites}
              value={site}
              onChange={(_, value) => setSite(value)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              noOptionsText="No sites found"
              renderInput={(params) => <TextField {...params} label="Site" />}
            />
          ) : null}
          {scope === "ORGANIZATION" ? (
            <Autocomplete
              options={activeOrganizations}
              value={organization}
              onChange={(_, value) => setOrganization(value)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              noOptionsText="No organizations found"
              renderInput={(params) => <TextField {...params} label="Organization" />}
            />
          ) : null}

          <TextField
            select
            label="Role"
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
            helperText={roleOptions.length ? undefined : "No roles can be given here."}
            SelectProps={{ MenuProps: { PaperProps: { sx: { maxWidth: 520 } } } }}
          >
            {roleOptions.map((role) => (
              <MenuItem key={role.id} value={String(role.id)} sx={{ display: "block", whiteSpace: "normal" }}>
                <Typography variant="body2">{role.name}</Typography>
                {role.description ? <Typography variant="caption" color="text.secondary">{role.description}</Typography> : null}
              </MenuItem>
            ))}
          </TextField>
          {duplicate ? <Alert severity="info">This person already has this role there.</Alert> : null}

          <TextField
            label="End date (optional)"
            type="date"
            value={endsOn}
            onChange={(event) => setEndsOn(event.target.value)}
            InputLabelProps={{ shrink: true }}
            inputProps={{ min: today }}
            helperText="Leave empty to keep access until it is removed."
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!ready || busy}>
            {busy ? "Saving…" : "Give access"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
