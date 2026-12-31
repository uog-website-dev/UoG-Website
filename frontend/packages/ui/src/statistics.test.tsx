import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WidgetPropsMap } from "@uog/types";
import { Statistics } from "./statistics";

const base: WidgetPropsMap["features"] = {
  presentation: "statistics",
  preset: "navy",
  columns: 4,
  tablet_columns: 2,
  mobile_columns: 1,
  alignment: "vertical",
  dividers: true,
  animate: true,
  duration_ms: 200,
  easing: "ease-out",
  items: [
    {
      id: "students",
      title: "Students",
      text: "Across colleges",
      value: "50,000",
      prefix: "+",
      suffix: "",
      icon: "people",
    },
    {
      id: "retention",
      title: "Retention",
      value: "97.50",
      suffix: "%",
    },
  ],
};

describe("Statistics / Numbers widget", () => {
  let observe: ReturnType<typeof vi.fn>;
  let disconnect: ReturnType<typeof vi.fn>;
  let trigger: ((entries: IntersectionObserverEntry[]) => void) | null;

  beforeEach(() => {
    observe = vi.fn();
    disconnect = vi.fn();
    trigger = null;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
          trigger = callback;
        }
        observe = observe;
        disconnect = disconnect;
        unobserve = vi.fn();
        takeRecords = () => [];
        root = null;
        rootMargin = "";
        thresholds = [];
      },
    );
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders titles, descriptions, prefixes and suffixes", () => {
    const { container } = render(<Statistics config={{ ...base, animate: false }} width={1280} />);
    expect(screen.getByText("Students")).toBeTruthy();
    expect(screen.getByText("Across colleges")).toBeTruthy();
    expect(screen.getByText("Retention")).toBeTruthy();
    expect(container.querySelector("[data-count='50,000']")?.parentElement?.textContent).toBe("+50,000");
    expect(container.querySelector("[data-count='97.50']")?.parentElement?.textContent).toBe("97.50%");
  });

  it("uses equal-width columns for desktop, tablet and mobile widths", () => {
    const desktop = render(<Statistics config={{ ...base, animate: false }} width={1400} />);
    expect(desktop.container.querySelector("[data-statistics-columns='4']")).toBeTruthy();
    desktop.unmount();

    const tablet = render(<Statistics config={{ ...base, animate: false }} width={900} />);
    expect(tablet.container.querySelector("[data-statistics-columns='2']")).toBeTruthy();
    tablet.unmount();

    const mobile = render(<Statistics config={{ ...base, animate: false }} width={390} />);
    expect(mobile.container.querySelector("[data-statistics-columns='1']")).toBeTruthy();
  });

  it("keeps legacy title/value items without a metric value", () => {
    const { container } = render(
      <Statistics
        config={{
          ...base,
          animate: false,
          items: [{ id: "legacy", title: "45,000", text: "Students" }],
        }}
        width={1280}
      />,
    );
    expect(screen.getByText("Students")).toBeTruthy();
    expect(container.querySelector("[data-item-id='legacy']")?.textContent).toContain("45,000");
  });

  it("seeds counters at zero then counts up once when the section enters view", () => {
    const { container } = render(<Statistics config={base} width={1280} />);
    const counter = container.querySelector("[data-count='50,000']") as HTMLElement;
    expect(observe).toHaveBeenCalled();
    expect(counter.textContent).toBe("0");

    act(() => {
      trigger?.([{ isIntersecting: true } as IntersectionObserverEntry]);
    });
    expect(disconnect).toHaveBeenCalled();
  });

  it("skips animation when the reader prefers reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    const { container } = render(<Statistics config={base} width={1280} />);
    expect(observe).not.toHaveBeenCalled();
    expect(container.querySelector("[data-count='50,000']")?.textContent).toBe("50,000");
  });

  it("resets to zero on leave when replay is enabled", () => {
    const { container } = render(
      <Statistics config={{ ...base, replay: true, duration_ms: 5000 }} width={1280} />,
    );
    const counter = container.querySelector("[data-count='50,000']") as HTMLElement;
    expect(counter.textContent).toBe("0");

    act(() => {
      trigger?.([{ isIntersecting: true } as IntersectionObserverEntry]);
    });
    act(() => {
      trigger?.([{ isIntersecting: false } as IntersectionObserverEntry]);
    });
    expect(counter.textContent).toBe("0");
    expect(disconnect).not.toHaveBeenCalled();
  });
});

it("omits disabled statistics and honours the link target on enabled metrics", () => {
  render(<Statistics width={960} config={{ ...base, animate: false, items: [
    { id: "hidden", title: "Disabled total", value: "10", enabled: false },
    { id: "visible", title: "Public total", value: "20", href: "/details", new_tab: true },
  ] }}/>);
  expect(screen.queryByText("Disabled total")).toBeNull();
  const link = screen.getByRole("link", { name: /Public total/ });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});
