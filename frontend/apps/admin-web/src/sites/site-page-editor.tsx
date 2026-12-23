"use client";

/**
 * Full-page Page create/edit screen (WordPress-style, not a modal).
 */
import {useSiteDraftGuard, useSiteOperationGuard} from "./site-draft-guard";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import Accordion from "@mui/material/Accordion";
import AccordionDetails from "@mui/material/AccordionDetails";
import AccordionSummary from "@mui/material/AccordionSummary";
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

import {
  createEmptyGalleryBlock,
  createEmptyImageBlock,
  createEmptySliderBlock,
  parseMediaBlock,
  type MediaBlockValue,
} from "@/sites/content-media-builder";
import { listSiteSidebars } from "@/app/sites/sidebar-actions";
import type { SidebarRecord } from "@/app/sites/sidebar-actions";
import { LazyMediaPickerDialog as MediaPickerDialog } from "@/sites/lazy-media-picker";
import { richTextBlocksFromHtml, richTextIsEmpty, splitPageBlocksForEditor } from "@/sites/page-rich-content";
import type { MediaPickerResult } from "@/sites/media-picker-model";
import { imageRefForAsset } from "@/sites/site-image-field";
import {
  createSitePage,
  getSitePage,
  loadSitePages,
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

const MediaBlockEditor = dynamic(
  () => import("@/sites/media-block-editor").then((module) => module.MediaBlockEditor),
  { loading: () => <Box role="status" aria-label="Loading media block controls"><Skeleton aria-hidden variant="rounded" height={72} /></Box> },
);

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
  metadata: string;
  seoTitle: string;
  seoDescription: string;
  seoImage: string;
  seoExtra: string;
  blocks: string[];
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
    metadata: "{}", seoTitle: "", seoDescription: "", seoImage: "", seoExtra: "{}", bannerOverride: null,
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
    metadata: JSON.stringify((() => {
      const meta = { ...(current.metadata ?? {}) };
      delete meta.title_banner;
      return meta;
    })(), null, 2),
    seoTitle: typeof metaTitle === "string" ? metaTitle : "",
    seoDescription: typeof metaDescription === "string" ? metaDescription : "",
    seoImage: typeof image === "string" ? image : "",
    seoExtra: JSON.stringify(seo, null, 2),
    bannerOverride: titleBannerFromMetadata(current.metadata),
    blocks: (structuredBlocks ?? current.blocks ?? []).map((block) => JSON.stringify(block, null, 2)),
  };
}

function pageBlocksForSave(bodyHtml: string, form: PageForm, siteId: number): SitePageBlock[] {
  return [...richTextBlocksFromHtml(bodyHtml, siteId), ...blockInputs(form)];
}

function blockInputs(form: PageForm): SitePageBlock[] {
  return form.blocks.map((raw) => JSON.parse(raw) as SitePageBlock);
}

function metadataInput(form: PageForm): Record<string, unknown> {
  const value = jsonObject(form.metadata, "Metadata");
  if (Object.hasOwn(value, "visual_layout")) {
    const result = validateVisualLayout(value.visual_layout);
    if (!result.ok) throw new Error(Object.entries(result.errors).map(([path, messages]) => `${path}: ${messages.join(" ")}`).join("\n"));
    value.visual_layout = result.value;
  }
  if (form.bannerOverride) {
    value.title_banner = { ...form.bannerOverride, use_global: false };
  } else {
    delete value.title_banner;
  }
  return value;
}

