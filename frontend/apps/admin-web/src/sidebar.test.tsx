import { fireEvent, render, screen, waitFor, within } from "@/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {WorkspaceProvider, type WorkspacePayload} from "@/workspace";
import {SidebarCollapseProvider} from "@/sidebar-collapse";

const pathname = vi.fn(() => "/");
const push = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => pathname(),
  useRouter: () => ({ push }),
}));

// `useLinkStatus` reports the enclosing link's navigation; the mock marks the
// link whose href matches `linkState.pending` as in flight.
const linkState = vi.hoisted(() => ({ pending: "" }));
vi.mock("next/link", async () => {
  const { createContext, useContext } = await import("react");
  const Pending = createContext(false);
  return {
    default: ({
      href,
      children,
      ...props
    }: React.ComponentProps<"a"> & { href: string }) => (
      <Pending.Provider value={href === linkState.pending}>
        <a href={href} {...props}>
          {children}
        </a>
      </Pending.Provider>
    ),
    useLinkStatus: () => ({ pending: useContext(Pending) }),
  };
});

const signInAgainIfExpired = vi.fn(async () => true);
vi.mock("@/session-watch", () => ({ signInAgainIfExpired: () => signInAgainIfExpired() }));

import { DesktopSidebar as Sidebar } from "@/sidebar";
function DesktopSidebar(){
  return (
    <WorkspaceProvider>
      <SidebarCollapseProvider>
        <Sidebar />
      </SidebarCollapseProvider>
    </WorkspaceProvider>
  );
}

const SITES = [
  { id: 2, name: "Informatics", code: "INFORMATICS", status: "ACTIVE" as const },
  { id: 3, name: "Medicine", code: "MEDICINE", status: "ACTIVE" as const },
];

const PLATFORM_ADMIN: string[] = [
  "platform.dashboard.view",
  "platform.organizations.view",
  "sites.view",
  "platform.sites.manage_registry",
  "platform.roles.view",
];

let payload: WorkspacePayload;
let fetchMock: ReturnType<typeof vi.fn>;

function respond(next: {platformPermissions?: string[]; site?: {id: number; enabledModuleCodes: string[]; permissions: string[]; primaryDomain?: {hostname: string; status: "ACTIVE" | "INACTIVE"}}}) {
  const current = next.site;
  payload = {schemaVersion: 1, version: "fixture-v1", platformPermissions: next.platformPermissions ?? [], site: current ? {...SITES.find(row => row.id === current.id)!, ...current, organization: {id: 1, name: "University"}, defaultLanguage: "en-us", enabledLanguages: ["en-us"], primaryDomain: current.primaryDomain ?? null, homepageId: null} : null};
}

beforeEach(() => {
  pathname.mockReturnValue("/");
  linkState.pending = "";
  push.mockReset();
  respond({ platformPermissions: PLATFORM_ADMIN });
  fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => url.includes("/sites/?") ? {results: SITES, count: 2} : payload }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function linkNamed(label: string) {
  return screen.queryAllByRole("link").find((link) => link.textContent?.includes(label));
}

describe("DesktopSidebar — platform workspace", () => {
  it("renders platform sections as base-path-relative links for a platform administrator", async () => {
    render(<DesktopSidebar />);

    const nav = await screen.findByRole("navigation", { name: "Admin sections" });
    await within(nav).findByText("Organizations");
    expect(screen.getByText("UoG Digital Platform")).toBeTruthy();
    expect(screen.getByText("Platform administration")).toBeTruthy();
    expect(screen.getByRole("img", { name: "University of Gondar logo" }).getAttribute("src")).toBe("/admin/uog-main-logo.webp");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
    expect(linkNamed("Dashboard")?.getAttribute("href")).toBe("/");
    expect(linkNamed("Organizations")?.getAttribute("href")).toBe("/organizations");
    expect(linkNamed("Sites")?.getAttribute("href")).toBe("/sites");
    expect(linkNamed("Modules")?.getAttribute("href")).toBe("/modules");
    expect(fetchMock).toHaveBeenCalledWith("/admin/api/workspace/", expect.objectContaining({ cache: "no-store" }));
  });

  it("marks the current section with aria-current, with or without the base path", async () => {
    pathname.mockReturnValue("/admin/organizations");
    render(<DesktopSidebar />);
    await screen.findByText("Organizations");
    expect(linkNamed("Organizations")?.getAttribute("aria-current")).toBe("page");
    expect(linkNamed("Sites")?.getAttribute("aria-current")).toBeNull();
  });

  it("shows click feedback only on the link whose navigation is in flight", async () => {
    linkState.pending = "/organizations";
    render(<DesktopSidebar />);
    await screen.findByText("Organizations");
    expect(linkNamed("Organizations")?.querySelector("[data-nav-pending]")).not.toBeNull();
    expect(linkNamed("Sites")?.querySelector("[data-nav-pending]")).toBeNull();
    // Decorative: the link keeps its name and the current page keeps aria-current.
    expect(linkNamed("Organizations")?.querySelector("[data-nav-pending]")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("hides platform navigation from a Site-only account and offers its Sites", async () => {
    respond({ platformPermissions: [] });
    render(<DesktopSidebar />);

    expect(await screen.findByText(/Platform administration is not assigned/)).toBeTruthy();
    for (const label of ["Dashboard", "Organizations", "Sites", "Domains", "Modules", "Assistant", "Settings", "Access control"]) {
      expect(linkNamed(label)).toBeUndefined();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", {name: /^Workspace:/}));
    expect(await screen.findByRole("button", {name: "Medicine"})).toBeTruthy();

  });

  it("switches to a Site workspace from the keyboard-operable selector", async () => {
    render(<DesktopSidebar />);
    const selector = await screen.findByRole("button", {name: /^Workspace:/});
    await waitFor(() => expect(selector).toHaveProperty("disabled", false));
    fireEvent.click(selector);
    fireEvent.click(await screen.findByRole("button", {name: "Medicine"}));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sites/3/admin"));
  });

  it("reports a failed workspace read instead of an empty menu", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    render(<DesktopSidebar />);
    expect(await screen.findByText(/Navigation could not be loaded/)).toBeTruthy();
  });

  it("tells a signed-out user to sign in again instead of hiding navigation silently", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) });
    render(<DesktopSidebar />);
    expect(await screen.findByText(/Your session has expired/)).toBeTruthy();
    expect(screen.queryByText(/Platform administration is not assigned/)).toBeNull();
    expect(signInAgainIfExpired).toHaveBeenCalledTimes(1);
  });

  it("does not start a new sign-in for other failures", async () => {
    signInAgainIfExpired.mockClear();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    render(<DesktopSidebar />);
    expect(await screen.findByText(/Navigation could not be loaded/)).toBeTruthy();
    expect(signInAgainIfExpired).not.toHaveBeenCalled();
  });
});

