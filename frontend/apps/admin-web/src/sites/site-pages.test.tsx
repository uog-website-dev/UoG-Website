import { act, fireEvent, render, screen, waitFor, within } from "@/test/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmHost, ToastProvider } from "@uog/ui";
import layoutFixtures from "../../../../packages/types/src/layout/fixtures.json";

import type { SitePageRecord, SitePageStatus } from "@/app/sites/page-actions";

vi.mock("@/app/sites/sidebar-actions", () => ({ listSiteSidebars: vi.fn(async () => ({ ok: true, data: [] })) }));

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
const loadSitePages = vi.fn();
const loadSitePageStatusCounts = vi.fn();
const getSitePage = vi.fn();
const getSitePagePreview = vi.fn();
const createSitePage = vi.fn();
const updateSitePage = vi.fn();
const transitionSitePage = vi.fn();
const setSiteHomepage = vi.fn();
const loadSitePageWorkflowHistory = vi.fn();
const loadSitePageRevisions = vi.fn();
const restoreSitePageRevision = vi.fn();
const deleteSitePage = vi.fn();
const duplicateSitePage = vi.fn();

vi.mock("@/app/sites/page-actions", () => ({
  loadSitePages: (...args: unknown[]) => loadSitePages(...args),
  loadSitePageStatusCounts: (...args: unknown[]) => loadSitePageStatusCounts(...args),
  getSitePage: (...args: unknown[]) => getSitePage(...args),
  getSitePagePreview: (...args: unknown[]) => getSitePagePreview(...args),
  createSitePage: (...args: unknown[]) => createSitePage(...args),
  updateSitePage: (...args: unknown[]) => updateSitePage(...args),
  transitionSitePage: (...args: unknown[]) => transitionSitePage(...args),
  deleteSitePage: (...args: unknown[]) => deleteSitePage(...args),
  duplicateSitePage: (...args: unknown[]) => duplicateSitePage(...args),
  loadSitePageWorkflowHistory: (...args: unknown[]) => loadSitePageWorkflowHistory(...args),
  loadSitePageRevisions: (...args: unknown[]) => loadSitePageRevisions(...args),
  restoreSitePageRevision: (...args: unknown[]) => restoreSitePageRevision(...args),
  setSiteHomepage: (...args: unknown[]) => setSiteHomepage(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/sites/11/admin/pages",
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { listSiteSidebars } from "@/app/sites/sidebar-actions";
import { SitePagesPanel } from "./site-pages";
import { SitePageEditor } from "./site-page-editor";
import {confirmSiteSwitch} from "./site-draft-guard";
import { SiteAdminFrame, SiteSection } from "./site-admin-frame";
import type { SiteAdminSite } from "./site-admin-frame";

const ALL_PERMISSIONS = [
  "content.pages.view",
  "content.pages.create",
  "content.pages.update",
  "content.pages.publish",
];

function draft(partial: Partial<SitePageRecord> = {}): SitePageRecord {
  return {
    id: "page-1",
    site: 11,
    parent: null,
    title: "Admissions",
    slug: "admissions",
    path: "/admissions",
    status: "DRAFT",
    visibility: "PUBLIC",
    locale: "en-us",
    is_homepage: false,
    created_by: 7,
    updated_at: "2026-03-20T10:00:00Z",
    etag: '"cms-content-page-1-r1"',
    blocks: [{
      type: "paragraph",
      html: "<p>Hello<script>alert(1)</script> <a href=\"javascript:alert(2)\">Bad</a> <a href=\"/about\">About</a></p>",
    }],
    available_actions: partial.available_actions ?? (partial.status === "IN_REVIEW"
      ? ["approve", "reject"]
      : partial.status === "APPROVED" ? ["publish", "archive"]
        : partial.status === "PUBLISHED" ? ["unpublish", "archive"]
          : partial.status === "UNPUBLISHED" ? ["restore", "archive"]
            : partial.status === "ARCHIVED" ? [] : ["submit"]),
    ...partial,
  };
}

function counts(): Record<SitePageStatus, number> {
  return {
    DRAFT: 1,
    IN_REVIEW: 0,
    APPROVED: 0,
    PUBLISHED: 0,
    UNPUBLISHED: 0,
    ARCHIVED: 0,
  };
}

function pageResult(results: SitePageRecord[], count = results.length) {
  return { ok: true, data: { count, next: null, previous: null, results } };
}

function renderPanel(
  siteId = 11,
  pagesEnabled: boolean | null = true,
  permissions: readonly string[] = ALL_PERMISSIONS,
) {
  return render(
    <ToastProvider>
      <SitePagesPanel siteId={siteId} pagesEnabled={pagesEnabled} builderEnabled permissions={permissions} />
    </ToastProvider>,
  );
}


function renderEditor(
  mode: "create" | "edit",
  options: {
    siteId?: number;
    pagesEnabled?: boolean | null;
    builderEnabled?: boolean;
    permissions?: readonly string[];
    languages?: { defaultLanguage: string; enabled: readonly string[] };
    pageId?: string;
  } = {},
) {
  return render(
    <ToastProvider>
      <ConfirmHost />
      <SitePageEditor
        siteId={options.siteId ?? 11}
        builderEnabled={options.builderEnabled ?? true}
        pagesEnabled={options.pagesEnabled ?? true}
        permissions={options.permissions ?? ALL_PERMISSIONS}
        languages={options.languages}
        mode={mode}
        pageId={options.pageId}
      />
    </ToastProvider>,
  );
}

function siteWorkspace(site: SiteAdminSite, permissions: readonly string[]) {
  return (
    <ToastProvider>
      <SiteAdminFrame
        site={site}
        enabledModuleCodes={["PAGES"]}
        permissions={[...permissions]}
      >
        <SiteSection sectionKey="pages">
          <SitePagesPanel siteId={site.id} pagesEnabled permissions={permissions} />
        </SiteSection>
      </SiteAdminFrame>
    </ToastProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  push.mockReset();
  loadSitePages.mockResolvedValue(pageResult([draft()]));
  loadSitePageStatusCounts.mockResolvedValue({ ok: true, data: counts() });
  getSitePage.mockResolvedValue({ ok: true, data: draft() });
  createSitePage.mockResolvedValue({ ok: true, data: draft() });
  transitionSitePage.mockResolvedValue({ ok: true, data: draft({ status: "IN_REVIEW" }) });
  loadSitePageWorkflowHistory.mockResolvedValue({ ok: true, data: [] });
  loadSitePageRevisions.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [], etag: '"cms-content-page-1-r1"' } });
  restoreSitePageRevision.mockResolvedValue({ ok: true, data: { revision_number: 9, restored_from_revision: 1 } });
  deleteSitePage.mockResolvedValue({ ok: true, data: null });
  duplicateSitePage.mockResolvedValue({ ok: true, data: draft({ id: "page-copy", title: "Admissions (Copy)", slug: "admissions-copy", path: "/admissions-copy" }) });
  setSiteHomepage.mockResolvedValue({ ok: true, data: draft({ is_homepage: true }) });
  updateSitePage.mockResolvedValue({ ok: true, data: draft({ title: "Admissions updated" }) });
});

describe("SitePagesPanel", () => {
  it("offers a public link only for a published Page on the selected Site hostname", async () => {
    loadSitePages.mockResolvedValue(pageResult([draft({ status: "PUBLISHED", path: "/about" })]));
    render(siteWorkspace({ id: 11, name: "Informatics", code: "INFO", status: "ACTIVE", primaryDomain: { hostname: "informatics.uog.edu.et", status: "ACTIVE" } }, ALL_PERMISSIONS));
    const link = await screen.findByRole("link", { name: "View public Admissions" });
    expect(link.getAttribute("href")).toBe("https://informatics.uog.edu.et/about");
  });

  it("shows Visual Builder content when the normal Page editor opens", async () => {
    getSitePage.mockResolvedValue({
      ok: true,
      data: draft({
        blocks: [],
        metadata: {
          visual_layout: {
            schema_version: 1,
            rows: [{
              id: "row-1",
              type: "section",
              ratios: [100],
              columns: [{
                id: "col-1",
                type: "column",
                children: [{ id: "editor-1", type: "editor", props: { html: "<p>President message body</p>" } }],
              }],
            }],
          },
        },
      }),
    });
    renderEditor("edit", { pageId: "page-1" });
    expect(await screen.findByRole("button", { name: "Open Visual Builder" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Page content" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview draft" }));
    expect(await screen.findByText(/President message body/)).toBeTruthy();
    expect(screen.getByText(/uses a Visual Builder layout/i)).toBeTruthy();
    expect(screen.queryByText(/Images require an asset/i)).toBeNull();
  });

  it("shows a Visual Builder portrait in the normal Page editor", async () => {
    getSitePage.mockResolvedValue({
      ok: true,
      data: draft({
        blocks: [],
        metadata: {
          visual_layout: {
            schema_version: 1,
            rows: [{
              id: "row-1",
              type: "section",
              ratios: [100],
              columns: [{
                id: "col-1",
                type: "column",
                children: [{
                  id: "people-1",
                  type: "people",
                  props: { items: [{ id: "p1", name: "Yechale Kebede, PhD", asset_id: "123e4567-e89b-12d3-a456-426614174000" }] },
                }],
              }],
            }],
          },
        },
      }),
    });
    renderEditor("edit", { pageId: "page-1" });
    expect(await screen.findByRole("button", { name: "Open Visual Builder" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Page content" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview draft" }));
    expect(await screen.findByText(/Yechale Kebede, PhD/)).toBeTruthy();
    expect(screen.queryByText(/Images require an asset/i)).toBeNull();
  });

  it("saves a title change without replacing the Visual Builder layout", async () => {
    const visual = layoutFixtures[0]!.layout;
    getSitePage.mockResolvedValue({ ok: true, data: draft({ blocks: [], metadata: { visual_layout: visual } }) });
    renderEditor("edit", { pageId: "page-1" });
    fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), { target: { value: "President message" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateSitePage).toHaveBeenCalled());
    const payload = updateSitePage.mock.calls[0]?.[3] as { blocks?: unknown; metadata?: { visual_layout?: unknown }; title?: string };
    expect(payload.title).toBe("President message");
    expect(payload.blocks).toBeUndefined();
    expect(payload.metadata?.visual_layout).toEqual(visual);
  });

  it("deletes the open Page from the editor", async () => {
    renderEditor("edit", { pageId: "page-1" });
    fireEvent.click(await screen.findByRole("button", { name: "Delete page" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete page?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete page" }));
    await waitFor(() => expect(deleteSitePage).toHaveBeenCalledWith(11, "page-1"));
    expect(push).toHaveBeenCalledWith("/sites/11/admin/pages");
  });

  it("saves a shell-only change without resending builder blocks or metadata",async()=>{
    const metadata={visual_layout:layoutFixtures[0].layout};
    getSitePage.mockResolvedValue({ok:true,data:draft({layout:"FULL_WIDTH",metadata,blocks:[]})});
    renderEditor("edit",{pageId:"page-1"});
    const selector=await screen.findByRole("combobox",{name:"Page layout"});
    await waitFor(()=>expect(screen.getByRole("button",{name:"Save changes"}).hasAttribute("disabled")).toBe(false));
    fireEvent.mouseDown(selector);fireEvent.click(await screen.findByRole("option",{name:"Left Sidebar"}));
    fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
    await waitFor(()=>expect(updateSitePage).toHaveBeenCalledWith(11,"page-1",'"cms-content-page-1-r1"',{layout:"LEFT_SIDEBAR"}));
    expect(metadata.visual_layout).toEqual(layoutFixtures[0].layout);
  });

  it("assigns only published Pages allowed by the backend as the homepage", async () => {
    loadSitePages.mockResolvedValue(pageResult([
      draft({status:"PUBLISHED",can_set_homepage:true}),
      draft({id:"page-2",title:"Private draft",can_set_homepage:false}),
    ]));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", {name:"More actions for Admissions"}));
    fireEvent.click(await screen.findByRole("menuitem", {name:"Set as homepage"}));
    await waitFor(() => expect(setSiteHomepage).toHaveBeenCalledWith(11,"page-1"));
    fireEvent.click(await screen.findByRole("button", {name:"More actions for Private draft"}));
    expect(screen.queryByRole("menuitem", {name:"Set as homepage"})).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), {key:"Escape"});
  });

  it("renders a site-scoped accessible table and status dashboard", async () => {
    loadSitePages.mockResolvedValue(pageResult([
      draft(),
      draft({ id: "page-9", site: 22, title: "Hospital" }),
    ], 2));
    renderPanel();

    const table = await screen.findByRole("table", { name: "Pages for this Site" });
    await waitFor(() => expect(document.querySelector('[data-perf-section="pages"]')?.getAttribute("data-perf-pending")).toBe("false"));
    expect(within(table).getByText("Admissions")).toBeTruthy();
    expect(within(table).getByText("/admissions")).toBeTruthy();
    expect(await within(table).findByText("page-author")).toBeTruthy();
    expect(within(table).queryByText("Hospital")).toBeNull();
    expect(screen.getByRole("region", { name: "Page status dashboard" })).toBeTruthy();
    expect(screen.getByText("Total").parentElement?.textContent).toContain("1");
    expect(screen.getByRole("link", { name: "Preview Admissions" }).getAttribute("href")).toBe("/sites/11/admin/pages/page-1/preview");
    expect(screen.getByRole("link", { name: "Open Visual Builder for Admissions" }).getAttribute("href")).toBe("/sites/11/admin/pages/page-1/builder");
  });

  it("announces empty and failed API list states", async () => {
    loadSitePages.mockResolvedValueOnce(pageResult([]));
    const emptyView = renderPanel();
    expect(await screen.findByText("This Site does not have any Pages yet.")).toBeTruthy();
    emptyView.unmount();

    loadSitePages.mockResolvedValue({
      ok: false,
      error: {
        status: 403,
        code: "permission_denied",
        message: "Pages are unavailable to this account.",
        details: null,
        requestId: "request-1",
      },
    });
    renderPanel();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Pages are unavailable to this account.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("applies server search, status and Site-author filters and resets pagination", async () => {
    renderPanel();
    await screen.findByRole("table", { name: "Pages for this Site" });
    await waitFor(() => expect(document.querySelector('[data-perf-section="pages"]')?.getAttribute("data-perf-pending")).toBe("false"));

    fireEvent.change(screen.getByRole("textbox", { name: "Search Pages" }), {
      target: { value: "  admissions  " },
    });
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(screen.getByRole("option", { name: "Draft" }));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Author" }));
    fireEvent.click(await screen.findByRole("option", { name: "page-author" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(loadSitePages).toHaveBeenLastCalledWith(11, {
        search: "admissions",
        status: "DRAFT",
        author: 7,
        page: 1,
        page_size: 20,
        ordering: "-updated_at",
      });
    });
    await waitFor(() => expect(screen.getByRole("button", {name: "Reset"})).toHaveProperty("disabled", false));
    const calls = loadSitePages.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(screen.getByRole("textbox", {name: "Search Pages"})).toHaveProperty("value", ""));
    expect(await screen.findByText("Admissions")).toBeTruthy();
    expect(loadSitePages).toHaveBeenCalledTimes(calls); // valid first-page cache reused

  });

  it("uses API pagination and resets to the first page when sorting changes", async () => {
    loadSitePages.mockResolvedValue(pageResult([draft()], 41));
    renderPanel();
    await screen.findByRole("table", { name: "Pages for this Site" });
    await waitFor(() => expect(document.querySelector('[data-perf-section="pages"]')?.getAttribute("data-perf-pending")).toBe("false"));
    expect(screen.getByText("1–20 of 41")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(11, expect.objectContaining({ page: 2 })));

    fireEvent.click(screen.getByRole("button", { name: "Title" }));
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(11, expect.objectContaining({
      page: 1,
      ordering: "title",
    })));
  });

  it("opens full-page preview in a new tab and submits this Site's draft for review", async () => {
    renderPanel();
    const preview = await screen.findByRole("link", { name: "Preview Admissions" });
    expect(preview.getAttribute("href")).toBe("/sites/11/admin/pages/page-1/preview");
    expect(preview.getAttribute("target")).toBe("_blank");
    expect(preview.getAttribute("rel")).toContain("noopener");

    fireEvent.click(await screen.findByRole("button", { name: "Submit Admissions for review" }));
    expect(screen.getByRole("dialog", { name: "Submit Page?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm submit" }));
    await waitFor(() => expect(transitionSitePage).toHaveBeenCalledWith(11, "page-1", "submit", ""));
    expect(JSON.stringify(transitionSitePage.mock.calls)).not.toContain("22");
  });

  it("shows review controls only from backend-authorized actions and requires a rejection comment", async () => {
    loadSitePages.mockResolvedValue(pageResult([draft({
      status: "IN_REVIEW",
      available_actions: ["approve", "reject"],
      created_by: 100,
      submitted_by: 100,
    })]));
    renderPanel(11, true, ["content.pages.view"]);
    expect(await screen.findByRole("button", { name: "Approve Admissions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve Admissions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject Admissions" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit Admissions for review" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Publish Admissions" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Review queue" }));
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(
      11, expect.objectContaining({ status: "IN_REVIEW", page: 1 }),
    ));
    fireEvent.click(await screen.findByRole("button", { name: "Reject Admissions" }));
    expect(screen.getByRole("button", { name: "Confirm reject" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByRole("textbox", { name: "Reviewer comment (required)" }), {
      target: { value: "Please add sources." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm reject" }));
    await waitFor(() => expect(transitionSitePage).toHaveBeenCalledWith(
      11, "page-1", "reject", "Please add sources.",
    ));
  });

  it("shows append-only workflow history and reviewer feedback in a timeline", async () => {
    loadSitePageWorkflowHistory.mockResolvedValue({ ok: true, data: [{
      id: 1, from_status: "IN_REVIEW", to_status: "DRAFT", actor: 9,
      comment: "Please add sources.", created_at: "2026-03-20T10:00:00Z",
    }] });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "More actions for Admissions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Workflow history" }));
    expect(await screen.findByRole("dialog", { name: "Workflow history: Admissions" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Page status timeline" }).textContent).toContain("Please add sources.");
    expect(loadSitePageWorkflowHistory).toHaveBeenCalledWith(11, "page-1");
  });

  it("restores an older Page revision as a new draft with the current ETag", async () => {
    loadSitePages.mockResolvedValue(pageResult([draft({ revision_number: 8 })]));
    loadSitePageRevisions.mockResolvedValue({ ok: true, data: { count: 2, next: null, previous: null, etag: '"cms-content-page-1-r8"', results: [
      { id: 8, revision_number: 8, editor: "7", status: "DRAFT", changed_fields: [], content_hash: "latest", restored_from_revision: null, created_at: "2026-03-21T10:00:00Z" },
      { id: 1, revision_number: 1, editor: "7", status: "DRAFT", changed_fields: ["title"], content_hash: "older", restored_from_revision: null, created_at: "2026-03-20T10:00:00Z" },
    ] } });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "More actions for Admissions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Revisions" }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore as draft" }));
    expect(screen.getByText(/copied into a new editable draft/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }));
    await waitFor(() => expect(restoreSitePageRevision).toHaveBeenCalledWith(11, "page-1", 1, '"cms-content-page-1-r8"'));
  });

  it("defaults a new Page to the Site language", async () => {
    renderEditor("create", { languages: { defaultLanguage: "en-us", enabled: ["en-us", "am"] } });
    await screen.findByRole("heading", { name: "Create Page" });
    expect(screen.getByRole("combobox", { name: "Locale" }).textContent).toContain("en-us");
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Library hours" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Page" }));
    await waitFor(() => expect(createSitePage).toHaveBeenCalledWith(
      11,
      expect.objectContaining({ locale: "en-us", seo: {}, metadata: {} }),
    ));
    expect(push).toHaveBeenCalledWith("/sites/11/admin/pages/page-1/edit");
  });

  it("links Create page to the dedicated create screen", async () => {
    renderPanel();
    await screen.findByRole("table", { name: "Pages for this Site" });
    await waitFor(() => expect(document.querySelector('[data-perf-section="pages"]')?.getAttribute("data-perf-pending")).toBe("false"));
    expect(screen.getByRole("link", { name: "Create page" }).getAttribute("href")).toBe("/sites/11/admin/pages/new");
    expect(screen.getByRole("link", { name: "Edit Admissions" }).getAttribute("href")).toBe("/sites/11/admin/pages/page-1/edit");
  });

  it("starts a new Page blank and fills the slug from the title until it is edited", async () => {
    renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    const title = screen.getByRole("textbox", { name: "Title" });
    const slug = screen.getByRole("textbox", { name: "Slug" });
    expect(title).toHaveProperty("value", "");
    expect(slug).toHaveProperty("value", "");
    expect(screen.queryByRole("textbox", { name: "Block 1 JSON" })).toBeNull();
    expect(screen.getByRole("button", { name: "Create Page" })).toHaveProperty("disabled", true);

    fireEvent.change(title, { target: { value: "Graduate Admissions 2027" } });
    expect(slug).toHaveProperty("value", "graduate-admissions-2027");
    fireEvent.change(slug, { target: { value: "grad-admissions" } });
    fireEvent.change(title, { target: { value: "Graduate Admissions" } });
    expect(slug).toHaveProperty("value", "grad-admissions");
  });

  it("loads ordinary blocks into the rich-text editor and keeps designed layouts in Visual Builder", async () => {
    getSitePage.mockResolvedValueOnce({ ok: true, data: draft({
      blocks: [
        { type: "paragraph", html: "<p>Apply now</p>" },
        { type: "button", label: "Learn more", href: "/apply" },
      ],
    }) });
    const simple = renderEditor("edit", { pageId: "page-1" });
    const content = await screen.findByRole("textbox", { name: "Page content" });
    expect(content.textContent).toContain("Apply now");
    expect(content.textContent).toContain("Learn more");
    expect(screen.queryByText(/JSON|Advanced|Add .*block|Extra blocks/i)).toBeNull();
    simple.unmount();

    getSitePage.mockResolvedValueOnce({ ok: true, data: draft({
      blocks: [{ type: "slider", slides: [] }],
    }) });
    renderEditor("edit", { pageId: "page-1" });
    expect(await screen.findByText(/designed layout/i)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Page content" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Visual Builder" })).toBeTruthy();
  });

  it("drafts rich text on the create screen and saves it as Page blocks", async () => {
    renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Admissions" } });
    const content = await screen.findByRole("textbox", { name: "Page content" });
    content.innerHTML = "<h2>Welcome</h2><p>Apply <strong>now</strong>.</p><ul><li>Transcripts</li></ul>";
    fireEvent.input(content);
    expect(screen.getByRole("button", { name: "Visual Builder" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Create Page" }));
    await waitFor(() => expect(createSitePage).toHaveBeenCalledWith(11, expect.objectContaining({
      blocks: [
        { type: "heading", level: 2, text: "Welcome" },
        { type: "paragraph", html: "<p>Apply <strong>now</strong>.</p>" },
        { type: "list", style: "unordered", items: ["Transcripts"] },
      ],
    })));
  });

  it("blocks create without create permission on the editor screen", async () => {
    renderEditor("create", { permissions: ["content.pages.view"] });
    expect(await screen.findByText(/do not have permission to create Pages/i)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull();
  });

  it("creates and edits only with the matching permission and current ETag", async () => {
    const createView = renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
      target: { value: "Admissions" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Page" }));
    await waitFor(() => expect(createSitePage).toHaveBeenCalledWith(11, {
      layout:"FULL_WIDTH",
      title: "Admissions",
      slug: "admissions",
      parent: null,
      locale: "en",
      visibility: "PUBLIC",
      metadata: {},
      seo: {},
      blocks: [],
    }));
    expect(push).toHaveBeenCalledWith("/sites/11/admin/pages/page-1/edit");
    createView.unmount();

    renderEditor("edit", { pageId: "page-1" });
    await waitFor(() => expect(getSitePage).toHaveBeenCalledWith(11, "page-1"));
    fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
      target: { value: "Admissions updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateSitePage).toHaveBeenCalledWith(
      11,
      "page-1",
      '"cms-content-page-1-r1"',
      {
        layout: "FULL_WIDTH", title: "Admissions updated", slug: "admissions", visibility: "PUBLIC",
        parent: null, metadata: {}, seo: {},
      },
    ));
  });

  it("does not navigate back to the former Site when its save completes after unmount", async () => {
    let release!: (value: unknown) => void;
    updateSitePage.mockImplementationOnce(() => new Promise(resolve => {release = resolve;}));
    const view = renderEditor("edit", {pageId: "page-1"});
    fireEvent.change(await screen.findByRole("textbox", {name: "Title"}), {target: {value: "Old Site write"}});
    fireEvent.click(screen.getByRole("button", {name: "Save changes"}));
    await waitFor(() => expect(updateSitePage).toHaveBeenCalled());
    view.unmount();
    await act(async () => release({ok: true, data: draft({title: "Old Site write"})}));
    expect(push).not.toHaveBeenCalled();
  });

  it("assigns a Site sidebar without replacing the builder document", async () => {
    const snapshot = { id: "sidebar-1", site: 11, version: 1, name: "Department navigation", components: [{ id: "links", type: "menu" as const, menu_id: "menu-1", items: [{ label: "Student support", href: "/support", children: [] }] }] };
    vi.mocked(listSiteSidebars).mockResolvedValueOnce({ ok: true, data: [
      { id: "sidebar-1", site: 11, name: "Department navigation", version: 1, status: "ACTIVE", components: [], snapshot },
      { id: "foreign", site: 12, name: "Foreign navigation", version: 1, status: "ACTIVE", components: [] },
    ] });
    getSitePage.mockResolvedValue({ ok: true, data: draft({ layout: "LEFT_SIDEBAR", sidebar: null, blocks: [], metadata: { visual_layout: layoutFixtures[0].layout } }) });
    renderEditor("edit", { pageId: "page-1" });
    await waitFor(() => expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Reusable sidebar" }));
    expect(screen.queryByRole("option", { name: "Foreign navigation" })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: "Department navigation" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview draft" }));
    await screen.findByRole("link", { name: "Student support" });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateSitePage).toHaveBeenCalledWith(11, "page-1", '\"cms-content-page-1-r1\"', { layout: "LEFT_SIDEBAR", sidebar: "sidebar-1" }));
  });

  it("surfaces stale edit conflicts without losing the form", async () => {
    updateSitePage.mockResolvedValue({
      ok: false,
      error: { status: 409, code: "conflict", message: "Content changed. Retrieve the current Page.", details: null, requestId: null },
    });
    renderEditor("edit", { pageId: "page-1" });
    await screen.findByRole("heading", { name: "Edit Page" });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Content changed/i)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveProperty("value", "Admissions");
    fireEvent.click(screen.getByRole("button", { name: "Reload latest" }));
    await waitFor(() => expect(getSitePage).toHaveBeenCalledTimes(2));
  });

  it("offers a simple preview without technical controls and creates a visual draft on request", async () => {
    renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    expect(screen.queryByText(/JSON|Advanced|Add .*block|Extra blocks/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview draft" }));
    expect(screen.getByText("Private draft preview")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Campus" } });
    fireEvent.click(screen.getByRole("button", { name: "Visual Builder" }));
    expect(screen.queryByRole("textbox", { name: "Page content" })).toBeNull();
    expect(createSitePage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Create and open Visual Builder" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/11/admin/pages/page-1/builder"));
    expect(createSitePage).toHaveBeenCalledWith(11, expect.objectContaining({ title: "Campus", blocks: [] }));
  });

  it("keeps normal creation available when the builder is disabled", async () => {
    renderEditor("create", { builderEnabled: false });
    expect(await screen.findByRole("textbox", { name: "Page content" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Visual Builder" })).toBeNull();
  });

  it("shows SEO title, description and social image fallbacks with format limits", async () => {
    renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    expect(screen.getByRole("textbox", { name: "SEO title" }).getAttribute("maxlength")).toBe("120");
    expect(screen.getByRole("textbox", { name: "Meta description" }).getAttribute("maxlength")).toBe("300");
    expect(screen.queryByRole("textbox", { name: /image reference/i })).toBeNull();
    expect(screen.getByRole("alert", { name: "Effective SEO preview" }).textContent).toContain("Site name (default)");
  });

  it("saves Page SEO fields and reloads them in the editor", async () => {
    const values = { meta_title: "Admissions SEO", meta_description: "Apply to the university" };
    const view = renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Admissions" } });
    fireEvent.change(screen.getByRole("textbox", { name: "SEO title" }), { target: { value: values.meta_title } });
    fireEvent.change(screen.getByRole("textbox", { name: "Meta description" }), { target: { value: values.meta_description } });
    fireEvent.click(screen.getByRole("button", { name: "Create Page" }));
    await waitFor(() => expect(createSitePage).toHaveBeenCalledWith(11, expect.objectContaining({ seo: values })));
    view.unmount();
    getSitePage.mockResolvedValueOnce({ ok: true, data: draft({ seo: values }) });
    renderEditor("edit", { pageId: "page-1" });
    expect(await screen.findByRole("textbox", { name: "SEO title" })).toHaveProperty("value", values.meta_title);
    expect(screen.getByRole("textbox", { name: "Meta description" })).toHaveProperty("value", values.meta_description);
  });

  it("shows the frozen private revision and sends its exact ETag when publishing",async()=>{
    const visual=structuredClone(layoutFixtures[0]!.layout);
    const row=draft({status:"APPROVED",revision_number:8,metadata:{visual_layout:visual},available_actions:["publish"]});
    loadSitePages.mockResolvedValue(pageResult([row]));
    getSitePagePreview.mockResolvedValue({ok:true,data:{revision_id:80,revision_number:8,status:"APPROVED",content_hash:"hash",approval_id:4,reviewed_revision_id:79,approved_revision_id:80,etag:'"cms-content-page-1-r8"',page:{title:"Reviewed Page",path:"/admissions",site:11,blocks:[],metadata:{visual_layout:visual},seo:{}}}});
    renderPanel();
    fireEvent.click(await screen.findByRole("button",{name:"Publish Admissions"}));
    await screen.findByText("Private revision 8");
    expect(screen.getByRole("heading",{name:"Reviewed Page"})).toBeTruthy();
    expect(screen.getByRole("img",{name:"Campus"}).getAttribute("src")).toContain("/admin/sites/11/pages/page-1/preview-media/8/");
    fireEvent.click(screen.getByRole("button",{name:"Confirm publish"}));
    await waitFor(()=>expect(transitionSitePage).toHaveBeenCalledWith(11,"page-1","publish","",'"cms-content-page-1-r8"'));
    expect(getSitePagePreview).toHaveBeenCalledWith(11,"page-1",8);
  });

  it("previews the shared visual fixture and rejects unsupported layout versions before saving", async () => {
    getSitePage.mockResolvedValue({ok:true,data:draft({metadata:{visual_layout:layoutFixtures[0]!.layout}})});
    const view = renderEditor("edit", { pageId: "page-1" });
    await screen.findByText(/uses a Visual Builder layout/i);
    fireEvent.click(screen.getByRole("button",{name:"Preview draft"}));
    expect(screen.getByRole("region",{name:"Image slider"})).toBeTruthy();
    expect(screen.getByRole("heading",{name:"Our university"})).toBeTruthy();
    view.unmount();
    getSitePage.mockResolvedValue({ok:true,data:draft({metadata:{visual_layout:{schema_version:99,rows:[]}}})});
    renderEditor("edit", {pageId:"page-1"});
    await screen.findByText(/uses a Visual Builder layout/i);
    expect(screen.getByRole("button",{name:"Save changes"})).toHaveProperty("disabled",true);
    expect(updateSitePage).not.toHaveBeenCalled();
  });

  it("uses the Page editor dirty state for Site switches even outside a form element", async () => {
    renderEditor("create");
    const title = await screen.findByRole("textbox", {name: "Title"});
    expect(await confirmSiteSwitch(22)).toBe(true);
    fireEvent.change(title, {target: {value: "Private unsaved page"}});
    const cancelled = confirmSiteSwitch(22);
    fireEvent.click(within(await screen.findByRole("dialog", {name: "Discard unsaved changes?"})).getByRole("button", {name: "Cancel"}));
    expect(await cancelled).toBe(false);
    expect(title).toHaveProperty("value", "Private unsaved page");
    const accepted = confirmSiteSwitch(22);
    fireEvent.click(await screen.findByRole("button", {name: "Discard and switch"}));
    expect(await accepted).toBe(true);
  });

  it("asks before discarding unsaved editor changes", async () => {
    renderEditor("create");
    await screen.findByRole("heading", { name: "Create Page" });
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
      target: { value: "Changed title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog", {name: "Discard unsaved changes?"});
    expect(within(dialog).getByText("Discard your unsaved Page changes?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", {name: "Cancel"}));
    expect(screen.getByRole("heading", { name: "Create Page" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(await screen.findByRole("dialog", {name: "Discard unsaved changes?"})).getByRole("button", {name: "Discard"}));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/11/admin/pages"));
  });

  it("blocks management and protected reads when the PAGES module is off", async () => {
    renderPanel(11, false);
    expect(screen.getByRole("link", {name: "Create page"}).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/Create, edit and workflow changes are blocked/)).toBeTruthy();
    expect(loadSitePages).not.toHaveBeenCalled();
    expect(transitionSitePage).not.toHaveBeenCalled();
  });

  it("clears filter and page state when the selected Site changes", async () => {
    const view = renderPanel(11);
    await screen.findByRole("table", { name: "Pages for this Site" });
    await waitFor(() => expect(document.querySelector('[data-perf-section="pages"]')?.getAttribute("data-perf-pending")).toBe("false"));
    fireEvent.change(screen.getByRole("textbox", { name: "Search Pages" }), {
      target: { value: "admissions" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(
      11,
      expect.objectContaining({ search: "admissions", page: 1 }),
    ));

    view.rerender(
      <ToastProvider>
        <SitePagesPanel siteId={22} pagesEnabled permissions={ALL_PERMISSIONS} />
      </ToastProvider>,
    );
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(
      22,
      expect.objectContaining({ search: undefined, status: undefined, page: 1 }),
    ));
    expect(screen.getByRole("textbox", { name: "Search Pages" })).toHaveProperty("value", "");
    expect(screen.queryByText("Admissions")).toBeNull();
  });

  it("does not fetch or expose Pages without view permission", () => {
    renderPanel(11, true, ["content.pages.create"]);
    expect(screen.getByText(/do not have permission to view Pages/)).toBeTruthy();
    expect(loadSitePages).not.toHaveBeenCalled();
    expect(loadSitePageStatusCounts).not.toHaveBeenCalled();
  });

  it("switches Site scope and enforces view-only access across the admin workspace", async () => {
    loadSitePages.mockImplementation(async (siteId: number) => pageResult([
      draft({
        site: siteId,
        title: siteId === 11 ? "Informatics Admissions" : "Medicine Admissions",
      }),
    ]));
    const informatics: SiteAdminSite = {
      id: 11,
      name: "Informatics",
      code: "INFORMATICS",
      status: "ACTIVE",
    };
    const medicine: SiteAdminSite = {
      id: 22,
      name: "Medicine",
      code: "MEDICINE",
      status: "ACTIVE",
    };
    const view = render(siteWorkspace(informatics, ALL_PERMISSIONS));
    await screen.findByText("Informatics Admissions");

    view.rerender(siteWorkspace(medicine, ["content.pages.view"]));
    await screen.findByText("Medicine Admissions");
    await waitFor(() => expect(loadSitePages).toHaveBeenLastCalledWith(
      22,
      expect.objectContaining({ search: undefined, status: undefined, page: 1 }),
    ));
    expect(screen.queryByText("Informatics Admissions")).toBeNull();
    expect(screen.queryByRole("link", { name: "Create page" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Edit/ })).toBeNull();
  });

  it("edits a published Page in place without cloning a working draft", async () => {
    const published = draft({
      id: "live-1",
      status: "PUBLISHED",
      title: "Admissions",
      etag: '"cms-content-live-1-r1"',
    });
    loadSitePages.mockResolvedValue(pageResult([published]));
    getSitePage.mockResolvedValue({ ok: true, data: published });
    renderPanel();

    const edit = await screen.findByRole("link", { name: "Edit Admissions" });
    expect(edit.getAttribute("href")).toBe("/sites/11/admin/pages/live-1/edit");

    renderEditor("edit", { pageId: "live-1" });
    await screen.findByRole("heading", { name: "Edit Page" });
    expect(screen.getByText(/Save applies your changes to the public site immediately/i)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Slug" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("combobox", { name: "Parent Page" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("duplicates a Page as a draft and opens the copy", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "More actions for Admissions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(duplicateSitePage).toHaveBeenCalledWith(11, "page-1"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/11/admin/pages/page-copy/edit"));
  });

  it("archives a published Page through Delete and Delete selected", async () => {
    const live = draft({
      id: "live-delete",
      status: "PUBLISHED",
      title: "Archive me",
      available_actions: ["unpublish", "archive"],
      etag: '"cms-content-live-delete-r1"',
    });
    const other = draft({
      id: "live-delete-2",
      status: "PUBLISHED",
      title: "Archive us",
      available_actions: ["unpublish", "archive"],
      etag: '"cms-content-live-delete-2-r1"',
    });
    loadSitePages.mockResolvedValue(pageResult([live, other]));
    getSitePage.mockImplementation(async (_site: number, id: string) => ({
      ok: true,
      data: id === other.id ? other : live,
    }));
    transitionSitePage.mockResolvedValue({
      ok: true,
      data: draft({ ...live, status: "ARCHIVED", available_actions: [] }),
    });
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "More actions for Archive me" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const single = await screen.findByRole("dialog", { name: "Delete page?" });
    fireEvent.click(within(single).getByRole("button", { name: "Delete page" }));
    await waitFor(() => expect(transitionSitePage).toHaveBeenCalledWith(
      11, "live-delete", "archive", "", '"cms-content-live-delete-r1"',
    ));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete page?" })).toBeNull());

    transitionSitePage.mockClear();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Archive me" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Archive us" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    const bulk = await screen.findByRole("dialog", { name: "Delete selected pages?" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Delete selected" }));
    await waitFor(() => expect(transitionSitePage.mock.calls.some((call) => call[2] === "archive")).toBe(true));
  });
});

vi.mock("@/data/read-client", async()=>{const source0=await import("@/app/sites/page-actions");return {loadSitePages:(...args:unknown[])=>(source0.loadSitePages as (...values:unknown[])=>unknown)(...args.slice(0,2)),loadSitePageAuthors:async(site:number)=>({ok:true,data:{count:site===11?1:0,next:null,previous:null,results:site===11?[{id:7,name:"page-author",site}]:[]}}),loadSitePageStatusCounts:(...args:unknown[])=>(source0.loadSitePageStatusCounts as (...values:unknown[])=>unknown)(...args.slice(0,1))};});