function jsonObject(source: string, label: string): Record<string, unknown> {
  const value: unknown = JSON.parse(source);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function seoInput(form: PageForm): Record<string, unknown> {
  const seo = jsonObject(form.seoExtra, "Additional SEO");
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
    blockInputs(form);
  } catch (error) {
    return error instanceof Error ? error.message : "Fix the advanced fields before saving.";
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
  permissions = [],
  languages,
  mode,
  pageId,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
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
  permissions,
  languages,
  mode,
  pageId,
}: {
  siteId: number;
  pagesEnabled: boolean | null;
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
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const mediaInvokeRef = useRef<HTMLButtonElement | null>(null);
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
    const { html, structured } = splitPageBlocksForEditor(current.blocks ?? [], siteId);
    const nextForm = formFromRecord(current, defaultLocale, structured);
    setActivePage(current);
    setForm(nextForm);
    setBody(html);
    setBaseline({ form: nextForm, body: html });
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

  async function leaveEditor() {
    if (saving) return;
    if (!dirty || await confirm({
      title: "Discard unsaved changes?",
      description: "Discard your unsaved Page changes?",
      confirmLabel: "Discard",
      confirmColor: "error",
    })) {
      router.push(listHref);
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
        unwrap(await createSitePage(siteId, {
          layout:form.layout,
          ...(form.sidebar ? { sidebar: form.sidebar } : {}),
          title: form.title.trim(),
          slug: form.slug.trim(),
          parent: form.parent || null,
          locale: form.locale.trim(),
          visibility: form.visibility,
          metadata: metadataInput(form),
          seo: seoInput(form),
          blocks: pageBlocksForSave(body, form, siteId),
        }));
        if (!isCurrentOperation()) return;
        toast.success("Page created.");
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
          blocks: pageBlocksForSave(body, form, siteId),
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

  function moveBlock(index: number, offset: number) {
    setForm((current) => {
      const next = [...current.blocks];
      const target = index + offset;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, blocks: next };
    });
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
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby="page-editor-title"
      sx={{ borderRadius: 3, p: { xs: 2, sm: 3 }, display: "flex", flexDirection: "column", gap: 2, "& .MuiFormHelperText-root.Mui-disabled": { color: "text.secondary" } }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Box>
          <Typography id="page-editor-title" variant="h4" component="h1">
            {titleLabel}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {activePage?.status === "PUBLISHED"
              ? "You are editing the live published Page. Save applies your changes to the public site immediately."
              : "Write simple Page content here. Use the Visual Builder for complex layouts."}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          <Button onClick={() => void leaveEditor()} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => void savePage()}
            disabled={
              !enabled ||
              !form.title.trim() ||
              !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim()) ||
              !form.locale.trim() ||
              form.blocks.some((block) => { try { JSON.parse(block); return false; } catch { return true; } }) ||
              (() => { try { metadataInput(form); return false; } catch { return true; } })()
              || (() => { try { seoInput(form); return false; } catch { return true; } })()
            }
          >
            {saving ? "Saving…" : mode === "create" ? "Create Page" : "Save changes"}
          </Button>
        </Box>
      </Box>

      {dialogError ? (
        <Alert severity={dialogConflict ? "warning" : "error"} role="alert" action={dialogConflict ? <Button color="inherit" size="small" onClick={() => void reloadLatestAfterConflict()}>Reload latest</Button> : undefined}>
          {dialogError}
        </Alert>
      ) : null}
      {formSyntaxError(form) ? <Alert severity="error" role="alert">{formSyntaxError(form)}</Alert> : null}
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
      <Box component="section" aria-label="Page content" sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Typography variant="subtitle2">Page content</Typography>
        <SharedRichTextEditor
          siteId={siteId}
          canUseMedia={permissions.includes("content.media.view")}
          canUploadMedia={permissions.includes("content.media.upload")}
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
        <Typography variant="caption" color="text.secondary">
          Headings, paragraphs, lists and images are edited here. Add buttons, sliders and galleries under Extra blocks. Complex layouts use the Visual Builder.
        </Typography>
      </Box>
      <TextField select label="Page layout" value={form.layout} disabled={!enabled} onChange={event=>setForm(current=>({...current,layout:event.target.value,sidebar:event.target.value === "FULL_WIDTH" ? "" : current.sidebar}))} helperText="Changes are saved to this draft. Existing builder content is preserved. On mobile, content appears before navigation.">
        {Object.entries(PAGE_LAYOUTS).map(([code,label])=><MenuItem key={code} value={code}>{label}</MenuItem>)}
      </TextField>
      <TextField select label="Reusable sidebar" value={form.sidebar} disabled={!enabled || form.layout === "FULL_WIDTH"} onChange={event => setForm(current => ({ ...current, sidebar: event.target.value }))} helperText="Choose a shared Site sidebar. Saving refreshes its Menu content in this draft; publication requires review.">
        <MenuItem value="">Default Site navigation</MenuItem>
        {form.sidebar && !sidebars.some(row => row.id === form.sidebar) ? <MenuItem value={form.sidebar}>Assigned sidebar (unavailable)</MenuItem> : null}
        {sidebars.map(row => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
      </TextField>
      {sidebarError ? <Alert severity="warning">{sidebarError} Existing sidebar assignments are preserved.</Alert> : null}
      <Button component={Link} href={`/sites/${siteId}/admin/sidebars`}>Manage reusable sidebars</Button>

      <TextField
        label="Slug"
        value={form.slug}
        onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value }))}
        disabled={!enabled || Boolean(activePage?.draft_of) || activePage?.status === "PUBLISHED"}
        required
        helperText={activePage?.status === "PUBLISHED"
          ? "The address can't change while the page is published."
          : activePage?.draft_of
          ? "Publishing this draft keeps the live page's address."
          : mode === "create"
            ? "Filled from the title until you edit it. Use lowercase letters, numbers and hyphens."
            : "Use lowercase letters, numbers and hyphens."}
      />
      <TextField
        select
        label="Parent Page"
        value={form.parent}
        disabled={!enabled || Boolean(activePage?.draft_of) || activePage?.status === "PUBLISHED"}
        helperText="Only Pages from this Site are available. Route history is preserved when a Page moves."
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
            ? "Locale is fixed when the Page is created."
            : "Choose one of this Site's enabled languages."}
        >
          {(localeChoices.includes(form.locale) ? localeChoices : [form.locale, ...localeChoices]).map((code) => (
            <MenuItem key={code} value={code}>{code}</MenuItem>
          ))}
        </TextField>
      ) : (
        <TextField label="Locale" value={form.locale} onChange={(event) => setForm((current) => ({ ...current, locale: event.target.value }))} disabled={mode === "edit"} required helperText={mode === "edit" ? "Locale is fixed when the Page is created." : "Use a language this Site enables, such as en-us."} />
      )}
      <TextField select label="Visibility" value={form.visibility} onChange={(event) => setForm((current) => ({ ...current, visibility: event.target.value as SitePageRecord["visibility"] }))}>
        <MenuItem value="PUBLIC">Public</MenuItem><MenuItem value="UNLISTED">Unlisted</MenuItem><MenuItem value="HIDDEN">Hidden</MenuItem>
      </TextField>
      <TextField
        label="SEO title"
        value={form.seoTitle}
        onChange={(event) => setForm((current) => ({ ...current, seoTitle: event.target.value }))}
        inputProps={{ maxLength: 120 }}
        helperText={`Search title (${form.seoTitle.length}/120). Leave blank to use the Page title.`}
      />
      <TextField
        label="Meta description"
        value={form.seoDescription}
        onChange={(event) => setForm((current) => ({ ...current, seoDescription: event.target.value }))}
        multiline
        minRows={2}
        inputProps={{ maxLength: 300 }}
        helperText={`Plain text only (${form.seoDescription.length}/300). Leave blank to use the Site name.`}
      />
      <TextField
        label="Social sharing image reference"
        value={form.seoImage}
        onChange={(event) => setForm((current) => ({ ...current, seoImage: event.target.value }))}
        inputProps={{ maxLength: 512 }}
        helperText={`Image shown when the page is shared. Leave empty to use the site's default image (${form.seoImage.length}/512).`}
      />
      <Alert severity="info" aria-label="Effective SEO preview">
        Search preview: <strong>{form.seoTitle.trim() || form.title || "Untitled Page"}</strong>
        <br />Description: {form.seoDescription.trim() || "Site name (default)"}
      </Alert>
      <TitleBannerOverrideSection
        siteId={siteId}
        value={form.bannerOverride}
        onChange={(bannerOverride) => setForm((current) => ({ ...current, bannerOverride }))}
      />
      <Accordion disableGutters elevation={0} sx={{ border: 1, borderColor: "divider", "&:before": { display: "none" } }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>Advanced</AccordionSummary>
        <AccordionDetails sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <TextField label="Advanced page data (JSON)" value={form.metadata} onChange={(event) => setForm((current) => ({ ...current, metadata: event.target.value }))} multiline minRows={3} helperText="For technical staff only. Leave as {} for a normal Page." />
          <TextField label="Advanced search settings (JSON)" value={form.seoExtra} onChange={(event) => setForm((current) => ({ ...current, seoExtra: event.target.value }))} multiline minRows={3} helperText="Other search settings. SEO title and description are edited above." />
        </AccordionDetails>
      </Accordion>
      <Box component="section" aria-label="Extra blocks" sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Typography variant="subtitle2">Extra blocks</Typography>
        <Typography variant="caption" color="text.secondary">
          Optional structured blocks after the rich text above. Prefer the content editor for ordinary images and text.
        </Typography>
        {permissions.includes("content.media.view") ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button
              ref={mediaInvokeRef}
              onClick={() => setMediaPickerOpen(true)}
              aria-haspopup="dialog"
            >
              {permissions.includes("content.media.upload") ? "Choose or upload image" : "Choose image"}
            </Button>
            <Button onClick={() => setForm((current) => ({ ...current, blocks: [...current.blocks, JSON.stringify(createEmptySliderBlock(), null, 2)] }))}>Add slider</Button>
            <Button onClick={() => setForm((current) => ({ ...current, blocks: [...current.blocks, JSON.stringify(createEmptyGalleryBlock(), null, 2)] }))}>Add gallery</Button>
          </Box>
        ) : null}
        <MediaPickerDialog
          open={mediaPickerOpen}
          siteId={siteId}
          returnFocusRef={mediaInvokeRef}
          canUpload={permissions.includes("content.media.upload")}
          onCancel={() => setMediaPickerOpen(false)}
          onConfirm={(result: MediaPickerResult) => {
            const block = {
              ...createEmptyImageBlock(siteId),
              ref: imageRefForAsset(siteId, result.assetId),
              alt: result.altText || "Describe this image",
            };
            setForm((current) => ({ ...current, blocks: [...current.blocks, JSON.stringify(block, null, 2)] }));
            setMediaPickerOpen(false);
          }}
        />

        {form.blocks.map((block, index) => {
          let mediaBlock: MediaBlockValue | null = null;
          try { mediaBlock = parseMediaBlock(JSON.parse(block)); } catch { mediaBlock = null; }
          return (
            <Paper key={`block-${index}`} variant="outlined" sx={{ p: 1.5, display: "flex", flexDirection: "column", gap: 1 }}>
              <Typography variant="caption">Block {index + 1}{mediaBlock ? ` · ${mediaBlock.type}` : " · advanced block"}</Typography>
              {mediaBlock && permissions.includes("content.media.view") ? (
                <Box sx={{ minHeight: mediaBlock.type === "image" ? 88 : Math.max(300, (mediaBlock.type === "slider" ? mediaBlock.slides.length : mediaBlock.images.length) * 300 + 48) }}>
                  <MediaBlockEditor
                    siteId={siteId}
                    value={mediaBlock}
                    canUpload={permissions.includes("content.media.upload")}
                    onChange={(next) => setForm((current) => ({
                      ...current,
                      blocks: current.blocks.map((item, itemIndex) => itemIndex === index ? JSON.stringify(next, null, 2) : item),
                    }))}
                  />
                </Box>
              ) : null}
              <TextField
                label={`Block ${index + 1} JSON`}
                value={block}
                onChange={(event) => setForm((current) => ({ ...current, blocks: current.blocks.map((item, itemIndex) => itemIndex === index ? event.target.value : item) }))}
                multiline minRows={3} fullWidth inputProps={{ "aria-label": `Block ${index + 1} JSON` }}
              />
              <Box sx={{ display: "flex", gap: 1 }}>
                <Button aria-label={`Move block ${index + 1} up`} disabled={index === 0} onClick={() => moveBlock(index, -1)}>Move up</Button>
                <Button aria-label={`Move block ${index + 1} down`} disabled={index === form.blocks.length - 1} onClick={() => moveBlock(index, 1)}>Move down</Button>
                <Button aria-label={`Remove block ${index + 1}`} color="error" onClick={() => setForm((current) => ({ ...current, blocks: current.blocks.filter((_, itemIndex) => itemIndex !== index) }))}>Remove</Button>
              </Box>
            </Paper>
          );
        })}
        <Button onClick={() => setForm((current) => ({ ...current, blocks: [...current.blocks, '{"type":"button","label":"Learn more","href":"/"}'] }))}>Add button block</Button>
        <Button onClick={() => setForm((current) => ({ ...current, blocks: [...current.blocks, '{"type":"section","heading":"New section","children":[{"type":"paragraph","html":"<p>Section content</p>"}]}'] }))}>Add section block</Button>
      </Box>
      <Button onClick={() => setShowDraftPreview((value) => !value)} aria-expanded={showDraftPreview}>
        {showDraftPreview ? "Hide draft preview" : "Preview draft"}
      </Button>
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
                    blocks: pageBlocksForSave(body, form, siteId),
                    ...(metadataInput(form).visual_layout ? {visual_layout:metadataInput(form).visual_layout as VisualLayout} : {}),
                    seo: seoPreview(seoInput(form)),
                  }}
                />
              );
            } catch {
              return <Alert severity="error">Fix the advanced block errors to preview this draft.</Alert>;
            }
          })()}
        </Paper>
      ) : null}
    </Paper>
    {confirmDialog}
    </>
  );
}
