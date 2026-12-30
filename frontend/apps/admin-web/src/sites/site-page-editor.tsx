"use client";

/**
 * Full-page Page create/edit screen (WordPress-style, not a modal).
 */
import {useSiteDraftGuard, useSiteOperationGuard} from "./site-draft-guard";
import { useEffect, useState } from "react";
import Link from "next/link";
import { EditorSearchFields } from "./editor-search-fields";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import MenuItem from "@mui/material/MenuItem";
import Skeleton from "@mui/material/Skeleton";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { validateVisualLayout } from "@uog/types";
import type { VisualLayout } from "@uog/types";
import { ApiError } from "@uog/api-client";
import dynamic from "next/dynamic";
import { PublicPageView, useConfirmDialog, useToast } from "@uog/ui";
import type { PublicPageDocument } from "@uog/ui";
import { useRouter } from "next/navigation";

import { listSiteSidebars } from "@/app/sites/sidebar-actions";
import type { SidebarRecord } from "@/app/sites/sidebar-actions";
import { editorHtmlFromPageBlocks, pageBlocksNeedBuilder, richTextBlocksFromHtml, richTextIsEmpty } from "@/sites/page-rich-content";
import {
  createSitePage,
  deleteSitePage,
  duplicateSitePage,
  getSitePage,
  loadSitePages,
  transitionSitePage,
  updateSitePage,
} from "@/app/sites/page-actions";
import type {
  SitePageBlock,
  SitePageRecord,
} from "@/app/sites/page-actions";
import { unwrap } from "@/organizations/contract";
import { APP_BASE_PATH } from "@/base-path";
import type { TitleBannerStyle } from "@uog/types";
import { TitleBannerOverrideSection, titleBannerFromMetadata } from "./title-banner-override";

const SharedRichTextEditor = dynamic(
  () => import("@/sites/rich-text-editor").then((module) => module.RichTextEditor),
  { loading: () => <Box role="status" aria-label="Loading content editor" sx={{ minHeight: 360 }}><Skeleton aria-hidden variant="rounded" height={360} /></Box> },
);

export interface PageLanguages {
  defaultLanguage: string;
  enabled: readonly string[];
}

const PAGE_LAYOUTS = {
  FULL_WIDTH: "Full Width",
  LEFT_SIDEBAR: "Left Sidebar",
  RIGHT_SIDEBAR: "Right Sidebar",
} as const;
function shellLayout(value?: string) {
  return value && Object.hasOwn(PAGE_LAYOUTS, value) ? value : "FULL_WIDTH";
}

interface PageForm {
  sidebar: string;
  layout: string;
  title: string;
  slug: string;
  parent: string;
  locale: string;
  visibility: SitePageRecord["visibility"];
  metadata: Record<string, unknown>;
  seoTitle: string;
  seoDescription: string;
  seoImage: string;
  seoExtra: Record<string, unknown>;
  blocks: SitePageBlock[];
  bannerOverride: TitleBannerStyle | null;
}

const PERMISSIONS = {
  view: "content.pages.view",
  create: "content.pages.create",
  update: "content.pages.update",
} as const;

function seoPreview(seo: Record<string, unknown> | undefined): PublicPageDocument["seo"] {
  return {
    title: typeof seo?.meta_title === "string" ? seo.meta_title : "",
    description: typeof seo?.meta_description === "string" ? seo.meta_description : "",
  };
}

function emptyForm(locale = "en"): PageForm {
  return {
    sidebar: "", layout:"FULL_WIDTH", title: "", slug: "", parent: "", locale, visibility: "PUBLIC",
    metadata: {}, seoTitle: "", seoDescription: "", seoImage: "", seoExtra: {}, bannerOverride: null,
    blocks: [],
  };
}

