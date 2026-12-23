"use client";

import { STAFF_SECTION_SX } from "@/sites/staff-profile-utils";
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

import type { Organization, StaffAffiliation, StaffAffiliationInput, StaffAffiliationType } from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import { getOrganizationTree } from "@/app/organizations/actions";
import { getSiteStaffDirectorySettings } from "@/app/sites/staff-directory-actions";
import {
  createStaffAffiliation,
  deleteStaffAffiliation,
  listStaffAffiliations,
  updateStaffAffiliation,
} from "@/app/sites/staff-affiliation-actions";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export const STAFF_AFFILIATION_TYPES: { value: StaffAffiliationType; label: string }[] = [
  { value: "PRIMARY_APPOINTMENT", label: "Primary appointment" },
  { value: "JOINT", label: "Joint" },
  { value: "SECONDARY", label: "Secondary" },
  { value: "VISITING", label: "Visiting" },
  { value: "ADJUNCT", label: "Adjunct" },
  { value: "RESEARCH", label: "Research center" },
  { value: "OTHER", label: "Other" },
];

const emptyDraft = (): StaffAffiliationInput => ({
  organization: undefined,
  is_primary: false,
  position: "",
  rank: "",
  affiliation_type: "OTHER",
  starts_on: null,
  ends_on: null,
  visibility: "PUBLIC",
  sort_order: 0,
});

