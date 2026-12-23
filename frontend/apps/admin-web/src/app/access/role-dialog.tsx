"use client";

import { useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import { createRole, replaceRolePermissions, updateRole } from "@/app/access/actions";
import type { PermissionDefinition, RoleDefinition } from "@/app/access/actions";

import { failureText, groupPermissions, riskTone, roleCodeFromName } from "./access-shared";

export interface RoleDialogProps {
  /** null creates a new custom role. */
  role: RoleDefinition | null;
  permissions: PermissionDefinition[];
  canCreate: boolean;
  canUpdate: boolean;
  canSetPermissions: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

export function RoleDialog({ role, permissions, canCreate, canUpdate, canSetPermissions, onClose, onSaved }: RoleDialogProps) {
  const creating = role === null;
  const builtIn = role?.is_system ?? false;
  const editableDetails = creating ? canCreate : !builtIn && canUpdate;
  const editablePermissions = !builtIn && canSetPermissions;
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [active, setActive] = useState(role?.is_active ?? true);
  const [selected, setSelected] = useState<string[]>(role?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => {
    const held = new Set(role?.permissions ?? []);
    // Read-only views list what the role holds; editors list everything grantable.
    return permissions.filter((permission) => permission.is_active && (editablePermissions || held.has(permission.code)));
  }, [permissions, role, editablePermissions]);
  const groups = useMemo(() => groupPermissions(visible), [visible]);
  const code = creating ? roleCodeFromName(name) : role.code;

  function toggle(codes: string[], on: boolean) {
    setSelected((current) => on ? [...new Set([...current, ...codes])] : current.filter((item) => !codes.includes(item)));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    if (!trimmedName) { setError("Enter a role name."); return; }
    if (creating && !code) { setError("Start the role name with a letter."); return; }
    setBusy(true);
    setError(null);
    try {
      let roleCode = role?.code ?? code!;
      if (creating) {
        const created = await createRole({ code: roleCode, name: trimmedName, description: description.trim() });
        if (!created.ok) { setError(failureText(created.error)); return; }
        roleCode = created.data.code;
      } else if (editableDetails && (trimmedName !== role.name || description.trim() !== role.description || active !== role.is_active)) {
        const updated = await updateRole(roleCode, { name: trimmedName, description: description.trim(), is_active: active });
        if (!updated.ok) { setError(failureText(updated.error)); return; }
      }
      if (editablePermissions && !sameSet(selected, role?.permissions ?? [])) {
        const saved = await replaceRolePermissions(roleCode, selected);
        if (!saved.ok) {
          setError(creating
            ? `The role was created, but its permissions were not saved. ${failureText(saved.error)}`
            : failureText(saved.error));
          return;
        }
      }
      onSaved(creating ? `Role "${trimmedName}" created.` : `Role "${trimmedName}" saved.`);
    } catch {
      setError("Could not confirm the change. Refresh the page before trying again.");
    } finally {
      setBusy(false);
    }
  }

  const readOnly = !editableDetails && !editablePermissions;
  const title = creating ? "New role" : readOnly ? role.name : `Edit ${role.name}`;

  return (
    <Dialog open onClose={() => !busy && onClose()} fullWidth maxWidth="md" aria-labelledby="role-dialog-title">
      <Box component="form" onSubmit={save} noValidate>
        <DialogTitle id="role-dialog-title">{title}</DialogTitle>
        <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {builtIn ? (
            <Alert severity="info">
              This is a built-in role, so its permissions can't be changed. Create a new role if you need a different set.
            </Alert>
          ) : null}

          {editableDetails ? (
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 2fr" }, gap: 2 }}>
              <TextField
                autoFocus
                required
                label="Role name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                inputProps={{ maxLength: 120 }}
              />
              <TextField
                label="Description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What people with this role do"
              />
            </Box>
          ) : role?.description ? (
            <Typography color="text.secondary">{role.description}</Typography>
          ) : null}
          {!creating && editableDetails ? (
            <FormControlLabel
              control={<Switch checked={active} onChange={(event) => setActive(event.target.checked)} />}
              label={active ? "Active — can be given to people" : "Inactive — can't be given, and people who have it lose its permissions"}
            />
          ) : null}

          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {editablePermissions ? "What can people with this role do?" : "What this role allows"}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {editablePermissions
                ? `${selected.length} permission${selected.length === 1 ? "" : "s"} selected.`
                : `${visible.length} permission${visible.length === 1 ? "" : "s"}.`}
            </Typography>
            {groups.length === 0 ? (
              <Typography color="text.secondary">{editablePermissions ? "No permissions are available." : "This role has no permissions."}</Typography>
            ) : (
              <Box sx={{ display: "grid", gap: 1.5 }}>
                {groups.map(([area, items]) => {
                  const codes = items.map((item) => item.code);
                  const chosen = codes.filter((item) => selected.includes(item)).length;
                  return (
                    <Box key={area} component="fieldset" sx={{ border: 1, borderColor: "divider", borderRadius: 2, m: 0, px: 2, py: 1.25 }}>
                      <Box component="legend" sx={{ px: 0.5 }}>
                        {editablePermissions ? (
                          <FormControlLabel
                            sx={{ mr: 0 }}
                            control={(
                              <Checkbox
                                size="small"
                                checked={chosen === codes.length}
                                indeterminate={chosen > 0 && chosen < codes.length}
                                onChange={(event) => toggle(codes, event.target.checked)}
                                inputProps={{ "aria-label": `All ${area} permissions` }}
                              />
                            )}
                            label={<Typography variant="subtitle2">{area}</Typography>}
                          />
                        ) : (
                          <Typography variant="subtitle2">{area}</Typography>
                        )}
                      </Box>
                      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 2, rowGap: 0.5 }}>
                        {items.map((permission) => {
                          const label = (
                            <Box sx={{ py: 0.25 }}>
                              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                                <Typography variant="body2">{permission.name}</Typography>
                                {riskTone(permission.risk) !== "default" ? (
                                  <Chip size="small" variant="outlined" color={riskTone(permission.risk)} label={`${permission.risk.toLowerCase()} risk`} sx={{ height: 20 }} />
                                ) : null}
                              </Box>
                              {permission.description ? <Typography variant="caption" color="text.secondary">{permission.description}</Typography> : null}
                            </Box>
                          );
                          return editablePermissions ? (
                            <FormControlLabel
                              key={permission.code}
                              sx={{ alignItems: "flex-start", m: 0 }}
                              control={(
                                <Checkbox
                                  size="small"
                                  checked={selected.includes(permission.code)}
                                  onChange={(event) => toggle([permission.code], event.target.checked)}
                                />
                              )}
                              label={label}
                            />
                          ) : (
                            <Box key={permission.code}>{label}</Box>
                          );
                        })}
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          {readOnly ? (
            <Button variant="contained" onClick={onClose}>Close</Button>
          ) : (
            <>
              <Button onClick={onClose} disabled={busy}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={busy}>
                {busy ? "Saving…" : creating ? "Create role" : "Save changes"}
              </Button>
            </>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
}
