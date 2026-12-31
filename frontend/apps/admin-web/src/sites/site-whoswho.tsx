"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PageHeader } from "@/page-header";
import {
  createWhoProfile,
  deleteWhoProfile,
  getWhoProfile,
  listWhoProfiles,
  transitionWhoProfile,
  updateWhoProfile,
  type WhoProfile,
  type WhoProfileInput,
  type WhoProfileStatus,
  type WhoWorkflowAction,
} from "@/app/sites/whoswho-actions";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { sitePublicContentUrl } from "@/sites/site-public-content-url";
import { whoswhoAdminHref } from "@/sites/site-admin";

const CATEGORIES = [
  ["academic", "Distinguished academic"],
  ["alumni", "Distinguished alumni"],
  ["leadership", "University leadership"],
  ["staff", "Current or former staff"],
  ["researcher", "Distinguished researcher"],
  ["partner", "Institutional partner"],
  ["community", "Community contributor"],
  ["other", "Other distinguished individual"],
] as const;

const STATUS_LABEL: Record<WhoProfileStatus, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  APPROVED: "Approved",
  PUBLISHED: "Published",
  RETURNED: "Returned",
  REJECTED: "Rejected",
};

const EMPTY: WhoProfileInput = {
  full_name: "",
  professional_title: "",
  category: "other",
  affiliation: "",
  headline: "",
  short_biography: "",
  biography: "",
  achievements: "",
  contributions: "",
  applicant_email: "",
  applicant_phone: "",
  consent_to_publish: false,
  featured: false,
  featured_order: 0,
};

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "The Who's Who request could not be completed.";
}

function statusColor(status: WhoProfileStatus): "default" | "warning" | "info" | "success" | "error" {
  if (status === "PUBLISHED") return "success";
  if (status === "APPROVED") return "info";
  if (status === "IN_REVIEW" || status === "RETURNED") return "warning";
  if (status === "REJECTED") return "error";
  return "default";
}

