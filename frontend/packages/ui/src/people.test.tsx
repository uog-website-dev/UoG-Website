import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { WidgetPropsMap } from "@uog/types";
import { validateVisualLayout } from "@uog/types";
import { People } from "./people";

const config: WidgetPropsMap["people"] = {
  heading: "Leadership",
  layout: "vertical",
  display: "grid",
  columns: 3,
  show_images: true,
  show_bio: true,
  show_contact: true,
  show_social: true,
  show_actions: true,
  items: [
    {
      id: "p1",
      enabled: true,
      name: "Dr. Ada Lovelace",
      title: "Dean",
      department: "College of Informatics",
      bio: "Computing pioneer.",
      email: "mailto:ada@example.edu",
      links: [{ id: "l1", platform: "linkedin", url: "https://www.linkedin.com/in/example" }],
      actions: [{ id: "a1", label: "Contact", href: "mailto:ada@example.edu", style: "primary", visible: true }],
    },
    {
      id: "p2",
      enabled: false,
      name: "Hidden Person",
      title: "Staff",
    },
  ],
};

describe("Profile / People widget", () => {
  it("validates a people layout document", () => {
    const layout = {
      schema_version: 1 as const,
      rows: [{
        id: "row-1",
        type: "section" as const,
        ratios: [100] as [100],
        columns: [{
          id: "col-1",
          type: "column" as const,
          children: [{ id: "people-1", type: "people" as const, props: config }],
        }],
      }],
    };
    expect(validateVisualLayout(layout).ok).toBe(true);
  });

  it("renders enabled profiles and hides disabled ones", () => {
    render(<People config={config} siteId={11} width={1280} />);
    expect(screen.getByRole("heading", { level: 2, name: "Leadership" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Dr. Ada Lovelace" })).toBeTruthy();
    expect(screen.queryByText("Hidden Person")).toBeNull();
    expect(screen.getByText("Computing pioneer.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "LinkedIn" })).toHaveProperty("target", "_blank");
    expect(screen.getByRole("link", { name: "ada@example.edu" }).getAttribute("href")).toBe("mailto:ada@example.edu");
    expect(screen.getByRole("link", { name: "Contact" }).getAttribute("href")).toBe("mailto:ada@example.edu");
  });

  it("accepts a typed email and a WhatsApp phone number", () => {
    const typed = {
      ...config,
      preset: "none" as const,
      align: "center" as const,
      width: "content" as const,
      items: [{
        id: "p1",
        enabled: true,
        name: "Yechale Admasu",
        email: "yechale.admasu@uog.edu.et",
        links: [{ id: "w1", platform: "whatsapp" as const, url: "+251911234567" }],
      }],
    };
    const layout = {
      schema_version: 1 as const,
      rows: [{
        id: "row-1",
        type: "section" as const,
        ratios: [100] as [100],
        columns: [{
          id: "col-1",
          type: "column" as const,
          children: [{ id: "people-1", type: "people" as const, props: typed }],
        }],
      }],
    };
    expect(validateVisualLayout(layout).ok).toBe(true);
    const { container } = render(<People config={typed} siteId={11} width={1280} />);
    expect(screen.getByRole("link", { name: "yechale.admasu@uog.edu.et" }).getAttribute("href")).toBe("mailto:yechale.admasu@uog.edu.et");
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe("https://wa.me/251911234567");
    const root = container.querySelector("[data-people]");
    expect(root).toBeTruthy();
    expect(getComputedStyle(root!).backgroundColor).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(getComputedStyle(root!).getPropertyValue("--people-card").trim()).toBe("transparent");
  });

  it("keeps a coloured preset transparent when Background is Transparent", () => {
    const clear = { ...config, preset: "navy" as const, background_color: "transparent" };
    const layout = {
      schema_version: 1 as const,
      rows: [{
        id: "row-1",
        type: "section" as const,
        ratios: [100] as [100],
        columns: [{
          id: "col-1",
          type: "column" as const,
          children: [{ id: "people-1", type: "people" as const, props: clear }],
        }],
      }],
    };
    expect(validateVisualLayout(layout).ok).toBe(true);
    const { container } = render(<People config={clear} siteId={11} width={1280} />);
    expect(getComputedStyle(container.querySelector("[data-people]")!).backgroundColor).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  });

  it("shows an uploaded profile photo and accepts a photo frame", () => {
    const framed = {
      ...config,
      layout: "featured" as const,
      image_frame: "gold" as const,
      items: [{
        id: "p1",
        enabled: true,
        name: "Yechale Kebede, PhD",
        alt: "Portrait of the president",
        asset_id: "626d0c60-977d-4090-a08e-c3c127969e7e",
        links: [{ id: "w1", platform: "whatsapp" as const, url: "/+251911390405" }],
      }],
    };
    const layout = {
      schema_version: 1 as const,
      rows: [{
        id: "row-1",
        type: "section" as const,
        ratios: [100] as [100],
        columns: [{
          id: "col-1",
          type: "column" as const,
          children: [{ id: "people-1", type: "people" as const, props: framed }],
        }],
      }],
    };
    expect(validateVisualLayout(layout).ok).toBe(true);
    const { container } = render(<People config={framed} siteId={1} width={390} />);
    const photo = screen.getByRole("img", { name: "Portrait of the president" });
    expect(photo.getAttribute("src")).toBe("/api/v1/site-context/media/626d0c60-977d-4090-a08e-c3c127969e7e/?variant=display");
    expect(container.querySelector("[data-people-frame='gold']")).toBeTruthy();
    expect(container.querySelector("[data-people-stacked='true']")).toBeTruthy();
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe("https://wa.me/251911390405");
    fireEvent.error(photo);
    expect(screen.getByRole("img", { name: "Portrait of the president" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Portrait of the president" })?.tagName).not.toBe("IMG");
    expect(screen.queryByText("Portrait of the president")).toBeNull();
  });

  it("aligns the profile photo with the details and applies photo spacing", () => {
    const aligned = {
      ...config,
      layout: "featured" as const,
      align: "center" as const,
      photo_gap: 48 as const,
      items: [{ id: "p1", enabled: true, name: "Yechale Kebede, PhD", title: "President" }],
    };
    const layout = {
      schema_version: 1 as const,
      rows: [{
        id: "row-1",
        type: "section" as const,
        ratios: [100] as [100],
        columns: [{
          id: "col-1",
          type: "column" as const,
          children: [{ id: "people-1", type: "people" as const, props: aligned }],
        }],
      }],
    };
    expect(validateVisualLayout(layout).ok).toBe(true);
    const { container } = render(<People config={aligned} siteId={1} width={1280} />);
    const card = container.querySelector("article[data-people-layout='featured']");
    expect(card).toBeTruthy();
    expect(getComputedStyle(card!).justifyContent).toBe("center");
    expect(getComputedStyle(card!).gap).toBe("48px");
    expect(getComputedStyle(card!).alignItems).toBe("center");
    expect(getComputedStyle(container.querySelector("[data-people-frame]")!).alignSelf).not.toBe("flex-start");

    const stacked = render(<People config={{ ...aligned, layout: "vertical" }} siteId={1} width={1280} />);
    const vertical = stacked.container.querySelector("article[data-people-layout='vertical']");
    expect(getComputedStyle(vertical!).justifyItems).toBe("center");
    expect(getComputedStyle(vertical!).gap).toBe("48px");
    expect(getComputedStyle(stacked.container.querySelector("[data-people-frame]")!).alignSelf).toBe("center");
  });

  it("honours carousel arrow and dot authoring flags", () => {
    const carouselItems = [
      config.items[0]!,
      { id: "p3", enabled: true, name: "Second", title: "Staff" },
      { id: "p4", enabled: true, name: "Third", title: "Staff" },
    ];
    const { rerender } = render(
      <People
        config={{
          ...config,
          display: "carousel",
          carousel_desktop: 2,
          show_arrows: false,
          show_dots: true,
          items: carouselItems,
        }}
        siteId={11}
        width={1280}
      />,
    );
    expect(screen.queryByRole("button", { name: "Previous items" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next items" })).toBeNull();
    expect(screen.getByRole("group", { name: "Leadership pages" })).toBeTruthy();
    rerender(
      <People
        config={{
          ...config,
          display: "carousel",
          carousel_desktop: 2,
          show_arrows: true,
          show_dots: false,
          items: carouselItems,
        }}
        siteId={11}
        width={1280}
      />,
    );
    expect(screen.getByRole("button", { name: "Previous items" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next items" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Leadership pages" })).toBeNull();
  });

  it("filters profiles when search is enabled", () => {
    render(<People config={{ ...config, search: true }} siteId={11} width={900} />);
    fireEvent.change(screen.getByLabelText(/Search profiles/i), { target: { value: "nobody" } });
    expect(screen.getByRole("status").textContent).toMatch(/No profiles/i);
  });

  it("stacks as a list display mode", () => {
    const { container } = render(
      <People config={{ ...config, display: "list", layout: "compact" }} siteId={null} width={390} />,
    );
    expect(container.querySelector('[data-people-display="list"]')).toBeTruthy();
    expect(container.querySelector('[data-people-layout="compact"]')).toBeTruthy();
  });
});
