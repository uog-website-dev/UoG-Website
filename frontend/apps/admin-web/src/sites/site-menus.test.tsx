import { fireEvent, render, screen, waitFor, within } from "@/test/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@uog/ui";

import type { MenuLocationState, SiteNavigation } from "@/app/sites/menu-actions";

const loadSiteNavigation = vi.fn();
const loadSiteMenu = vi.fn();
const createSiteMenu = vi.fn();
const createMenuLink = vi.fn();
const reorderSiteMenu = vi.fn();
const setMenuActive = vi.fn();
const updateSiteMenu = vi.fn();
const loadMenuTargets = vi.fn();

vi.mock("@/app/sites/menu-actions", () => ({
  loadMenuLocations: vi.fn().mockResolvedValue({ok:true,data:[]}),
  saveMenuLocation: vi.fn(), publishMenuLocation: vi.fn(),
  loadSiteMenu: (...args: unknown[]) => loadSiteMenu(...args),
  loadSiteNavigation: (...args: unknown[]) => loadSiteNavigation(...args),
  loadMenuTargets: (...args: unknown[]) => loadMenuTargets(...args),
  createSiteMenu: (...args: unknown[]) => createSiteMenu(...args),
  createMenuLink: (...args: unknown[]) => createMenuLink(...args),
  reorderSiteMenu: (...args: unknown[]) => reorderSiteMenu(...args),
  setMenuActive: (...args: unknown[]) => setMenuActive(...args),
  updateSiteMenu: (...args: unknown[]) => updateSiteMenu(...args),
}));

import { SiteMenusPanel } from "./site-menus";

const FULL = ["menu.read", "menu.write", "menu.publish"];

function headerState(): MenuLocationState {
  return {
    menu: {
      id: "menu-1",
      site: 11,
      location: "header",
      name: "Header",
      is_active: true,
      is_global: false,
    },
    etag: '"menu-1-v3"',
    items: [
      { id: "a", label: "About", parent: null, sort_order: 0, target: "/about", item_type: "custom", is_active: true },
      { id: "b", label: "News", parent: null, sort_order: 1, target: "/news", item_type: "custom", is_active: true },
    ],
  };
}

function navigation(overrides: Partial<SiteNavigation> = {}): SiteNavigation {
  return {
    menus: [headerState()],
    inheritance: [],
    ...overrides,
  };
}

function withinMenuItems(): string[] {
  const list = screen.getByRole("list", { name: "Menu items" });
  return within(list).getAllByRole("listitem").map((row) => row.getAttribute("aria-label") ?? "");
}

function renderPanel(
  siteId = 11,
  menusEnabled: boolean | null = true,
  permissions: readonly string[] = FULL,
) {
  return render(
    <ToastProvider>
      <SiteMenusPanel siteId={siteId} menusEnabled={menusEnabled} permissions={permissions} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  loadSiteNavigation.mockResolvedValue({ ok: true, data: navigation() });
  reorderSiteMenu.mockResolvedValue({ ok: true, data: { etag: '"menu-1-v4"' } });
  createSiteMenu.mockResolvedValue({ ok: true, data: headerState().menu });
  updateSiteMenu.mockResolvedValue({ ok: true, data: headerState().menu });
  loadMenuTargets.mockResolvedValue({
    ok: true,
    data: { pages: [], posts: [], pagesAvailable: true, postsAvailable: true, documentsAvailable: true },
  });
});

