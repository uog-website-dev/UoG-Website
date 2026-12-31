import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { VisualLayout, WidgetNode } from "@uog/types";
import fixtures from "../../types/src/layout/fixtures.json";
import { VisualLayoutView } from "./visual-layout";
import { AlertWidget } from "./content-widgets";
import { FaqWidget } from "./collapsible-panels";
import { Countdown } from "./utility-widgets";
import { safeWidgetHref } from "./site-navigation";

vi.mock("./approved-animation", () => ({ ApprovedAnimation: () => <div role="img" aria-label="Approved animation" /> }));

/** One catalog fixture per widget type; swap in the props a case needs. */
function layoutWith(type: string, props: Record<string, unknown>, style?: Record<string, unknown>): VisualLayout {
  const fixture = fixtures.find(entry => entry.name === `catalog-${type}`);
  if (!fixture) throw new Error(`No catalog fixture for ${type}`);
  const layout = structuredClone(fixture.layout) as VisualLayout;
  const widget = layout.rows[0]!.columns[0]!.children[0]! as WidgetNode & { props: Record<string, unknown>; style?: Record<string, unknown> };
  widget.props = props;
  if (style) widget.style = style;
  return layout;
}

describe("visual builder widget audit", () => {
  it("labels social links by network, opens external profiles safely and follows widget alignment", () => {
    render(<VisualLayoutView siteId={null} pageTitle="Page" viewportWidth={1200} layout={layoutWith("social_media_buttons", { items: [
      { id: "fb", label: "Facebook", href: "https://www.facebook.com/university" },
      { id: "x", label: "Follow us", href: "https://x.com/university" },
      { id: "mail", label: "Email us", href: "mailto:info@example.test" },
    ] }, { align: "center" })} />);
    const list = screen.getByRole("list", { name: "Social media" });
    expect(getComputedStyle(list).justifyContent).toBe("center");
    const facebook = within(list).getByRole("link", { name: "Facebook (opens in a new tab)" });
    expect(facebook.getAttribute("target")).toBe("_blank");
    expect(facebook.getAttribute("rel")).toBe("noopener noreferrer");
    expect(facebook.querySelector("svg[data-testid='FacebookIcon']")).toBeTruthy();
    // The icon comes from the host, not the label.
    expect(within(list).getByRole("link", { name: "Follow us (opens in a new tab)" }).querySelector("svg[data-testid='XIcon']")).toBeTruthy();
    const email = within(list).getByRole("link", { name: "Email us" });
    expect(email.getAttribute("target")).toBeNull();
  });

  it("offsets menu anchors below the sticky Site header", () => {
    const { container } = render(<VisualLayoutView siteId={null} pageTitle="Page" viewportWidth={1200} layout={layoutWith("menu_anchor", { anchor: "admissions" })} />);
    const anchor = container.querySelector("#admissions") as HTMLElement;
    expect(anchor.hasAttribute("data-menu-anchor")).toBe(true);
    expect(getComputedStyle(anchor).scrollMarginTop).toBe("96px");
  });

  it("shows a builder placeholder for the taxonomy filter when no Site is chosen", () => {
    render(<VisualLayoutView siteId={null} pageTitle="Page" viewportWidth={1200} layout={layoutWith("taxonomy_filter", { taxonomy_code: "categories", limit: 10 })} />);
    expect(screen.getByRole("status").textContent).toMatch(/Filter by category/);
  });

  it("names the alert severity for screen readers and shows its icon", () => {
    const { container } = render(<AlertWidget props={{ text: "Registration closes Friday.", severity: "warning" }} />);
    expect(screen.getByRole("note").textContent).toBe("Warning: Registration closes Friday.");
    expect(container.querySelector("svg[data-testid='WarningAmberRoundedIcon']")).toBeTruthy();
  });

  it("puts each FAQ question in a heading so it can be reached by heading navigation", () => {
    render(<FaqWidget heading="Admissions FAQ" items={[{ id: "a", title: "When do classes start?", text: "September." }, { id: "b", title: "How do I apply?", text: "Online." }]} />);
    const questions = screen.getAllByRole("heading", { level: 3 });
    expect(questions.map(heading => heading.textContent)).toEqual(["When do classes start?", "How do I apply?"]);
    const toggle = within(questions[1]!).getByRole("button");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps countdown tiles in place before the clock starts", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    try {
      render(<Countdown ends_at="2030-01-02T01:02:03Z" label="Open day" />);
      expect(screen.getAllByText(/^\d\d$|^--$/).length).toBe(4);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("Days").previousSibling?.textContent).toBe("01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps mailto buttons clickable while rejecting unsafe or decorated addresses", () => {
    render(<VisualLayoutView siteId={null} pageTitle="Page" viewportWidth={1200} layout={layoutWith("button", { label: "Email admissions", href: "mailto:admissions@example.test", variant: "solid" })} />);
    expect(screen.getByRole("link", { name: "Email admissions" }).getAttribute("href")).toBe("mailto:admissions@example.test");
    expect(safeWidgetHref("mailto:office@uog.edu.et")).toBe("mailto:office@uog.edu.et");
    for (const unsafe of ["mailto:a@b.test?bcc=c@d.test", "mailto:", "mailto:no-domain", "javascript:alert(1)", "mailto:a@b.test\nBcc:x@y.test"]) {
      expect(safeWidgetHref(unsafe)).toBeNull();
    }
    expect(safeWidgetHref("/admissions")).toBe("/admissions");
  });
});

describe("widget property audit", () => {
  it("sends only the filters each loop source accepts", async () => {
    const { WidgetRuntimeProvider, LoopGridWidget } = await import("./widget-runtime");
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => { urls.push(String(input)); return new Response(JSON.stringify({ site: 5, source: "jobs", results: [] }), { status: 200, headers: { "Content-Type": "application/json" } }); });
    vi.stubGlobal("fetch", fetchMock);
    try {
      // Props left over from a Staff/Leadership configuration must not reach the Jobs endpoint.
      render(<WidgetRuntimeProvider siteId={5}><LoopGridWidget source="jobs" limit={3} role="DEAN" organization={4} profile_ids={["a"]} sort="NAME_ASC" status="OPEN" /></WidgetRuntimeProvider>);
      await vi.waitFor(() => expect(urls.length).toBeGreaterThan(0));
      const params = new URL(urls[0]!, "http://site.test").searchParams;
      expect(params.get("source")).toBe("jobs");
      expect(params.get("status")).toBe("OPEN");
      for (const key of ["role", "organization", "profile_ids", "sort"]) expect(params.has(key)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sends each directory only its own sort orders", async () => {
    const { WidgetRuntimeProvider, LoopGridWidget } = await import("./widget-runtime");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => { urls.push(String(input)); return new Response(JSON.stringify({ site: 5, source: "jobs", results: [] }), { status: 200, headers: { "Content-Type": "application/json" } }); }));
    try {
      render(<WidgetRuntimeProvider siteId={5}><LoopGridWidget source="jobs" limit={3} sort="CLOSING_SOONEST" /><LoopGridWidget source="staff" limit={3} sort="CLOSING_SOONEST" /></WidgetRuntimeProvider>);
      await vi.waitFor(() => expect(urls.length).toBe(2));
      const sorts = Object.fromEntries(urls.map(url => { const params = new URL(url, "http://site.test").searchParams; return [params.get("source"), params.get("sort")]; }));
      expect(sorts).toEqual({ jobs: "CLOSING_SOONEST", staff: null });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("names document formats instead of printing raw MIME subtypes", async () => {
    const { fileTypeLabel } = await import("./widget-runtime");
    expect(fileTypeLabel("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("DOCX");
    expect(fileTypeLabel("application/pdf")).toBe("PDF");
    expect(fileTypeLabel("image/png")).toBe("PNG");
    expect(fileTypeLabel("application/x-very-long-unknown-type")).toBe("");
  });

  it("switches a Features widget between carousel and grid designs without a hook-order crash", async () => {
    const { FeaturesShowcase } = await import("./features-showcase");
    const items = [{ id: "a", title: "One", text: "First", enabled: true }, { id: "b", title: "Two", text: "Second", enabled: true }];
    const view = render(<FeaturesShowcase config={{ items, design: "icon" } as never} siteId={null} width={1200} />);
    expect(() => view.rerender(<FeaturesShowcase config={{ items, design: "partners" } as never} siteId={null} width={1200} />)).not.toThrow();
    expect(() => view.rerender(<FeaturesShowcase config={{ items, design: "icon" } as never} siteId={null} width={1200} />)).not.toThrow();
    expect(screen.getByText("One")).toBeTruthy();
  });

  it("applies a changed People initial count and explains an empty search", async () => {
    const { People } = await import("./people");
    const items = ["Abebe", "Bethel", "Chaltu"].map((name, index) => ({ id: String(index), name, enabled: true }));
    const view = render(<People config={{ items, initial_count: 1, search: true } as never} siteId={null} width={1200} />);
    expect(screen.queryByText("Bethel")).toBeNull();
    view.rerender(<People config={{ items, initial_count: 3, search: true } as never} siteId={null} width={1200} />);
    expect(screen.getByText("Chaltu")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: /search profiles/i }), { target: { value: "zzz" } });
    expect(screen.getByRole("status").textContent).toBe("No profiles match your search.");
    view.rerender(<People config={{ items, search: false }} siteId={null} width={1200} />);
    expect(screen.getByText("Bethel")).toBeTruthy();
  });
});

it("drops a stale feature category when the editor disables its filter", async () => {
  const { FeaturesShowcase } = await import("./features-showcase");
  const items = [{ id: "a", title: "Books", category: "Library" }, { id: "b", title: "Courts", category: "Sports" }];
  const view = render(<FeaturesShowcase config={{items, category_filter: true}} siteId={null} width={1000}/>);
  fireEvent.click(screen.getByRole("button", {name: "Library"}));
  expect(screen.queryByText("Courts")).toBeNull();
  view.rerender(<FeaturesShowcase config={{items, category_filter: false}} siteId={null} width={1000}/>);
  expect(screen.getByText("Courts")).toBeTruthy();
});
