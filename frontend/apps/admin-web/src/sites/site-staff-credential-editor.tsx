"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";

import type { StaffExperience, StaffExperienceInput, StaffQualification, StaffQualificationInput } from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import {
  createStaffExperience,
  createStaffQualification,
  deleteStaffExperience,
  deleteStaffQualification,
  listStaffExperiences,
  listStaffQualifications,
  reorderStaffExperiences,
  reorderStaffQualifications,
} from "@/app/sites/staff-credential-actions";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function etagFor(kind: "qualification" | "experience", profileId: string, row: { id: string; version?: number }) {
  if (row.version == null) return null;
  return `"site-staff-${kind}-${profileId}-${row.id}-v${row.version}"`;
}

export function SiteStaffCredentialEditor({
  siteId,
  profileId,
  canEdit,
  readOnly = false,
}: {
  siteId: number;
  profileId: string;
  canEdit: boolean;
  readOnly?: boolean;
}) {
  const toast = useToast();
  const disabled = readOnly || !canEdit;
  const [qualifications, setQualifications] = useState<StaffQualification[]>([]);
  const [experiences, setExperiences] = useState<StaffExperience[]>([]);
  const [qualDraft, setQualDraft] = useState<StaffQualificationInput>({ degree: "", field: "", institution: "", year_completed: null, verification_note: "" });
  const [expDraft, setExpDraft] = useState<StaffExperienceInput>({ employer: "", role_title: "", starts_on: null, ends_on: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  async function reload() {
    const [quals, exps] = await Promise.all([
      listStaffQualifications(siteId, profileId),
      listStaffExperiences(siteId, profileId),
    ]);
    setQualifications(unwrap(quals).results);
    setExperiences(unwrap(exps).results);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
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

  async function addQualification() {
    setBusy(true);
    setError(null);
    try {
      unwrap(await createStaffQualification(siteId, profileId, qualDraft));
      setQualDraft({ degree: "", field: "", institution: "", year_completed: null, verification_note: "" });
      await reload();
      toast.success("Qualification added.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function removeQualification(row: StaffQualification) {
    const etag = etagFor("qualification", profileId, row);
    if (!etag) return;
    setBusy(true);
    setError(null);
    try {
      unwrap(await deleteStaffQualification(siteId, profileId, row.id, etag));
      await reload();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function moveQualification(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= qualifications.length) return;
    const order = qualifications.map((row) => row.id);
    [order[index], order[next]] = [order[next], order[index]];
    setBusy(true);
    setError(null);
    try {
      setQualifications(unwrap(await reorderStaffQualifications(siteId, profileId, order)).results);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function addExperience() {
    setBusy(true);
    setError(null);
    try {
      unwrap(await createStaffExperience(siteId, profileId, expDraft));
      setExpDraft({ employer: "", role_title: "", starts_on: null, ends_on: null });
      await reload();
      toast.success("Experience added.");
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function removeExperience(row: StaffExperience) {
    const etag = etagFor("experience", profileId, row);
    if (!etag) return;
    setBusy(true);
    setError(null);
    try {
      unwrap(await deleteStaffExperience(siteId, profileId, row.id, etag));
      await reload();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function moveExperience(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= experiences.length) return;
    const order = experiences.map((row) => row.id);
    [order[index], order[next]] = [order[next], order[index]];
    setBusy(true);
    setError(null);
    try {
      setExperiences(unwrap(await reorderStaffExperiences(siteId, profileId, order)).results);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3}>
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {!canEdit ? (
        <Typography color="text.secondary" variant="body2">
          Only the stewarding Site may change qualifications and experience.
        </Typography>
      ) : null}

      <Box component="section" aria-labelledby="staff-qualifications-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxWidth: 640 }}>
        <Typography id="staff-qualifications-heading" variant="h6" component="h2">
          Qualifications
        </Typography>
        <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2 }}>
          {qualifications.map((row, index) => (
            <Box component="li" key={row.id}>
              <Typography fontWeight={600}>
                {row.degree}
                {row.field ? ` — ${row.field}` : ""}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[row.institution, row.year_completed].filter(Boolean).join(" · ")}
                {row.verification_note ? ` · ${row.verification_note}` : ""}
              </Typography>
              {!disabled ? (
                <Box sx={{ display: "flex", gap: 1, mt: 0.5 }}>
                  <Button size="small" disabled={busy || index === 0} onClick={() => void moveQualification(index, -1)}>Up</Button>
                  <Button size="small" disabled={busy || index === qualifications.length - 1} onClick={() => void moveQualification(index, 1)}>Down</Button>
                  <Button size="small" color="warning" disabled={busy} onClick={() => void removeQualification(row)}>Remove</Button>
                </Box>
              ) : null}
            </Box>
          ))}
        </Stack>
        {!disabled ? (
          <Stack spacing={1}>
            <TextField label="Degree / credential" value={qualDraft.degree ?? ""} onChange={(e) => setQualDraft((p) => ({ ...p, degree: e.target.value }))} error={Boolean(fields.degree)} helperText={fields.degree} disabled={busy} fullWidth required />
            <TextField label="Field of study" value={qualDraft.field ?? ""} onChange={(e) => setQualDraft((p) => ({ ...p, field: e.target.value }))} disabled={busy} fullWidth />
            <TextField label="Institution" value={qualDraft.institution ?? ""} onChange={(e) => setQualDraft((p) => ({ ...p, institution: e.target.value }))} disabled={busy} fullWidth />
            <TextField label="Completion year" type="number" value={qualDraft.year_completed ?? ""} onChange={(e) => setQualDraft((p) => ({ ...p, year_completed: e.target.value ? Number(e.target.value) : null }))} error={Boolean(fields.year_completed)} helperText={fields.year_completed} disabled={busy} fullWidth />
            <TextField label="Verification note" value={qualDraft.verification_note ?? ""} onChange={(e) => setQualDraft((p) => ({ ...p, verification_note: e.target.value }))} disabled={busy} fullWidth />
            <Button variant="outlined" disabled={busy || !(qualDraft.degree || "").trim()} onClick={() => void addQualification()}>Add qualification</Button>
          </Stack>
        ) : null}
      </Box>

      <Box component="section" aria-labelledby="staff-experience-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxWidth: 640 }}>
        <Typography id="staff-experience-heading" variant="h6" component="h2">
          Experience
        </Typography>
        <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2 }}>
          {experiences.map((row, index) => (
            <Box component="li" key={row.id}>
              <Typography fontWeight={600}>
                {row.role_title || "Role"}
                {row.employer ? ` — ${row.employer}` : ""}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[row.starts_on, row.ends_on || "present"].filter(Boolean).join(" → ")}
              </Typography>
              {!disabled ? (
                <Box sx={{ display: "flex", gap: 1, mt: 0.5 }}>
                  <Button size="small" disabled={busy || index === 0} onClick={() => void moveExperience(index, -1)}>Up</Button>
                  <Button size="small" disabled={busy || index === experiences.length - 1} onClick={() => void moveExperience(index, 1)}>Down</Button>
                  <Button size="small" color="warning" disabled={busy} onClick={() => void removeExperience(row)}>Remove</Button>
                </Box>
              ) : null}
            </Box>
          ))}
        </Stack>
        {!disabled ? (
          <Stack spacing={1}>
            <TextField label="Employer" value={expDraft.employer ?? ""} onChange={(e) => setExpDraft((p) => ({ ...p, employer: e.target.value }))} error={Boolean(fields.employer)} helperText={fields.employer} disabled={busy} fullWidth required />
            <TextField label="Role" value={expDraft.role_title ?? ""} onChange={(e) => setExpDraft((p) => ({ ...p, role_title: e.target.value }))} disabled={busy} fullWidth />
            <TextField label="Start date" type="date" InputLabelProps={{ shrink: true }} value={expDraft.starts_on ?? ""} onChange={(e) => setExpDraft((p) => ({ ...p, starts_on: e.target.value || null }))} error={Boolean(fields.starts_on)} disabled={busy} fullWidth />
            <TextField label="End date" type="date" InputLabelProps={{ shrink: true }} value={expDraft.ends_on ?? ""} onChange={(e) => setExpDraft((p) => ({ ...p, ends_on: e.target.value || null }))} error={Boolean(fields.ends_on)} helperText={fields.ends_on} disabled={busy} fullWidth />
            <Button variant="outlined" disabled={busy || !(expDraft.employer || "").trim()} onClick={() => void addExperience()}>Add experience</Button>
          </Stack>
        ) : null}
      </Box>
    </Stack>
  );
}