describe("DesktopSidebar — Site workspace", () => {
  it("shows the Visual Builder menu and keeps it active while editing a Page canvas",async()=>{
    pathname.mockReturnValue("/sites/2/admin/pages/page-id/builder");
    respond({platformPermissions:[],site:{id:2,enabledModuleCodes:["PAGES","VISUAL_BUILDER"],permissions:["content.pages.view","content.pages.update"]}});
    render(<DesktopSidebar/>);
    const nav=await screen.findByRole("navigation",{name:"Site sections"});
    const builder=await within(nav).findByRole("link",{name:/Visual Builder/});
    expect(builder.getAttribute("href")).toBe("/sites/2/admin/builder");
    expect(builder.getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link",{name:/Pages Create and publish pages/}).getAttribute("aria-current")).toBeNull();
  });
  it("shows the active Site and only its enabled, authorized sections", async () => {
    pathname.mockReturnValue("/sites/2/admin/pages");
    respond({
      platformPermissions: [],
      site: {
        id: 2,
        enabledModuleCodes: ["PAGES", "MENUS"],
        permissions: ["content.pages.view"],
        primaryDomain: { hostname: "informatics.uog.local", status: "ACTIVE" },
      },
    });
    render(<DesktopSidebar />);

    const nav = await screen.findByRole("navigation", { name: "Site sections" });
    expect(within(nav).queryByText("UoG Digital Platform")).toBeNull();
    expect(within(nav).queryByText("Informatics")).toBeNull();
    expect(within(nav).queryByText("informatics.uog.local")).toBeNull();
    expect(within(nav).queryByText("Active")).toBeNull();
    expect(screen.getByText("UoG Digital Platform")).toBeTruthy();
    expect(await screen.findByText("Informatics")).toBeTruthy();
    const pages = within(nav).getAllByRole("link").find((link) => link.textContent?.includes("Pages"));
    expect(pages?.getAttribute("href")).toBe("/sites/2/admin/pages");
    expect(pages?.getAttribute("aria-current")).toBe("page");
    expect(within(nav).getAllByRole("link").find((link) => link.textContent?.includes("Dashboard"))?.getAttribute("href"))
      .toBe("/sites/2/admin");
    // MENUS is enabled but menu.read was not granted; POSTS is not enabled.
    expect(within(nav).getByRole("group", { name: "Overview" })).toBeTruthy();
    expect(within(nav).getByRole("group", { name: "CMS" })).toBeTruthy();
    expect(within(nav).queryByRole("group", { name: "Appearance" })).toBeNull();
    expect(within(nav).queryAllByRole("link").some((link) => link.textContent?.includes("Menus"))).toBe(false);
    expect(within(nav).queryAllByRole("link").some((link) => link.textContent?.includes("Posts"))).toBe(false);
    expect(screen.queryByRole("button", {name: /^Workspace:/})).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/admin/api/workspace/?site=2", expect.objectContaining({ cache: "no-store" }));
  });

  it("rejects an invalid active-Site payload rather than rendering sections", async () => {
    pathname.mockReturnValue("/sites/99/admin");
    respond({platformPermissions: []});
    render(<DesktopSidebar/>);
    expect(await screen.findByText(/Navigation could not be loaded/)).toBeTruthy();
    expect(linkNamed("Pages")).toBeUndefined();
  });

  it("collapses to an icon rail and expands again from the toggler", async () => {
    render(<DesktopSidebar />);
    await screen.findByRole("navigation", { name: "Admin sections" });
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    expect(screen.queryByText("Platform")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Admin sections" })).getByText("Platform")).toBeTruthy();
  });
});