export function SiteWhoWhoList() {
  const { site, permissions } = useSiteAdmin();
  const canManage = permissions.includes("sites.update");
  const canReview = canManage || permissions.includes("whoswho.review");
  const canApprove = canManage || permissions.includes("whoswho.approve");
  const canPublish = canManage || permissions.includes("whoswho.publish");
  const [rows, setRows] = useState<WhoProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const publicUrl = sitePublicContentUrl(site, "/whoswho");

  async function refresh() {
    const result = await listWhoProfiles(site.id);
    if (!result.ok) {
      setError(errorText(result.error));
      return;
    }
    setError(null);
    setRows(result.data);
  }

  useEffect(() => {
    void refresh();
  }, [site.id]);

  async function run(row: WhoProfile, action: WhoWorkflowAction) {
    const result = await transitionWhoProfile(site.id, row.id, action, notes[row.id] ?? "");
    if (!result.ok) setError(errorText(result.error));
    else await refresh();
  }

  return (
    <Stack spacing={2}>
      <PageHeader
        title="Who's Who"
        description="Review applications, approve biographies, then publish them to the public directory."
        actions={(
          <Stack direction="row" spacing={1}>
            {publicUrl ? <Button href={publicUrl} target="_blank" rel="noopener noreferrer" variant="outlined">Open public directory</Button> : null}
            {canManage ? <Button component={Link} href={whoswhoAdminHref(site.id, "/new")} variant="contained">Add profile</Button> : null}
          </Stack>
        )}
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {rows.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography>No Who's Who profiles yet.</Typography>
        </Paper>
      ) : rows.map((row) => (
        <Paper key={row.id} variant="outlined" sx={{ p: 2, overflowWrap: "anywhere" }}>
          <Stack spacing={1.5}>
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}>
              <Box>
                <Typography fontWeight={700}>{row.full_name}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {row.professional_title || row.category_label}{row.affiliation ? ` · ${row.affiliation}` : ""}
                </Typography>
                {row.reference_number ? <Typography variant="body2">Reference {row.reference_number}</Typography> : null}
                {row.applicant_email ? <Typography variant="body2" color="text.secondary">{row.applicant_email}</Typography> : null}
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
                  <Chip size="small" label={STATUS_LABEL[row.status]} color={statusColor(row.status)} />
                  {row.status === "IN_REVIEW" ? <Chip size="small" label={row.reviewed ? "Reviewed" : "Awaiting review"} /> : null}
                  {row.featured ? <Chip size="small" label="Featured" /> : null}
                </Stack>
              </Box>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Button component={Link} href={whoswhoAdminHref(site.id, `/${row.id}`)} size="small">Review</Button>
                {canManage && (row.status === "DRAFT" || row.status === "RETURNED") ? (
                  <Button size="small" onClick={() => void run(row, "submit")}>Submit for review</Button>
                ) : null}
                {row.status === "IN_REVIEW" ? (
                  <>
                    {canReview ? <Button size="small" onClick={() => void run(row, "review")}>Mark reviewed</Button> : null}
                    {canApprove ? <Button size="small" disabled={!row.reviewed} onClick={() => void run(row, "approve")}>Approve</Button> : null}
                    {canReview ? <Button size="small" onClick={() => void run(row, "return")}>Return</Button> : null}
                    {canApprove ? <Button size="small" color="warning" onClick={() => void run(row, "reject")}>Reject</Button> : null}
                  </>
                ) : null}
                {canPublish && row.status === "APPROVED" ? <Button size="small" onClick={() => void run(row, "publish")}>Publish</Button> : null}
                {canPublish && row.status === "PUBLISHED" ? <Button size="small" onClick={() => void run(row, "unpublish")}>Unpublish</Button> : null}
                {canManage ? (
                  <Button
                    size="small"
                    color="error"
                    onClick={async () => {
                      const result = await deleteWhoProfile(site.id, row.id);
                      if (!result.ok) setError(errorText(result.error));
                      else await refresh();
                    }}
                  >
                    Delete
                  </Button>
                ) : null}
              </Stack>
            </Box>
            {row.status === "IN_REVIEW" || row.status === "RETURNED" ? (
              <TextField
                label="Review notes"
                value={notes[row.id] ?? row.review_notes}
                onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                multiline
                minRows={2}
              />
            ) : null}
            {row.review_notes && row.status !== "IN_REVIEW" ? (
              <Typography variant="body2" color="text.secondary">Notes: {row.review_notes}</Typography>
            ) : null}
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

export function SiteWhoWhoEditor({ profileId }: { profileId?: string }) {
  const { site, permissions } = useSiteAdmin();
  const router = useRouter();
  const [values, setValues] = useState<WhoProfileInput>(EMPTY);
  const [status, setStatus] = useState<WhoProfileStatus>("DRAFT");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const locked = status === "PUBLISHED" || status === "REJECTED";

  useEffect(() => {
    if (!profileId) return;
    void getWhoProfile(site.id, profileId).then((result) => {
      if (!result.ok) {
        setError(errorText(result.error));
        return;
      }
      const row = result.data;
      setStatus(row.status);
      setValues({
        full_name: row.full_name,
        slug: row.slug,
        professional_title: row.professional_title,
        category: row.category,
        affiliation: row.affiliation,
        headline: row.headline,
        short_biography: row.short_biography,
        biography: row.biography,
        achievements: row.achievements,
        contributions: row.contributions,
        education: row.education,
        career: row.career,
        applicant_email: row.applicant_email,
        applicant_phone: row.applicant_phone,
        consent_to_publish: row.consent_to_publish,
        featured: row.featured,
        featured_order: row.featured_order,
      });
    });
  }, [profileId, site.id]);

  function set<K extends keyof WhoProfileInput>(key: K, value: WhoProfileInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    const payload = status === "PUBLISHED" ? { featured: values.featured, featured_order: values.featured_order } : values;
    const result = profileId
      ? await updateWhoProfile(site.id, profileId, payload)
      : await createWhoProfile(site.id, values);
    setSaving(false);
    if (!result.ok) {
      setError(errorText(result.error));
      return;
    }
    router.push(whoswhoAdminHref(site.id));
    router.refresh();
  }

  if (!permissions.includes("sites.update")) {
    return <Alert severity="warning">Only a Site administrator can create or edit Who's Who profiles.</Alert>;
  }

  return (
    <Stack spacing={2} component="form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <PageHeader
        title={profileId ? "Who's Who profile" : "Add Who's Who profile"}
        description="A saved profile stays private until it is reviewed, approved, and published."
        actions={<Button component={Link} href={whoswhoAdminHref(site.id)}>Back to profiles</Button>}
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {profileId ? <Chip size="small" label={STATUS_LABEL[status]} sx={{ alignSelf: "flex-start" }} /> : null}
      {status === "APPROVED" ? <Alert severity="info">Changing the biography returns this profile to review.</Alert> : null}
      {locked ? <Alert severity="info">Unpublish this profile before changing the biography.</Alert> : null}
      <TextField label="Full name" value={values.full_name} onChange={(event) => set("full_name", event.target.value)} required disabled={locked} />
      <TextField label="Professional title" value={values.professional_title ?? ""} onChange={(event) => set("professional_title", event.target.value)} disabled={locked} />
      <TextField select label="Category" value={values.category ?? "other"} onChange={(event) => set("category", event.target.value)} disabled={locked}>
        {CATEGORIES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      <TextField label="Affiliation" value={values.affiliation ?? ""} onChange={(event) => set("affiliation", event.target.value)} disabled={locked} />
      <TextField label="Headline" value={values.headline ?? ""} onChange={(event) => set("headline", event.target.value)} disabled={locked} />
      <TextField label="Applicant email" value={values.applicant_email ?? ""} onChange={(event) => set("applicant_email", event.target.value)} disabled={locked} />
      {values.applicant_email ? (
        <FormControlLabel
          control={<Switch checked={Boolean(values.consent_to_publish)} onChange={(event) => set("consent_to_publish", event.target.checked)} disabled={locked} />}
          label="The applicant has consented to publishing this biography"
        />
      ) : null}
      <TextField label="Short biography" value={values.short_biography ?? ""} onChange={(event) => set("short_biography", event.target.value)} multiline minRows={3} disabled={locked} />
      <TextField label="Biography" value={values.biography ?? ""} onChange={(event) => set("biography", event.target.value)} multiline minRows={6} disabled={locked} />
      <TextField label="Achievements" value={values.achievements ?? ""} onChange={(event) => set("achievements", event.target.value)} multiline minRows={3} disabled={locked} />
      <TextField label="Contributions" value={values.contributions ?? ""} onChange={(event) => set("contributions", event.target.value)} multiline minRows={3} disabled={locked} />
      <FormControlLabel
        control={<Switch checked={Boolean(values.featured)} onChange={(event) => set("featured", event.target.checked)} disabled={status !== "PUBLISHED" && status !== "APPROVED"} />}
        label="Feature on the Who's Who homepage"
      />
      <Stack direction="row" spacing={1}>
        <Button type="submit" variant="contained" disabled={saving || !values.full_name.trim() || status === "REJECTED"}>{saving ? "Saving…" : "Save profile"}</Button>
        <Button component={Link} href={whoswhoAdminHref(site.id)}>Cancel</Button>
      </Stack>
    </Stack>
  );
}
