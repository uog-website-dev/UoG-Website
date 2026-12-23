"use client";

import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import PublishIcon from "@mui/icons-material/Publish";
import UnpublishedOutlinedIcon from "@mui/icons-material/UnpublishedOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ApiError } from "@uog/api-client";
import type { SiteStaffProfile, StaffProfileCategory, StaffProfileStatus } from "@uog/types";
import { ConfirmDialog, DataTable, Pagination, SelectFilter, TextFilter, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { DateCell, RowActions, RowIconAction, RowMoreMenu, StatusChip, TitleCell } from "@/admin/list-table";
import type { RowMenuAction, StatusTone } from "@/admin/list-table";
import { listSiteStaffProfiles, staffProfileWorkflow } from "@/app/sites/staff-profile-actions";
import { useSiteQuery } from "@/data/query-cache";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";
import { sitePublicContentUrl } from "@/sites/site-public-content-url";
import { normalizeStaffApiError, staffErrorMessage } from "@/sites/staff-error";
import {
  STAFF_CATEGORY_LABELS,
  STAFF_STATUS_LABELS,
  staffInitials,
  staffOrganizationName,
  staffPhotoSrc,
  staffProfileEtag,
} from "@/sites/staff-profile-utils";
import { SiteStaffProfileEditorPage } from "./site-staff-profile-editor";
import { SiteStaffProfileWizard } from "./site-staff-profile-wizard";

const PAGE_SIZE = 20;
const STATUS_TONES: Record<StaffProfileStatus, StatusTone> = {
  DRAFT: "default",
  PUBLISHED: "success",
  ARCHIVED: "warning",
};

type StaffAction = "publish" | "unpublish" | "archive";

const ACTION_TEXT: Record<StaffAction, { done: string; failed: string }> = {
  publish: { done: "Profile published.", failed: "The profile could not be published." },
  unpublish: { done: "Profile moved back to draft.", failed: "The profile could not be unpublished." },
  archive: { done: "Profile archived.", failed: "The profile could not be archived." },
};

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function profileName(profile: SiteStaffProfile): string {
  return profile.display_name || profile.full_name || "Untitled profile";
}

export function SiteStaffDirectoryList() {
  const { site } = useSiteAdmin();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ profile: SiteStaffProfile; action: "unpublish" | "archive" } | null>(null);

  const appliedSearch = useDebouncedValue(search);
  const listed = useSiteQuery(
    site.id,
    "staff-profiles",
    { search: appliedSearch, status, category, page, refresh },
    async () =>
      unwrap(await listSiteStaffProfiles(site.id, {
        search: appliedSearch || undefined,
        status: status || undefined,
        category: category || undefined,
        page,
        page_size: PAGE_SIZE,
      })),
  );

  const editHref = (profile: SiteStaffProfile) => `${staffAdminHref(site.id)}/${profile.id}/edit`;
  const previewHref = (profile: SiteStaffProfile) => `${staffAdminHref(site.id)}/${profile.id}/preview`;

  async function runAction(profile: SiteStaffProfile, action: StaffAction) {
    setBusyId(profile.id);
    setError(null);
    const result = await staffProfileWorkflow(site.id, profile.id, action, staffProfileEtag(profile));
    setBusyId(null);
    setConfirming(null);
    if (!result.ok) {
      const apiError = normalizeStaffApiError(result.error);
      if (apiError?.status === 412) {
        setError("Someone else changed this profile. The list has been refreshed; try again.");
        setRefresh((value) => value + 1);
        return;
      }
      setError(staffErrorMessage(result.error) ?? ACTION_TEXT[action].failed);
      return;
    }
    toast.success(ACTION_TEXT[action].done);
    setRefresh((value) => value + 1);
  }

  const rows = listed.data?.results ?? [];
  const count = listed.data?.count ?? 0;
  const filtered = Boolean(appliedSearch || status || category);
  const listError = listed.error ? normalizeStaffApiError(listed.error) ?? new ApiError("Staff profiles could not be loaded.", 0) : null;

  const columns: TableColumn<SiteStaffProfile>[] = [
    {
      field: "full_name",
      header: "Name",
      wrap: true,
      minWidth: 260,
      render: (profile) => {
        const name = profileName(profile);
        return (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
            <Avatar
              src={staffPhotoSrc(profile.photo_url)}
              alt=""
              sx={{ width: 36, height: 36, fontSize: "0.85rem", bgcolor: "action.selected", color: "text.primary" }}
            >
              {staffInitials(name)}
            </Avatar>
            <TitleCell
              title={name}
              href={editHref(profile)}
              secondary={profile.professional_title || "No job title yet"}
              badges={profile.can_edit_canonical ? null : (
                <Chip size="small" variant="outlined" label="Shared" title="Owned by another site. You can view it but not change it." />
              )}
            />
          </Box>
        );
      },
    },
    {
      field: "organization",
      header: "Organization",
      wrap: true,
      minWidth: 160,
      render: (profile) => staffOrganizationName(profile) ?? (
        <Typography variant="body2" color="text.secondary" component="span">—</Typography>
      ),
    },
    {
      field: "category",
      header: "Category",
      render: (profile) => STAFF_CATEGORY_LABELS[profile.category] ?? profile.category,
    },
    {
      field: "status",
      header: "Status",
      render: (profile) => (
        <StatusChip label={STAFF_STATUS_LABELS[profile.status] ?? profile.status} tone={STATUS_TONES[profile.status] ?? "default"} />
      ),
    },
    {
      field: "updated_at",
      header: "Last updated",
      render: (profile) => <DateCell value={profile.updated_at} />,
    },
  ];

  function renderActions(profile: SiteStaffProfile) {
    const name = profileName(profile);
    const canChange = profile.can_edit_canonical;
    const busy = busyId === profile.id;
    const publicHref = profile.status === "PUBLISHED" && profile.slug ? sitePublicContentUrl(site, `/staff/${profile.slug}`) : null;
    const menu: RowMenuAction[] = [
      { key: "preview", label: "Preview", icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => router.push(previewHref(profile)) },
    ];
    if (canChange && profile.status === "DRAFT") {
      menu.push({ key: "publish", label: "Publish", icon: <PublishIcon fontSize="small" />, disabled: busy, onClick: () => void runAction(profile, "publish") });
    }
    if (canChange && profile.status === "PUBLISHED") {
      menu.push({ key: "unpublish", label: "Unpublish", icon: <UnpublishedOutlinedIcon fontSize="small" />, disabled: busy, onClick: () => setConfirming({ profile, action: "unpublish" }) });
    }
    if (canChange && profile.status !== "ARCHIVED") {
      menu.push({ key: "archive", label: "Archive", icon: <ArchiveOutlinedIcon fontSize="small" />, color: "error", disabled: busy, onClick: () => setConfirming({ profile, action: "archive" }) });
    }
    return (
      <RowActions
        title={name}
        primary={(
          <Button component={Link} href={editHref(profile)} size="small" variant="outlined" aria-label={`${canChange ? "Edit" : "View"} ${name}`}>
            {canChange ? "Edit" : "View"}
          </Button>
        )}
        secondary={<>
          {publicHref ? (
            <RowIconAction label={`View ${name} on the website`} tooltip="View on the public website" icon={<OpenInNewIcon fontSize="small" />} href={publicHref} external />
          ) : null}
          <RowMoreMenu title={name} actions={menu} />
        </>}
      />
    );
  }

  const confirmText = confirming?.action === "archive"
    ? {
      title: "Archive this profile?",
      description: "The profile is removed from the public directory and can no longer be published. Its history is kept.",
      label: "Archive profile",
    }
    : {
      title: "Unpublish this profile?",
      description: "The profile is removed from the public directory and returns to draft. You can publish it again later.",
      label: "Unpublish",
    };

  return (
    <Stack spacing={3}>
      <SiteStaffDirectoryNav title="Staff Directory" description="Profiles of faculty and staff shown in this site's public directory." />
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          role="search"
          aria-label="Staff filters"
          sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}
        >
          <TextFilter label="Search" placeholder="Name, job title or staff ID" value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SelectFilter
            label="Status"
            allLabel="All statuses"
            value={status}
            onChange={(value) => { setStatus(value); setPage(1); }}
            options={(Object.keys(STAFF_STATUS_LABELS) as StaffProfileStatus[]).map((code) => ({ value: code, label: STAFF_STATUS_LABELS[code] }))}
          />
          <SelectFilter
            label="Category"
            allLabel="All categories"
            value={category}
            onChange={(value) => { setCategory(value); setPage(1); }}
            options={(Object.keys(STAFF_CATEGORY_LABELS) as StaffProfileCategory[]).map((code) => ({ value: code, label: STAFF_CATEGORY_LABELS[code] }))}
          />
        </Box>
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<SiteStaffProfile>
            caption="Staff profiles"
            columns={columns}
            rows={rows}
            getRowKey={(profile) => profile.id}
            renderActions={renderActions}
            loading={!listed.data && !listed.error}
            error={listed.data ? null : listError}
            onRetry={() => setRefresh((value) => value + 1)}
            emptyState={(
              <Box sx={{ p: 3, display: "grid", gap: 1.5, justifyItems: "start" }}>
                <Typography role="status" color="text.secondary">
                  {filtered ? "No profiles match these filters." : "There are no staff profiles yet."}
                </Typography>
                {filtered ? null : (
                  <Button component={Link} href={staffAdminHref(site.id, "/new")} variant="contained" size="small">Add the first profile</Button>
                )}
              </Box>
            )}
          />
        </Box>
        {count > 0 ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: 1 }}>
            <Pagination page={page} count={count} pageSize={PAGE_SIZE} onPageChange={setPage} label="Staff pagination" />
          </Box>
        ) : null}
      </Paper>
      <ConfirmDialog
        open={confirming !== null}
        title={confirmText.title}
        description={confirmText.description}
        confirmLabel={confirmText.label}
        confirmColor={confirming?.action === "archive" ? "error" : "primary"}
        pending={busyId !== null}
        onConfirm={() => { if (confirming) void runAction(confirming.profile, confirming.action); }}
        onCancel={() => { if (busyId === null) setConfirming(null); }}
      >
        {confirming ? <Typography variant="body2" sx={{ fontWeight: 600 }}>{profileName(confirming.profile)}</Typography> : null}
      </ConfirmDialog>
    </Stack>
  );
}

export function SiteStaffDirectoryNew() {
  const { site } = useSiteAdmin();
  return <SiteStaffProfileWizard siteId={site.id} />;
}

export { SiteStaffProfileEditorPage };