export function SiteStaffAffiliationEditor({
  siteId,
  profileId,
  readOnly = false,
  drafts,
  onDraftsChange,
  onPendingChange,
}: {
  siteId: number;
  profileId?: string;
  readOnly?: boolean;
  drafts?: StaffAffiliationInput[];
  onDraftsChange?: (rows: StaffAffiliationInput[]) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const toast = useToast();
  const drafting = !profileId && Boolean(onDraftsChange);
  const [rows, setRows] = useState<StaffAffiliation[]>([]);
  const [etags, setEtags] = useState<Record<string, string>>({});
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [scopeIds, setScopeIds] = useState<number[]>([]);
  const [draft, setDraft] = useState<StaffAffiliationInput>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  const scopedOrgs = useMemo(
    () => orgs.filter((row) => scopeIds.includes(row.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [orgs, scopeIds],
  );
  const draftRows = drafts ?? [];

  useEffect(() => {
    onPendingChange?.(Boolean(draft.organization));
  }, [draft.organization, onPendingChange]);

  async function reload() {
    if (!profileId) return;
    const listed = unwrap(await listStaffAffiliations(siteId, profileId));
    setRows(listed.results);
    const next: Record<string, string> = {};
    listed.results.forEach((row) => {
      if (row.version != null) {
        next[row.id] = `"site-staff-affiliation-${profileId}-${row.id}-v${row.version}"`;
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
        if (profileId) await reload();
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

  async function addAffiliation() {
    if (drafting) {
      const next = [
        ...draftRows,
        {
          ...draft,
          is_primary: draftRows.length === 0 ? true : Boolean(draft.is_primary),
          sort_order: draftRows.length,
        },
      ];
      onDraftsChange?.(draft.is_primary ? next.map((row, index) => ({ ...row, is_primary: index === next.length - 1 })) : next);
      setDraft(emptyDraft());
      return;
    }
    if (!profileId) return;
    setBusy(true);
    setError(null);
    try {
      const created = unwrap(await createStaffAffiliation(siteId, profileId, draft));
      if (created.etag) setEtags((prev) => ({ ...prev, [created.data.id]: created.etag! }));
      setDraft(emptyDraft());
      await reload();
      toast.success("Affiliation added.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function endAffiliation(row: StaffAffiliation, index: number) {
    if (drafting) {
      onDraftsChange?.(draftRows.filter((_, position) => position !== index));
      return;
    }
    if (!profileId) return;
    const etag = etags[row.id];
    if (!etag) return;
    setBusy(true);
    setError(null);
    try {
      unwrap(await deleteStaffAffiliation(siteId, profileId, row.id, etag));
      await reload();
      toast.success("Affiliation removed.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function togglePrimary(row: StaffAffiliation, index: number) {
    if (drafting) {
      const makePrimary = !draftRows[index]?.is_primary;
      onDraftsChange?.(draftRows.map((item, position) => ({
        ...item,
        is_primary: position === index ? makePrimary : makePrimary ? false : item.is_primary,
      })));
      return;
    }
    if (!profileId) return;
    const etag = etags[row.id];
    if (!etag) return;
    setBusy(true);
    setError(null);
    try {
      const updated = unwrap(
        await updateStaffAffiliation(siteId, profileId, row.id, etag, { is_primary: !row.is_primary }),
      );
      if (updated.etag) setEtags((prev) => ({ ...prev, [row.id]: updated.etag! }));
      await reload();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const visibleRows: StaffAffiliation[] = drafting
    ? draftRows.map((row, index) => ({
        id: `draft-${index}`,
        staff_profile: "",
        organization: row.organization ?? 0,
        organization_name: scopedOrgs.find((org) => org.id === row.organization)?.name,
        is_primary: Boolean(row.is_primary),
        position: row.position ?? "",
        rank: row.rank ?? "",
        affiliation_type: row.affiliation_type ?? "OTHER",
        starts_on: row.starts_on ?? null,
        ends_on: row.ends_on ?? null,
        visibility: row.visibility ?? "PUBLIC",
        sort_order: row.sort_order ?? index,
      }))
    : rows;

  return (
    <Box component="section" aria-labelledby="staff-affiliation-form" sx={STAFF_SECTION_SX}>
      <Typography id="staff-affiliation-form" variant="h6" component="h2">
        Organization affiliations
      </Typography>
      <Typography color="text.secondary" variant="body2">
        Associate this profile with colleges, departments, research centers or offices in this Site&apos;s authorized
        Organization scope. Ending an affiliation does not delete the Staff profile.
      </Typography>
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {visibleRows.length === 0 ? (
        <Alert severity="info">No affiliations yet. Add at least one public affiliation so this person can appear in the public directory.</Alert>
      ) : (
        <Stack spacing={1.5} component="ul" sx={{ m: 0, pl: 0, listStyle: "none" }}>
          {visibleRows.map((row, index) => (
            <Box key={row.id} component="li" sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1 }}>
              <Typography fontWeight={600}>
                {row.organization_name || `Organization #${row.organization}`}
                {row.is_primary ? " · Primary" : ""}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[row.position, row.rank, row.affiliation_type, row.visibility].filter(Boolean).join(" · ")}
                {row.ends_on ? ` · ends ${row.ends_on}` : ""}
              </Typography>
              {!readOnly && row.can_manage !== false ? (
                <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
                  <Button size="small" disabled={busy} onClick={() => void togglePrimary(row, index)}>
                    {row.is_primary ? "Clear primary" : "Make primary"}
                  </Button>
                  <Button size="small" color="warning" disabled={busy} onClick={() => void endAffiliation(row, index)}>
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
            helperText={fields.organization ?? "Only organizations this site covers are listed."}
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
            label="Affiliation type"
            value={draft.affiliation_type ?? "OTHER"}
            onChange={(e) => setDraft((prev) => ({ ...prev, affiliation_type: e.target.value as StaffAffiliationType }))}
            disabled={busy}
            fullWidth
          >
            {STAFF_AFFILIATION_TYPES.map((row) => (
              <MenuItem key={row.value} value={row.value}>
                {row.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Position"
            value={draft.position ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, position: e.target.value }))}
            disabled={busy}
            fullWidth
          />
          <TextField
            label="Rank / designation"
            value={draft.rank ?? ""}
            onChange={(e) => setDraft((prev) => ({ ...prev, rank: e.target.value }))}
            disabled={busy}
            fullWidth
          />
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(draft.is_primary)}
                onChange={(e) => setDraft((prev) => ({ ...prev, is_primary: e.target.checked }))}
                disabled={busy}
              />
            }
            label="Primary affiliation"
          />
          <FormControlLabel
            control={
              <Switch
                checked={(draft.visibility ?? "PUBLIC") === "PUBLIC"}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, visibility: e.target.checked ? "PUBLIC" : "HIDDEN" }))
                }
                disabled={busy}
              />
            }
            label="Show on the public website"
          />
          <Button
            variant="outlined"
            disabled={busy || !draft.organization}
            onClick={() => void addAffiliation()}
          >
            Add affiliation
          </Button>
        </Stack>
      ) : null}
    </Box>
  );
}
