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