describe("SiteMenusPanel", () => {
  it("waits for an item save and refreshed menu ETag before publishing", async () => {
    const initial = headerState(); initial.menu.is_active = false;
    loadSiteNavigation.mockResolvedValue({ok:true,data:navigation({menus:[initial]})});
    let complete!: (value: unknown) => void;
    createMenuLink.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    setMenuActive.mockResolvedValue({ok:true,data:{}});
    renderPanel();
    const publish = await screen.findByRole("button", {name:"Publish Header"});
    const form = screen.getByRole("form",{name:"Add to Header"});
    fireEvent.change(within(form).getByRole("textbox",{name:"Item label"}),{target:{value:"Admissions"}});
    fireEvent.change(within(form).getByRole("textbox",{name:"Path"}),{target:{value:"/admissions"}});
    fireEvent.click(within(form).getByRole("button",{name:"Add link"}));
    await waitFor(()=>expect((publish as HTMLButtonElement).disabled).toBe(true));
    expect(setMenuActive).not.toHaveBeenCalled();
    const refreshed={...initial,etag:'"menu-1-v4"'};
    loadSiteNavigation.mockResolvedValue({ok:true,data:navigation({menus:[refreshed]})});
    complete({ok:true,data:{}});
    await waitFor(()=>expect((screen.getByRole("button",{name:"Publish Header"}) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button",{name:"Publish Header"}));
    await waitFor(()=>expect(setMenuActive).toHaveBeenCalledWith(11,"menu-1",'"menu-1-v4"',true));
  });

  it("reorders the header with the keyboard-reachable move control and only for this Site", async () => {
    renderPanel(11);
    expect(await screen.findByRole("heading", { name: "Menus" })).toBeTruthy();
    const moveDown = await screen.findByRole("button", { name: "Move About down" });
    expect(moveDown.tagName).toBe("BUTTON");
    moveDown.focus();
    expect(document.activeElement).toBe(moveDown);
    fireEvent.click(moveDown);
    await waitFor(() => expect(reorderSiteMenu).toHaveBeenCalledTimes(1));
    expect(reorderSiteMenu).toHaveBeenCalledWith(11, "menu-1", '"menu-1-v3"', null, ["b", "a"]);
    expect(loadSiteNavigation).toHaveBeenCalledWith(11, false);
    expect(JSON.stringify(reorderSiteMenu.mock.calls)).not.toContain("22");
    expect(loadMenuTargets).toHaveBeenCalledWith(11);
    expect(screen.queryByText("Hospital")).toBeNull();
  });

  it("shows the reloaded menu order after a move", async () => {
    const moved = headerState();
    moved.items = [
      { id: "b", label: "News", parent: null, sort_order: 0, target: "/news", item_type: "custom", is_active: true },
      { id: "a", label: "About", parent: null, sort_order: 1, target: "/about", item_type: "custom", is_active: true },
    ];
    loadSiteNavigation
      .mockResolvedValueOnce({ ok: true, data: navigation() })
      .mockResolvedValue({ ok: true, data: navigation({ menus: [moved] }) });
    renderPanel(11);
    fireEvent.click(await screen.findByRole("button", { name: "Move About down" }));
    await waitFor(() => {
      const labels = withinMenuItems();
      expect(labels.indexOf("News")).toBeLessThan(labels.indexOf("About"));
    });
  });

  it("creates an unassigned local menu and renames it without changing placement", async () => {
    renderPanel(11);
    fireEvent.click(await screen.findByRole("button", { name: "New menu" }));
    fireEvent.change(await screen.findByLabelText(/New menu name/), { target: { value: "Footer" } });
    fireEvent.click(screen.getByRole("button", { name: "Create menu" }));
    await waitFor(() => expect(createSiteMenu).toHaveBeenCalledWith(11, "", "Footer"));
    expect(JSON.stringify(createSiteMenu.mock.calls)).not.toContain("22");

    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Header" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "Edit Header" }));
    fireEvent.change(screen.getByLabelText(/Local menu name/), { target: { value: "Campus header" } });
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));
    await waitFor(() => expect(updateSiteMenu).toHaveBeenCalledWith(
      11, "menu-1", '"menu-1-v3"', { name: "Campus header", location: "header" },
    ));
    expect(JSON.stringify(updateSiteMenu.mock.calls)).not.toContain("22");
  });

  it("treats a missing inheritance field as no delivery policy", async () => {
    loadSiteNavigation.mockResolvedValue({
      ok: true,
      data: { menus: [headerState()] },
    });
    renderPanel(11);
    expect(await screen.findByRole("button", { name: "Edit Header" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Inherited menu policy" })).toBeNull();
  });

  it("ignores malformed inheritance entries without crashing or inventing a policy", async () => {
    loadSiteNavigation.mockResolvedValue({
      ok: true,
      data: {
        menus: [headerState()],
        inheritance: [null, "header", { id: 4 }, { id: "policy-2", location: "footer", inherit_from: 9, include_global: false, local_precedence: "override" }],
      },
    });
    renderPanel(11);
    expect(await screen.findByText(/copies Site 9's own local menu/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit Header" })).toBeTruthy();
    expect(screen.queryByText(/uses only its own menus/)).toBeNull();
  });

  it("switches between menu editing and locations without losing the selected menu", async () => {
    renderPanel(11);
    expect(await screen.findByRole("button", { name: "Edit Header" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Menu locations" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Locations" }));
    expect(await screen.findByRole("heading", { name: "Menu locations" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Header" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit menus" }));
    expect(screen.getByRole("button", { name: "Edit Header" })).toBeTruthy();
  });

  it("states that an empty inheritance list adds no parent menu", async () => {
    loadSiteNavigation.mockResolvedValue({ ok: true, data: navigation({ inheritance: [] }) });
    renderPanel(11);
    expect(await screen.findByRole("button", { name: "Locations" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Inherited menu policy" })).toBeNull();
  });

  it("explains central and inherited ownership and does not edit a central menu", async () => {
    loadSiteNavigation.mockResolvedValue({
      ok: true,
      data: navigation({
        menus: [
          headerState(),
          {
            menu: {
              id: "global-1",
              site: 11,
              location: "header",
              name: "University",
              is_active: true,
              is_global: true,
            },
            etag: '"global-1-v1"',
            items: [
              { id: "g", label: "University", parent: null, sort_order: 0, target: "/about", item_type: "custom", is_active: true },
            ],
          },
        ],
        inheritance: [{
          id: "policy-1",
          site: 11,
          location: "header",
          inherit_from: 4,
          include_global: true,
          local_precedence: "append",
        }],
      }),
    });
    renderPanel(11);
    fireEvent.click(await screen.findByRole("button", { name: /^University / }));
    expect(await screen.findByText(/The platform owns this menu/)).toBeTruthy();
    expect(screen.getByText("Platform")).toBeTruthy();
    expect(screen.getByText(/copies Site 4's own local menu/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit University" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move University down" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unpublish University" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Header / }));
    expect(screen.getByRole("button", { name: "Edit Header" })).toBeTruthy();
  });

  it("shows an empty list and hides writes without menu permission", async () => {
    loadSiteNavigation.mockResolvedValue({ ok: true, data: navigation({ menus: [] }) });
    renderPanel(11, true, ["menu.read"]);
    expect(await screen.findByText("This Site has no menus yet.")).toBeTruthy();
    expect(screen.getByText(/read-only access/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create menu" })).toBeNull();
    expect(createSiteMenu).not.toHaveBeenCalled();
  });

  it("shows the load error and keeps the selected Site on the request", async () => {
    loadSiteNavigation.mockResolvedValue({
      ok: false,
      error: { status: 500, code: "server_error", message: "Menus could not be loaded.", details: null, requestId: null },
    });
    renderPanel(22);
    expect((await screen.findByRole("alert")).textContent).toContain("Menus could not be loaded.");
    expect(loadSiteNavigation).toHaveBeenCalledWith(22, false);
    expect(JSON.stringify(loadSiteNavigation.mock.calls)).not.toContain("[11]");
  });

  it("blocks protected reads and changes when the MENUS module is off", async () => {
    renderPanel(11, false);
    expect(screen.getByText(/public website doesn't show them/)).toBeTruthy();
    expect(loadSiteNavigation).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {name: "Move About down"})).toBeNull();
    expect(reorderSiteMenu).not.toHaveBeenCalled();
  });

});


it("creates another named menu even after header and footer are occupied", async () => {
  const header = headerState();
  const footer = {...header, menu:{...header.menu,id:"footer",code:"footer",name:"Footer",location:"footer"},items:[]};
  loadSiteNavigation.mockResolvedValue({ok:true,data:navigation({menus:[header,footer]})});
  renderPanel();
  fireEvent.click(await screen.findByRole("button", { name: "New menu" }));
  fireEvent.change(await screen.findByRole("textbox",{name:"New menu name"}),{target:{value:"Student services"}});
  fireEvent.click(screen.getByRole("button",{name:"Create menu"}));
  await waitFor(()=>expect(createSiteMenu).toHaveBeenCalledWith(11,"","Student services"));
});

it("selects and searches the directory without showing another Site's menu", async () => {
  const first=headerState();
  const second={...first,menu:{...first.menu,id:"second",code:"research",name:"Research",location:""},items:[]};
  const foreign={...first,menu:{...first.menu,id:"foreign",site:22,name:"Foreign menu"},items:[]};
  loadSiteNavigation.mockResolvedValue({ok:true,data:navigation({menus:[first,second,foreign]})});
  renderPanel();
  fireEvent.click(await screen.findByRole("button",{name:/^Research /}));
  expect(screen.getByRole("button",{name:"Edit Research"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Edit Header"})).toBeNull();
  expect(screen.queryByText(/Foreign menu/)).toBeNull();
  fireEvent.change(screen.getByRole("textbox",{name:"Search menus"}),{target:{value:"missing"}});
  expect(screen.getByText(/No menus match your search/)).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Edit Research"})).toBeNull();
});

it("loads only the selected item tree and ignores a late response for another menu", async () => {
  const first = headerState();
  const second = {...first,menu:{...first.menu,id:"second",name:"Research",location:""},items:[]};
  let resolveFirst!: (value: unknown) => void;
  const delayed = new Promise(resolve => {resolveFirst = resolve;});
  loadSiteNavigation.mockResolvedValue({ok:true,data:navigation({menus:[{...first,items:[],itemsLoaded:false},{...second,itemsLoaded:false}]})});
  loadSiteMenu.mockImplementation((_site: number,id: string) => id === "menu-1" ? delayed : Promise.resolve({ok:true,data:second}));
  renderPanel();
  await waitFor(() => expect(loadSiteMenu).toHaveBeenCalledWith(11,"menu-1"));
  fireEvent.click(screen.getByRole("button",{name:/^Research /}));
  await waitFor(() => expect(screen.getByRole("button",{name:"Edit Research"})).toHaveProperty("disabled",false));
  resolveFirst({ok:true,data:first});
  await waitFor(() => expect(screen.queryByRole("button",{name:"Edit Header"})).toBeNull());
  expect(screen.queryByText("About")).toBeNull();
});

vi.mock("@/data/read-client",async()=>{const menus=await import("@/app/sites/menu-actions");return {loadSiteNavigation:(...args:unknown[])=>(menus.loadSiteNavigation as (...values:unknown[])=>unknown)(...args.slice(0,2))};});
