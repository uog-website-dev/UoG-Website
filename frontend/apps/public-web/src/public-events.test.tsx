import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { replace, site } = vi.hoisted(() => ({
  replace: vi.fn(),
  site: { footer:{email:"events@example.org",phone:"+251 123 456"}, id: 11, displayName: "Main", modules: { events: true } },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: replace }),
  useSearchParams: () => new URLSearchParams("year=2026&month=12&on_date=2026-12-17"),
}));
vi.mock("@uog/ui", async () => ({
  ...await vi.importActual<typeof import("@uog/ui")>("@uog/ui"),
  usePublicSiteBranding: () => site,
}));

import { PublicEventsPage } from "./public-events";

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("exposes native keyboard date buttons with selected state and no incomplete grid roles", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes("/calendar/") ? { days: [] } : { count: 0, results: [], next: null, previous: null },
  })));
  render(<PublicEventsPage />);
  const calendar = await screen.findByRole("group", { name: "December 2026 event calendar" });
  const day = within(calendar).getByRole("button", { name: "17 December 2026, no events" });
  expect(day.getAttribute("aria-pressed")).toBe("true");
  expect(within(calendar).queryByRole("gridcell")).toBeNull();
  expect(within(calendar).getAllByRole("button")).toHaveLength(31);
  window.history.replaceState(null,"","/events?on_date=2026-12-17");
  day.focus();
  expect(document.activeElement).toBe(day);
  fireEvent.keyDown(day, { key: "Home" });
  expect(document.activeElement).toBe(within(calendar).getAllByRole("button")[0]);
  fireEvent.keyDown(document.activeElement!, { key: "End" });
  expect(document.activeElement).toBe(within(calendar).getAllByRole("button")[30]);
  day.focus();
  fireEvent.click(day);
  expect(window.location.search).toContain("on_date=2026-12-17");
});

it("switches the registration and badge context without retaining participant data",async()=>{

  const events=["Summit","Forum"].map(title=>({title,id:title,slug:title.toLowerCase(),registration_required:true,accepts_registration:true,registration_state:"OPEN",sections:{gallery:true}}));
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>({ok:true,json:async()=>url.includes("/gallery/")?
    [{id:"photo",caption:"Opening ceremony",thumbnail_url:"/photo.jpg",display_url:"/full.jpg"},{id:"two",caption:"Closing",thumbnail_url:"/two.jpg",display_url:"/second.jpg"}]:
    url.includes("/calendar/")?{days:[]}:url.includes("/categories/")?{results:[]}:{results:events,count:2}})));
  render(<PublicEventsPage/>);
  expect(await screen.findByText("Opening ceremony",{}, {timeout:8000})).toBeTruthy();
  expect(document.querySelectorAll("li .MuiChip-root").length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByLabelText("Events pagination")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Open photo 1 of 2/}));
  const viewer=await screen.findByRole("dialog");
  expect(viewer.querySelector("img")?.getAttribute("src")).toBe("/full.jpg");
  fireEvent.keyDown(viewer,{key:"ArrowRight"});
  expect(viewer.querySelector("img")?.getAttribute("src")).toBe("/second.jpg");
  fireEvent.keyDown(viewer,{key:"Escape"});
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByLabelText("Website").tabIndex).toBe(-1);
  fireEvent.change(screen.getByLabelText(/Full name/),{target:{value:"Sample visitor"}});
  fireEvent.mouseDown(screen.getByRole("combobox",{name:"Registration event"}));
  fireEvent.click(await screen.findByRole("option",{name:"Forum"}));
  expect(screen.queryByDisplayValue("Sample visitor")).toBeNull();
  expect(screen.getByRole("combobox",{name:"Badge event"}).textContent).toContain("Forum");
},15000);

it("previews marked dates independently of the programme tab", async()=>{
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>({ok:true,json:async()=>
    url.includes("/calendar/") ? {days:[{date:"2026-12-18",count:1}]} :
    url.includes("on_date=2026-12-18") && !url.includes("lifecycle") ?
      {count:1,results:[{id:"1",title:"Past lecture",slug:"lecture",venue:"Main Hall",contact_name:"Events Office",banner_url:"/lecture.jpg"}]} : {count:0,results:[]}
  })));
  render(<PublicEventsPage/>);
  const day=await screen.findByRole("button",{name:"18 December 2026, 1 event"});
  fireEvent.mouseEnter(day);
  expect((await screen.findByRole("link",{name:"Past lecture"})).getAttribute("href")).toBe("/events/lecture");
  const agenda = within(document.getElementById("calendar")!);
  expect(agenda.getByText("Main Hall")).toBeTruthy();
  expect(agenda.getByText("Events Office")).toBeTruthy();
  expect(agenda.getByRole("link",{name:"events@example.org"}).getAttribute("href")).toBe("mailto:events%40example.org");
  expect(agenda.getByRole("link",{name:"+251 123 456"}).getAttribute("href")).toBe("tel:+251123456");
  expect(document.querySelector("#calendar img")?.getAttribute("src")).toBe("/lecture.jpg");
  fireEvent.click(day);
  expect(window.location.search).toContain("on_date=2026-12-18");
});
