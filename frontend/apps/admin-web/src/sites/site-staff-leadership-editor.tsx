"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";

import type { Organization, StaffLeadershipAssignment, StaffLeadershipInput, StaffLeadershipRole } from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import { getOrganizationTree } from "@/app/organizations/actions";
import { getSiteStaffDirectorySettings } from "@/app/sites/staff-directory-actions";
import {
  createStaffLeadership,
  deleteStaffLeadership,
  listStaffLeadership,
} from "@/app/sites/staff-leadership-actions";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

const ROLES: { value: StaffLeadershipRole; label: string }[] = [
  { value: "DEAN", label: "Dean" },
  { value: "VICE_DEAN", label: "Vice Dean" },
  { value: "DIRECTOR", label: "Director" },
  { value: "DEPARTMENT_HEAD", label: "Department Head" },
  { value: "CHAIR", label: "Chair" },
  { value: "COORDINATOR", label: "Coordinator" },
  { value: "OTHER", label: "Other" },
];

const EXCLUSIVE_DEFAULTS = new Set<StaffLeadershipRole>(["DEAN", "DIRECTOR", "DEPARTMENT_HEAD", "CHAIR"]);

const emptyDraft = (): StaffLeadershipInput => ({
  organization: undefined,
  role: "DEAN",
  role_title: "",
  starts_on: null,
  ends_on: null,
  is_public: true,
  is_exclusive: true,
  sort_order: 0,
});

export function SiteStaffLeadershipEditor({
  siteId,
  profileId,
  readOnly = false,
}: {
  siteId: number;
  profileId: string;
  readOnly?: boolean;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<StaffLeadershipAssignment[]>([]);
  const [etags, setEtags] = useState<Record<string, string>>({});
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [scopeIds, setScopeIds] = useState<number[]>([]);
  const [draft, setDraft] = useState<StaffLeadershipInput>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  const scopedOrgs = useMemo(
    () => orgs.filter((row) => scopeIds.includes(row.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [orgs, scopeIds],
  );

  async function reload() {
    const listed = unwrap(await listStaffLeadership(siteId, profileId));
    setRows(listed.results);
    const next: Record<string, string> = {};
    listed.results.forEach((row) => {
      if (row.version != null) {
        next[row.id] = `"site-staff-leadership-${profileId}-${row.id}-v${row.version}"`;
      }
    });
    setEtags(next);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [tree, settings] = await Promise.all([
          getOrganizationTree(),
          getSiteStaffDirectorySettings(siteId),
        ]);
        if (cancelled) return;
        setOrgs(unwrap(tree).results);
        const envelope = unwrap(settings).data;
        setScopeIds(envelope.scope.organization_ids ?? []);
        await reload();
      } catch (cause) {
        if (!cancelled) setError(cause);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, profileId]);

  async function addAssignment() {
    setBusy(true);
    setError(null);
    try {
      const created = unwrap(await createStaffLeadership(siteId, profileId, draft));
      if (created.etag) setEtags((prev) => ({ ...prev, [created.data.id]: created.etag! }));
      setDraft(emptyDraft());
      await reload();
      toast.success("Leadership assignment added.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function removeAssignment(row: StaffLeadershipAssignment) {
    const etag = etags[row.id];
    if (!etag) return;
    setBusy(true);
    setError(null);
    try {
      unwrap(await deleteStaffLeadership(siteId, profileId, row.id, etag));
      await reload();
      toast.success("Leadership assignment removed.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box component="section" aria-labelledby="staff-leadership-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 640 }}>
      <Typography id="staff-leadership-form" variant="h6" component="h2">
        Leadership positions
      </Typography>
      <Typography color="text.secondary" variant="body2">
        Assign deans, directors and department heads for Organizations in this Site&apos;s authorized scope.
        Exclusive roles reject overlapping appointments for the same Organization.
      </Typography>
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {rows.length === 0 ? (
        <Alert severity="info">No leadership assignments yet.</Alert>
      ) : (
        <Stack spacing={1.5} component="ul" sx={{ m: 0, pl: 0, listStyle: "none" }}>
          {rows.map((row) => (
            <Box key={row.id} component="li" sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1 }}>
              <Typography fontWeight={600}>
                {row.role_title || row.role}
                {" · "}
                {row.organization_name || `Organization #${row.organization}`}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[
                  row.is_public ? "Public" : "Hidden",
                  row.is_exclusive ? "Exclusive" : "Shared",
                  row.starts_on ? `from ${row.starts_on}` : null,
                  row.ends_on ? `until ${row.ends_on}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
              {!readOnly && row.can_manage !== false ? (
                <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
                  <Button size="small" color="warning" disabled={busy} onClick={() => void removeAssignment(row)}>
                    Remove
                  </Button>
                </Box>
              ) : null}
            </Box>
          ))}
        </Stack>
      )}
      {!readOnly ? (
        <Stack spacing={1.5}>
          <TextField
            select
            label="Organization"
            value={draft.organization ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, organization: Number(e.target.value) }))}
            error={Boolean(fields.organization)}
            helperText={fields.organization ?? "Only Organizations in this Site scope are listed."}
            disabled={busy}
            fullWidth
            required
          >
            {scopedOrgs.map((org) => (
              <MenuItem key={org.id} value={org.id}>
                {org.name} ({org.code})
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Role"
            value={draft.role ?? "DEAN"}
            onChange={(e) => {
              const role = e.target.value as StaffLeadershipRole;
              setDraft((prev) => ({
                ...prev,
                role,
                is_exclusive: EXCLUSIVE_DEFAULTS.has(role),
              }));
            }}
            error={Boolean(fields.role)}
            helperText={fields.role}
            disabled={busy}
            fullWidth
            required
          >
            {ROLES.map((row) => (
              <MenuItem key={row.value} value={row.value}>
                {row.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Display title"
            value={draft.role_title ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, role_title: e.target.value }))}
            helperText="Optional. Defaults to the role label."
            disabled={busy}
            fullWidth
          />
          <TextField
            label="Starts on"
            type="date"
            value={draft.starts_on ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, starts_on: e.target.value || null }))}
            InputLabelProps={{ shrink: true }}
            disabled={busy}
            fullWidth
          />
          <TextField
            label="Ends on"
            type="date"
            value={draft.ends_on ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, ends_on: e.target.value || null }))}
            InputLabelProps={{ shrink: true }}
            error={Boolean(fields.ends_on)}
            helperText={fields.ends_on}
            disabled={busy}
            fullWidth
          />
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(draft.is_public)}
                onChange={(e) => setDraft((prev) => ({ ...prev, is_public: e.target.checked }))}
                disabled={busy}
              />
            }
            label="Show on public leadership listing"
          />
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(draft.is_exclusive)}
                onChange={(e) => setDraft((prev) => ({ ...prev, is_exclusive: e.target.checked }))}
                disabled={busy}
              />
            }
            label="Exclusive position (reject overlapping appointments)"
          />
          <Button
            variant="outlined"
            disabled={busy || !draft.organization || !draft.role}
            onClick={() => void addAssignment()}
          >
            Add leadership assignment
          </Button>
        </Stack>
      ) : null}
    </Box>
  );
}