function slugFromTitle(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function formFromRecord(
  current: SitePageRecord,
  fallbackLocale: string,
  structuredBlocks?: SitePageBlock[],
): PageForm {
  const seo = { ...(current.seo ?? {}) };
  const metaTitle = seo.meta_title;
  const metaDescription = seo.meta_description;
  const image = seo.og_image_ref;
  delete seo.meta_title;
  delete seo.meta_description;
  delete seo.og_image_ref;
  return {
    sidebar: current.sidebar ?? "",
    layout:shellLayout(current.layout),
    title: current.title,
    slug: current.slug,
    parent: current.parent ?? "",
    locale: current.locale || fallbackLocale,
    visibility: current.visibility,
    metadata: current.metadata ?? {},
    seoTitle: typeof metaTitle === "string" ? metaTitle : "",
    seoDescription: typeof metaDescription === "string" ? metaDescription : "",
    seoImage: typeof image === "string" ? image : "",
    seoExtra: seo,
    bannerOverride: titleBannerFromMetadata(current.metadata),
    blocks: structuredBlocks ?? current.blocks ?? [],
  };
}

function pageBlocksForSave(bodyHtml: string, siteId: number): SitePageBlock[] {
  return richTextBlocksFromHtml(bodyHtml, siteId);
}

function pageHasVisualLayout(page: SitePageRecord | null): boolean {
  return Boolean(page?.metadata && typeof page.metadata === "object" && Object.hasOwn(page.metadata, "visual_layout"));
}

function pageUsesDesignedLayout(page: SitePageRecord | null): boolean {
  return pageHasVisualLayout(page) || pageBlocksNeedBuilder(page?.blocks);
}

function metadataInput(form: PageForm): Record<string, unknown> {
  const value = { ...form.metadata };
  if (Object.hasOwn(value, "visual_layout")) {
    const result = validateVisualLayout(value.visual_layout);
    if (!result.ok) throw new Error("This layout needs attention in Visual Builder before you can save changes.");

  }
  if (form.bannerOverride) {
    value.title_banner = { ...form.bannerOverride, use_global: false };
  } else {
    delete value.title_banner;
  }
  return value;
}

function seoInput(form: PageForm): Record<string, unknown> {
  const seo = { ...form.seoExtra };
  const title = form.seoTitle.trim();
  const description = form.seoDescription.trim();
  if (title) seo.meta_title = title;
  else delete seo.meta_title;
  if (description) seo.meta_description = description;
  else delete seo.meta_description;
  const image = form.seoImage.trim();
  if (image) seo.og_image_ref = image;
  else delete seo.og_image_ref;
  if (title.length > 120) throw new Error("SEO title must be at most 120 characters.");
  if (description.length > 300) throw new Error("Meta description must be at most 300 characters.");
  if (image.length > 512) throw new Error("Social image reference must be at most 512 characters.");
  return seo;
}

function formSyntaxError(form: PageForm): string | null {
  try {
    metadataInput(form);
    seoInput(form);
  } catch (error) {
    return error instanceof Error ? error.message : "Check the page settings before saving.";
  }
  return null;
}

function localeChoicesFor(languages: PageLanguages | undefined): string[] | null {
  const enabled = (languages?.enabled ?? []).map((code) => code.trim()).filter(Boolean);
  const unique = [...new Set(enabled)];
  return unique.length > 0 ? unique : null;
}

function defaultLocaleFor(languages: PageLanguages | undefined): string {
  const choices = localeChoicesFor(languages);
  const preferred = languages?.defaultLanguage.trim() ?? "";
  if (choices && preferred && choices.includes(preferred)) return preferred;
  return choices?.[0] ?? "en";
}

export function SitePageEditor({
  siteId,
  pagesEnabled,
  mediaEnabled = true,
  builderEnabled = false,
  startInBuilder = false,
  permissions = [],
  languages,
  mode,
  pageId,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
  mediaEnabled?: boolean;
  builderEnabled?: boolean;
  startInBuilder?: boolean;
  permissions?: readonly string[];
  languages?: PageLanguages;
  mode: "create" | "edit";
  pageId?: string;
}) {
  return (
    <SitePageEditorContent
      key={`${siteId}-${mode}-${pageId ?? "new"}`}
      siteId={siteId}
      pagesEnabled={pagesEnabled}
      builderEnabled={builderEnabled}
      mediaEnabled={mediaEnabled}
      startInBuilder={startInBuilder}
      permissions={permissions}
      languages={languages}
      mode={mode}
      pageId={pageId}
    />
  );
}

function SitePageEditorContent({
  siteId,
  pagesEnabled,
  mediaEnabled = true,
  builderEnabled = false,
  startInBuilder = false,
  permissions,
  languages,
  mode,
  pageId,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
  mediaEnabled?: boolean;
  builderEnabled?: boolean;
  startInBuilder?: boolean;
  permissions: readonly string[];
  languages?: PageLanguages;
  mode: "create" | "edit";
  pageId?: string;
}) {
  const toast = useToast();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const router = useRouter();
  const listHref = `/sites/${siteId}/admin/pages`;
  const defaultLocale = defaultLocaleFor(languages);
  const localeChoices = localeChoicesFor(languages);
  const canCreate = permissions.includes(PERMISSIONS.create);
  const canEdit = permissions.includes(PERMISSIONS.update);
  const canBuild = builderEnabled && canEdit;
  const [useBuilder, setUseBuilder] = useState(startInBuilder);
  const creatingVisual = mode === "create" && canBuild && useBuilder;
  const [activePage, setActivePage] = useState<SitePageRecord | null>(null);
  const [form, setForm] = useState<PageForm>(() => emptyForm(defaultLocale));
  const [body, setBody] = useState("");
  const [baseline, setBaseline] = useState<{ form: PageForm; body: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const isCurrentOperation = useSiteOperationGuard(siteId);
  const dirty = mode === "create"
    ? JSON.stringify(form) !== JSON.stringify(emptyForm(defaultLocale)) || !richTextIsEmpty(body)
    : baseline !== null && (JSON.stringify(form) !== JSON.stringify(baseline.form) || body !== baseline.body);
  useSiteDraftGuard(dirty);

  function applyLoadedPage(current: SitePageRecord) {
    const nextBody = pageUsesDesignedLayout(current) ? "" : editorHtmlFromPageBlocks(current.blocks, siteId);
    const nextForm = formFromRecord(current, defaultLocale, []);
    setActivePage(current);
    setForm(nextForm);
    setBody(nextBody);
    setBaseline({ form: nextForm, body: nextBody });
  }
  const [loadingPage, setLoadingPage] = useState(mode === "edit");
  const [loadError, setLoadError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [dialogConflict, setDialogConflict] = useState(false);
  const [showDraftPreview, setShowDraftPreview] = useState(false);
  const [sidebars, setSidebars] = useState<SidebarRecord[]>([]);
  const [sidebarError, setSidebarError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setSidebars([]); setSidebarError("");
    if (pagesEnabled !== true || (mode === "edit" ? !canEdit : !canCreate)) return;
    listSiteSidebars(siteId).then(result => {
      if (!cancelled) setSidebars(unwrap(result).filter(row => row.site === siteId && row.status === "ACTIVE"));
    }).catch(cause => { if (!cancelled) setSidebarError(cause instanceof Error ? cause.message : "Sidebar choices could not be loaded."); });
    return () => { cancelled = true; };
  }, [siteId, pagesEnabled, mode, canEdit, canCreate]);
  const [parentPages, setParentPages] = useState<SitePageRecord[]>([]);
  const [parentsReady, setParentsReady] = useState(false);
  const enabled = pagesEnabled === true && !saving && !loadingPage;
  const titleLabel = mode === "create" ? "Create Page" : "Edit Page";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const results: SitePageRecord[] = [];
        let pageNumber = 1;
        let hasNext = true;
        while (hasNext && pageNumber <= 100) {
          const response = unwrap(await loadSitePages(siteId, { page: pageNumber, page_size: 100, ordering: "title" }));
          results.push(...response.results.filter((row) => row.site === siteId));
          hasNext = response.next !== null;
          pageNumber += 1;
        }
        if (!cancelled) setParentPages(results);
      } catch {
        if (!cancelled) setParentPages([]);
      } finally {
        if (!cancelled) setParentsReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [siteId]);

  useEffect(() => {
    if (mode === "create") {
      setForm(emptyForm(defaultLocale));
      setBody("");
      setBaseline(null);
      setActivePage(null);
      setLoadingPage(false);
      return;
    }
    if (!pageId || !canEdit || pagesEnabled !== true) {
      setLoadError(pagesEnabled === false
        ? "Pages are off for this Site."
        : "You do not have permission to edit Pages for this Site.");
      setLoadingPage(false);
      return;
    }
    let cancelled = false;
    setLoadingPage(true);
    setLoadError("");
    void (async () => {
      try {
        const current = unwrap(await getSitePage(siteId, pageId));
        if (cancelled) return;
        applyLoadedPage(current);
      } catch (cause) {
        if (!cancelled) setLoadError(cause instanceof Error ? cause.message : "The Page could not be loaded.");
      } finally {
        if (!cancelled) setLoadingPage(false);
      }
    })();
    return () => { cancelled = true; };
  }, [mode, pageId, siteId, canEdit, pagesEnabled, defaultLocale]);

  async function leaveEditor(destination = listHref) {
    if (saving) return;
    if (!dirty || await confirm({
      title: "Discard unsaved changes?",
      description: "Discard your unsaved Page changes?",
      confirmLabel: "Discard",
      confirmColor: "error",
    })) {
      router.push(destination);
    }
  }

  async function savePage() {
    if (!enabled || (mode === "create" ? !canCreate : !canEdit)) return;
    setSaving(true);
    setDialogError("");
    setDialogConflict(false);
    setShowDraftPreview(false);
    try {
      if (mode === "create") {
        const created = unwrap(await createSitePage(siteId, {
          layout:form.layout,
          ...(form.sidebar ? { sidebar: form.sidebar } : {}),
          title: form.title.trim(),
          slug: form.slug.trim(),
          parent: form.parent || null,
          locale: form.locale.trim(),
          visibility: form.visibility,
          metadata: metadataInput(form),
          seo: seoInput(form),
          blocks: creatingVisual ? [] : pageBlocksForSave(body, siteId),
        }));
        if (!isCurrentOperation()) return;
        toast.success("Page created.");
        router.push(created.id ? `/sites/${siteId}/admin/pages/${created.id}/${creatingVisual ? "builder" : "edit"}` : listHref);
        return;
      } else if (activePage?.etag) {
        const original = baseline?.form ?? formFromRecord(activePage, defaultLocale);
        const layoutOnly =
          body === (baseline?.body ?? "") &&
          JSON.stringify({ ...form, layout: original.layout, sidebar: original.sidebar }) === JSON.stringify(original);
        unwrap(await updateSitePage(siteId, activePage.id, activePage.etag, layoutOnly ? { layout: form.layout, ...(form.sidebar || activePage.sidebar ? { sidebar: form.sidebar || null } : {}) } : {
          layout:form.layout,
          ...(form.sidebar || activePage.sidebar ? { sidebar: form.sidebar || null } : {}),
          title: form.title.trim(),
          slug: form.slug.trim(),
          parent: form.parent || null,
          visibility: form.visibility,
          metadata: metadataInput(form),
          seo: seoInput(form),
          ...(!pageUsesDesignedLayout(activePage) && body !== baseline?.body ? { blocks: pageBlocksForSave(body, siteId) } : {}),
        }));
        if (!isCurrentOperation()) return;
        toast.success("Page updated.");
      } else {
        throw new Error("The Page revision is unavailable. Close and reopen the editor.");
      }
      router.push(listHref);
    } catch (cause) {
      if (!isCurrentOperation()) return;
      if (cause instanceof ApiError && cause.status === 409) {
        setDialogConflict(true);
        setDialogError(`${cause.message} Your edits are still here. Reload the latest version to continue.`);
      } else {
        setDialogError(cause instanceof Error ? cause.message : "The Page could not be saved.");
      }
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  }

  async function duplicateCurrentPage() {
    if (!activePage || !canCreate || saving) return;
    setSaving(true);
    setDialogError("");
    try {
      const copy = unwrap(await duplicateSitePage(siteId, activePage.id));
      toast.success("Page duplicated as a draft.");
      router.push(`${listHref}/${copy.id}/edit`);
    } catch (cause) {
      setDialogError(cause instanceof Error ? cause.message : "The Page could not be duplicated.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteCurrentPage() {
    if (!activePage || !canEdit || saving) return;
    const published = (activePage.available_actions ?? []).includes("archive") || activePage.status === "PUBLISHED";
    if (!(await confirm({
      title: "Delete page?",
      description: published
        ? "This published Page will be archived and will leave the public site."
        : "This Page will be permanently removed.",
      confirmLabel: "Delete page",
      confirmColor: "error",
    }))) return;
    setSaving(true);
    setDialogError("");
    try {
      if ((activePage.available_actions ?? []).includes("archive") || activePage.status === "PUBLISHED") {
        unwrap(await transitionSitePage(siteId, activePage.id, "archive", "", activePage.etag ?? ""));
      } else {
        unwrap(await deleteSitePage(siteId, activePage.id));
      }
      if (!isCurrentOperation()) return;
      toast.success(`Deleted ${activePage.title}.`);
      router.push(listHref);
    } catch (cause) {
      if (!isCurrentOperation()) return;
      setDialogError(cause instanceof Error ? cause.message : "The Page could not be deleted.");
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  }

  async function reloadLatestAfterConflict() {
    if (!activePage) return;
    setSaving(true);
    try {
      const current = unwrap(await getSitePage(siteId, activePage.id));
      if (!isCurrentOperation()) return;
      applyLoadedPage(current);
      setDialogConflict(false);
      setDialogError("");
    } catch (cause) {
      if (!isCurrentOperation()) return;
      setDialogError(cause instanceof Error ? cause.message : "The latest Page could not be loaded.");
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  }

  if (mode === "create" && (!canCreate || pagesEnabled !== true)) {
    return (
      <Paper variant="outlined" sx={{ borderRadius: 3, p: { xs: 2, sm: 3 } }}>
        <Alert severity="warning">
          {pagesEnabled === false
            ? "Pages are turned off for this site, so pages can't be created or changed."
            : "You do not have permission to create Pages for this Site."}
        </Alert>
        <Button component={Link} href={listHref} sx={{ mt: 2 }}>Back to Pages</Button>
      </Paper>
    );
  }

  if (loadingPage || (mode === "create" && !parentsReady)) {
    return <Typography role="status">Loading page editor…</Typography>;
  }

  if (loadError) {
    return (
      <Paper variant="outlined" sx={{ borderRadius: 3, p: { xs: 2, sm: 3 } }}>
        <Alert severity="error" role="alert">{loadError}</Alert>
        <Button component={Link} href={listHref} sx={{ mt: 2 }}>Back to Pages</Button>
      </Paper>
    );
  }

  return (
    <>
    <Box
      component="section"
      aria-labelledby="page-editor-title"
      sx={{ display: "flex", flexDirection: "column", gap: 2, pb: 4, "& .MuiFormHelperText-root.Mui-disabled": { color: "text.secondary" } }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2, px: { xs: 2, sm: 2.5 }, py: 1.5, borderRadius: 2, border: "1px solid", borderColor: "divider", bgcolor: "background.paper" }}>
        <Box>
          <Typography id="page-editor-title" variant="h4" component="h1">
            {titleLabel}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {activePage?.status === "PUBLISHED"
              ? "You are editing the live published Page. Save applies your changes to the public site immediately."
              : "Enter a title, then write the page. Settings stay on the right."}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          <Button onClick={() => void leaveEditor()} disabled={saving}>Cancel</Button>
          {mode === "edit" && activePage && canCreate ? (
            <Button disabled={!enabled || saving} onClick={() => void duplicateCurrentPage()}>
              Duplicate page
            </Button>
          ) : null}
          {mode === "edit" && activePage && canEdit ? (
            <Button color="error" disabled={!enabled} onClick={() => void deleteCurrentPage()}>
              Delete page
            </Button>
          ) : null}
          {mode === "edit" && pageId && canBuild ? (
            <Button onClick={() => void leaveEditor(`${listHref}/${pageId}/builder`)} disabled={!enabled}>
              Open Visual Builder
            </Button>
          ) : null}
          <Button
            variant="contained"
            onClick={() => void savePage()}
            disabled={
              !enabled ||
              !form.title.trim() ||
              !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim()) ||
              !form.locale.trim() ||
              Boolean(formSyntaxError(form))
            }
          >
            {saving ? "Saving…" : creatingVisual ? "Create and open Visual Builder" : mode === "create" ? "Create Page" : "Save changes"}
          </Button>
        </Box>
      </Box>

      {dialogError ? (
        <Alert severity={dialogConflict ? "warning" : "error"} role="alert" action={dialogConflict ? <Button color="inherit" size="small" onClick={() => void reloadLatestAfterConflict()}>Reload latest</Button> : undefined}>
          {dialogError}
        </Alert>
      ) : null}
      {formSyntaxError(form) ? <Alert severity="error" role="alert">{formSyntaxError(form)}</Alert> : null}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 7fr) minmax(280px, 3fr)" }, gap: 2, alignItems: "start" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
            <TextField
              label="Title"
              value={form.title}
              onChange={(event) => setForm((current) => ({
                ...current,
                title: event.target.value,
                slug: mode === "create" && current.slug === slugFromTitle(current.title)
                  ? slugFromTitle(event.target.value)
                  : current.slug,
              }))}
              disabled={!enabled}
              autoFocus
              required
            />
            <TextField
              label="Slug"
              value={form.slug}
              onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value }))}
              disabled={!enabled || Boolean(activePage?.draft_of) || activePage?.status === "PUBLISHED"}
              required
              helperText={activePage?.status === "PUBLISHED"
                ? "The web address can't change while the page is published."
                : activePage?.draft_of
                ? "Publishing this draft keeps the live page's address."
                : mode === "create"
                  ? "This becomes the page address. It is filled from the title until you edit it."
                  : "This is the page address. Use lowercase letters, numbers and hyphens."}
            />
          </Paper>
          <Paper variant="outlined" component="section" aria-label="Page content" sx={{ p: 2, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1 }}>
            <Typography component="h2" variant="subtitle2">Page content</Typography>
            {mode === "create" && canBuild && (
              <>
                <ToggleButtonGroup exclusive size="small" disabled={!enabled} aria-label="Page editor"
                  value={creatingVisual ? "builder" : "standard"}
                  onChange={(_, value) => { if (value) { setUseBuilder(value === "builder"); setShowDraftPreview(false); } }}
                  sx={{ alignSelf: "start" }}>
                  <ToggleButton value="standard">Standard editor</ToggleButton>
                  <ToggleButton value="builder" disabled={!richTextIsEmpty(body)}>Visual Builder</ToggleButton>
                </ToggleButtonGroup>
                {!creatingVisual && <Typography variant="body2" color="text.secondary">
                  {richTextIsEmpty(body) ? "Write text and insert images here, or choose Visual Builder for a custom layout."
                    : "Create this page first to open your content in Visual Builder."}
                </Typography>}
              </>
            )}
            {creatingVisual || pageUsesDesignedLayout(activePage) ? (
              <Alert severity="info">
                {creatingVisual ? "Create the draft to start designing with templates and widgets in Visual Builder."
                  : pageHasVisualLayout(activePage)
                    ? "This page uses a Visual Builder layout. Edit the title and settings here. " +
                      (canBuild ? "Open Visual Builder to change the content." : "Visual Builder is unavailable for this account or site.")
                    : "This page uses a designed layout with sliders, galleries or other layout pieces. " +
                      (canBuild ? "Open Visual Builder to change the content." : "Visual Builder is unavailable for this account or site.")}
              </Alert>
            ) : (
            <SharedRichTextEditor
              siteId={siteId}
              canUseMedia={mediaEnabled && permissions.includes("content.media.view")}
              canUploadMedia={mediaEnabled && permissions.includes("content.media.upload")}
              value={body}
              onChange={setBody}
              disabled={!enabled}
              onSave={() => void savePage()}
              label="Page content"
              toolbarLabel="Page content formatting"
              placeholder="Write the Page content here…"
              imageDialogTitle="Insert page image"
              linkDialogTitle="Insert page link"
            />
            )}
          </Paper>
          {!creatingVisual && (
          <Button onClick={() => setShowDraftPreview((value) => !value)} aria-expanded={showDraftPreview} sx={{ alignSelf: "start" }}>
            {showDraftPreview ? "Hide draft preview" : "Preview draft"}
          </Button>)}
          {showDraftPreview ? (
            <Paper variant="outlined" sx={{ p: 2 }} aria-label="Unpublished Page preview">
              <Typography variant="overline">Private draft preview</Typography>
              {(() => {
                try {
                  return (
                    <PublicPageView
                      privateMediaBase={`${APP_BASE_PATH}/sites/${siteId}/media`}
                      page={{
                        layout:form.layout,
                        sidebar_id: form.sidebar || null,
                        sidebar_snapshot: sidebars.find(row => row.id === form.sidebar)?.snapshot ?? activePage?.sidebar_snapshot,
                        title: form.title || "Untitled Page",
                        path: activePage?.path ?? `/${form.slug}`,
                        site: siteId,
                        blocks: pageHasVisualLayout(activePage) ? [] : pageUsesDesignedLayout(activePage) ? (activePage?.blocks ?? []) : pageBlocksForSave(body, siteId),
                        visual_layout: metadataInput(form).visual_layout as VisualLayout | undefined,
                        seo: seoPreview(seoInput(form)),
                      }}
                    />
                  );
                } catch {
                  return <Alert severity="error">Check the page content and settings to preview this draft.</Alert>;
                }
              })()}
            </Paper>
          ) : null}
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <Paper variant="outlined" component="section" aria-label="Page settings" sx={{ p: 2, borderRadius: 2, display: "grid", gap: 2 }}>
            <Typography variant="subtitle2" component="h2">Page settings</Typography>
            <TextField select label="Page layout" value={form.layout} disabled={!enabled} onChange={event=>setForm(current=>({...current,layout:event.target.value,sidebar:event.target.value === "FULL_WIDTH" ? "" : current.sidebar}))} helperText="Full width, or keep a sidebar beside the page.">
              {Object.entries(PAGE_LAYOUTS).map(([code,label])=><MenuItem key={code} value={code}>{label}</MenuItem>)}
            </TextField>
            <TextField select label="Reusable sidebar" value={form.sidebar} disabled={!enabled || form.layout === "FULL_WIDTH"} onChange={event => setForm(current => ({ ...current, sidebar: event.target.value }))} helperText="Choose a shared sidebar for this page, or keep the default Site navigation.">
              <MenuItem value="">Default Site navigation</MenuItem>
              {form.sidebar && !sidebars.some(row => row.id === form.sidebar) ? <MenuItem value={form.sidebar}>Assigned sidebar (unavailable)</MenuItem> : null}
              {sidebars.map(row => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
            </TextField>
            {sidebarError ? <Alert severity="warning">{sidebarError} Existing sidebar assignments are preserved.</Alert> : null}
            {form.layout !== "FULL_WIDTH" && <Button onClick={() => void leaveEditor(`/sites/${siteId}/admin/sidebars`)}>Manage reusable sidebars</Button>}
            <TextField
              select
              label="Parent Page"
              value={form.parent}
              disabled={!enabled || Boolean(activePage?.draft_of) || activePage?.status === "PUBLISHED"}
              helperText="Place this page under another page, or leave it at the top level."
              onChange={(event) => setForm((current) => ({ ...current, parent: event.target.value }))}
            >
              <MenuItem value="">No parent (top level)</MenuItem>
              {parentPages.filter((row) => row.id !== activePage?.id && !(activePage && row.path.startsWith(`${activePage.path}/`))).map((row) => (
                <MenuItem key={row.id} value={row.id}>{row.title} — {row.path}</MenuItem>
              ))}
            </TextField>
            {localeChoices ? (
              <TextField
                select
                label="Locale"
                value={form.locale}
                onChange={(event) => setForm((current) => ({ ...current, locale: event.target.value }))}
                disabled={mode === "edit"}
                required
                helperText={mode === "edit"
                  ? "Language is fixed when the Page is created."
                  : "Choose one of this Site's enabled languages."}
              >
                {(localeChoices.includes(form.locale) ? localeChoices : [form.locale, ...localeChoices]).map((code) => (
                  <MenuItem key={code} value={code}>{code}</MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField label="Locale" value={form.locale} onChange={(event) => setForm((current) => ({ ...current, locale: event.target.value }))} disabled={mode === "edit"} required helperText={mode === "edit" ? "Language is fixed when the Page is created." : "Use a language this Site enables, such as en-us."} />
            )}
            <TextField select label="Visibility" value={form.visibility} onChange={(event) => setForm((current) => ({ ...current, visibility: event.target.value as SitePageRecord["visibility"] }))} helperText="Public pages appear on the website. Unlisted pages stay reachable by address. Hidden pages stay private.">
              <MenuItem value="PUBLIC">Public</MenuItem><MenuItem value="UNLISTED">Unlisted</MenuItem><MenuItem value="HIDDEN">Hidden</MenuItem>
            </TextField>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, display: "grid", gap: 2 }}>
            <EditorSearchFields siteId={siteId} permissions={mediaEnabled ? permissions : []} disabled={!enabled}
              title={form.seoTitle} description={form.seoDescription} image={form.seoImage}
              onChange={(field, value) => setForm(current => ({
                ...current, [({ meta_title: "seoTitle", meta_description: "seoDescription", og_image_ref: "seoImage" })[field]]: value,
              }))} />
            <Alert severity="info" aria-label="Effective SEO preview">
              Search preview: <strong>{form.seoTitle.trim() || form.title || "Untitled Page"}</strong>
              <br />Description: {form.seoDescription.trim() || "Site name (default)"}
            </Alert>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <TitleBannerOverrideSection
              siteId={siteId}
              value={form.bannerOverride}
              onChange={(bannerOverride) => setForm((current) => ({ ...current, bannerOverride }))}
            />
          </Paper>
        </Box>
      </Box>
    </Box>
    {confirmDialog}
    </>
  );
}
