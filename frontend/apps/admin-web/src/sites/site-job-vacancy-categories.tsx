"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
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
import type { VacancyCategoryRecord } from "@uog/types";
import { FormErrorSummary } from "@uog/ui";
import { useCallback, useEffect, useState } from "react";

import {
  createSiteVacancyCategory,
  deleteSiteVacancyCategory,
  listSiteVacancyCategories,
  seedDefaultSiteVacancyCategories,
  updateSiteVacancyCategory,
} from "@/app/sites/job-vacancy-actions";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";

export function SiteJobVacancyCategories() {
  const { site } = useSiteAdmin();
  const [categories, setCategories] = useState<VacancyCategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [position, setPosition] = useState("0");

  // Edit dialog state
  const [editing, setEditing] = useState<VacancyCategoryRecord | null>(null);
  const [editName, setEditName] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPosition, setEditPosition] = useState("0");

  // Safe delete & reassignment dialog state
  const [deleting, setDeleting] = useState<VacancyCategoryRecord | null>(null);
  const [reassignTo, setReassignTo] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await listSiteVacancyCategories(site.id, { includeInactive: true });
    if (result.ok) {
      setCategories(result.data);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [site.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const parsedPos = Number(position);
    const result = await createSiteVacancyCategory(site.id, {
      name,
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      description,
      position: Number.isFinite(parsedPos) ? parsedPos : 0,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setName("");
    setSlug("");
    setDescription("");
    setPosition("0");
    setNotice(`Created category "${result.data.name}" (${result.data.slug}).`);
    void load();
  }

  async function onSeedDefaults() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await seedDefaultSiteVacancyCategories(site.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCategories(result.data);
    setNotice("Added recommended starter categories (Academic, Administrative, Technical, Research).");
  }

  function openEdit(cat: VacancyCategoryRecord) {
    setEditing(cat);
    setEditName(cat.name);
    setEditSlug(cat.slug);
    setEditDescription(cat.description);
    setEditPosition(String(cat.position));
  }

  async function onSaveEdit() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const parsedPos = Number(editPosition);
    // Keep slug stable unless explicitly changed by the administrator (AC03)
    const payload = {
      name: editName,
      description: editDescription,
      position: Number.isFinite(parsedPos) ? parsedPos : editing.position,
      ...(editSlug.trim() !== editing.slug ? { slug: editSlug.trim() } : {}),
    };
    const result = await updateSiteVacancyCategory(site.id, editing.id, payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEditing(null);
    setNotice(`Updated category "${result.data.name}".`);
    void load();
  }

  async function onToggleActive(cat: VacancyCategoryRecord) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await updateSiteVacancyCategory(site.id, cat.id, {
      is_active: !cat.is_active,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(
      result.data.is_active
        ? `Reactivated "${result.data.name}".`
        : `Deactivated "${result.data.name}". Existing vacancies keep their history.`,
    );
    void load();
  }

  async function onConfirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await deleteSiteVacancyCategory(
      site.id,
      deleting.id,
      deleting.vacancy_count > 0 ? reassignTo : undefined,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const reassigned = result.data.reassigned_count ?? 0;
    setNotice(
      reassigned > 0
        ? `Reassigned ${reassigned} vacancy record(s) and deleted "${deleting.name}".`
        : `Deleted category "${deleting.name}".`,
    );
    setDeleting(null);
    setReassignTo("");
    void load();
  }

  const fieldErrors = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);
  const reassignmentTargets = deleting
    ? categories.filter((c) => c.is_active && c.id !== deleting.id)
    : [];

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="Vacancy Categories"
        description={`Manage Site-scoped vacancy taxonomy for ${site.name}. Slugs remain stable when renaming unless explicitly changed.`}
      />

      {errorMessage ? (
        <Stack spacing={1.5}>
          <Alert severity="error">{errorMessage}</Alert>
          <FormErrorSummary title="Could not update category" errors={fieldErrors} />
        </Stack>
      ) : null}
      {notice ? <Alert severity="success">{notice}</Alert> : null}

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Stack component="form" spacing={2} onSubmit={onCreate} noValidate>
          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1}>
            <Typography variant="h6">Add category</Typography>
            <Button variant="outlined" size="small" disabled={busy} onClick={() => void onSeedDefaults()}>
              Add recommended categories
            </Button>
          </Stack>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
            <TextField
              label="Category name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={Boolean(fieldErrors.name)}
              helperText={fieldErrors.name ?? "e.g. Academic, Administrative, Technical, Research"}
              fullWidth
            />
            <TextField
              label="Slug (optional)"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              error={Boolean(fieldErrors.slug)}
              helperText={fieldErrors.slug ?? "Auto-generated from name; unique within this Site."}
              fullWidth
            />
            <TextField
              label="Display order"
              type="number"
              inputProps={{ min: 0 }}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              error={Boolean(fieldErrors.position)}
              helperText={fieldErrors.position}
              sx={{ minWidth: 140 }}
            />
          </Stack>
          <TextField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
          />
          <div>
            <Button type="submit" variant="contained" disabled={busy}>
              Create category
            </Button>
          </div>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Vacancy categories">
          <TableHead>
            <TableRow>
              <TableCell>Order</TableCell>
              <TableCell>Name</TableCell>
              <TableCell>Slug</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Vacancies</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    Loading categories…
                  </Typography>
                </TableCell>
              </TableRow>
            ) : categories.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    No vacancy categories configured yet. Create one above or add recommended starter categories.
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              categories.map((cat) => (
                <TableRow key={cat.id} hover>
                  <TableCell>{cat.position}</TableCell>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {cat.name}
                    </Typography>
                    {cat.description ? (
                      <Typography variant="caption" color="text.secondary">
                        {cat.description}
                      </Typography>
                    ) : null}
                  </TableCell>
                  <TableCell sx={{ fontFamily: "monospace" }}>{cat.slug}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={cat.is_active ? "Active" : "Inactive"}
                      color={cat.is_active ? "success" : "default"}
                    />
                  </TableCell>
                  <TableCell>{cat.vacancy_count}</TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button size="small" disabled={busy} onClick={() => openEdit(cat)}>
                        Edit
                      </Button>
                      <Button size="small" disabled={busy} onClick={() => void onToggleActive(cat)}>
                        {cat.is_active ? "Deactivate" : "Reactivate"}
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        disabled={busy}
                        onClick={() => {
                          setDeleting(cat);
                          setReassignTo("");
                        }}
                      >
                        Delete
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Category</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Category name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              fullWidth
            />
            <TextField
              label="Slug"
              value={editSlug}
              onChange={(e) => setEditSlug(e.target.value)}
              helperText="Leave unchanged to keep existing filter URLs and widget references stable."
              fullWidth
            />
            <TextField
              label="Display order"
              type="number"
              inputProps={{ min: 0 }}
              value={editPosition}
              onChange={(e) => setEditPosition(e.target.value)}
              fullWidth
            />
            <TextField
              label="Description"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="contained" disabled={busy} onClick={() => void onSaveEdit()}>
            Save category
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(deleting)} onClose={() => setDeleting(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Delete Category</DialogTitle>
        <DialogContent>
          {deleting ? (
            <Stack spacing={2} sx={{ pt: 1 }}>
              {deleting.vacancy_count > 0 ? (
                <>
                  <Alert severity="warning">
                    <strong>{deleting.name}</strong> is referenced by{" "}
                    <strong>{deleting.vacancy_count}</strong> vacancy record(s). Choose an active
                    replacement category to safely reassign them before deletion, or cancel and
                    deactivate it instead.
                  </Alert>
                  <TextField
                    select
                    label="Reassign vacancies to"
                    value={reassignTo}
                    onChange={(e) => setReassignTo(e.target.value)}
                    fullWidth
                  >
                    {reassignmentTargets.map((target) => (
                      <MenuItem key={target.id} value={target.id}>
                        {target.name} ({target.slug})
                      </MenuItem>
                    ))}
                  </TextField>
                </>
              ) : (
                <Typography>
                  Delete unused category <strong>{deleting.name}</strong> ({deleting.slug})?
                </Typography>
              )}
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={busy || Boolean(deleting && deleting.vacancy_count > 0 && !reassignTo)}
            onClick={() => void onConfirmDelete()}
          >
            {deleting && deleting.vacancy_count > 0 ? "Reassign and delete" : "Delete category"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
