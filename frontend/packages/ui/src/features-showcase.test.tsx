import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { WidgetPropsMap } from "@uog/types";
import { FeaturesShowcase } from "./features-showcase";

const image = "00000000-0000-4000-8000-000000000001";

const iconShowcase: WidgetPropsMap["features"] = {
  presentation: "showcase",
  design: "icon",
  display: "grid",
  heading: "What we offer",
  subtitle: "Explore student life, academic facilities and opportunities to connect.",
  heading_align: "center",
  underline: true,
  underline_color: "gold",
  preset: "mist",
  columns: 4,
  show_cta: true,
  cta_style: "outline",
  icon_shape: "circle",
  items: [
    { id: "a", title: "Learning support", text: "Guidance for every stage.", icon: "school", label: "Read More", href: "/learning", enabled: true },
    { id: "b", title: "Campus life", text: "Clubs and events.", icon: "people", label: "Read More", href: "/campus", enabled: true },
    { id: "c", title: "Research", text: "Discover and contribute.", icon: "research", label: "Read More", href: "/research", enabled: true },
    { id: "d", title: "Global outlook", text: "Partnerships beyond campus.", icon: "globe", label: "Read More", href: "/global", enabled: true },
  ],
};

const imageShowcase: WidgetPropsMap["features"] = {
  presentation: "showcase",
  design: "image",
  display: "grid",
  heading: "Colleges and schools",
  subtitle: "Discover academic homes across the university.",
  heading_align: "center",
  underline: true,
  underline_color: "gold",
  preset: "light",
  columns: 3,
  image_ratio: "4:3",
  image_shape: "rounded",
  image_hover: "zoom",
  show_cta: true,
  items: [
    { id: "c1", title: "College of Medicine", text: "Health sciences programmes.", asset_id: image, alt: "Medicine", label: "Explore", href: "/medicine", enabled: true },
    { id: "c2", title: "College of Business", text: "Enterprise and leadership.", asset_id: image, alt: "Business", label: "Explore", href: "/business", enabled: true },
    { id: "c3", title: "College of Science", text: "Discovery and innovation.", asset_id: image, alt: "Science", label: "Explore", href: "/science", enabled: false },
  ],
};

describe("Feature / Content Showcase", () => {
  it("renders the icon design with centered header, underline and circular icons", () => {
    const { container, getByRole, getAllByRole } = render(
      <FeaturesShowcase config={iconShowcase} siteId={null} width={1280} />,
    );
    expect(container.querySelector('[data-features-showcase][data-features-design="icon"]')).toBeTruthy();
    expect(container.querySelector("[data-features-header]")).toBeTruthy();
    expect(container.querySelector("[data-features-underline]")).toBeTruthy();
    expect(getByRole("heading", { level: 2, name: "What we offer" })).toBeTruthy();
    expect(container.querySelectorAll("[data-features-icon]")).toHaveLength(4);
    expect(getAllByRole("link", { name: /Read More/i })).toHaveLength(4);
    expect(container.querySelector("[data-features-columns]")?.getAttribute("data-features-columns")).toBe("4");
  });

  it("keeps the underline off unless explicitly enabled", () => {
    const { container } = render(
      <FeaturesShowcase
        config={{ ...iconShowcase, underline: undefined }}
        siteId={null}
        width={1280}
      />,
    );
    expect(container.querySelector("[data-features-underline]")).toBeNull();
  });

  it("supports category filter chips and load more", () => {
    const { getByRole, queryByText } = render(
      <FeaturesShowcase
        config={{
          ...iconShowcase,
          category_filter: true,
          initial_count: 1,
          items: [
            { id: "a", title: "Learning support", text: "A", icon: "school", category: "Study", enabled: true },
            { id: "b", title: "Campus life", text: "B", icon: "people", category: "Life", enabled: true },
            { id: "c", title: "Research", text: "C", icon: "research", category: "Study", enabled: true },
          ],
        }}
        siteId={null}
        width={1280}
      />,
    );
    expect(queryByText("Campus life")).toBeNull();
    expect(getByRole("heading", { level: 3, name: "Learning support" })).toBeTruthy();
    expect(getByRole("button", { name: "Load more" })).toBeTruthy();
    expect(getByRole("button", { name: "Study" })).toBeTruthy();
    expect(getByRole("button", { name: "Life" })).toBeTruthy();
  });

  it("renders image cards and skips disabled items", () => {
    const { container, queryByText, getByRole } = render(
      <FeaturesShowcase config={imageShowcase} siteId={null} width={1280} />,
    );
    expect(container.querySelector('[data-features-design="image"]')).toBeTruthy();
    expect(container.querySelectorAll("[data-features-image]")).toHaveLength(2);
    expect(getByRole("heading", { level: 3, name: "College of Medicine" })).toBeTruthy();
    expect(queryByText("College of Science")).toBeNull();
  });

  it("supports carousel display with responsive visible counts", () => {
    const { container, rerender } = render(
      <FeaturesShowcase
        config={{ ...iconShowcase, display: "carousel", carousel_desktop: 3, carousel_tablet: 2, carousel_mobile: 1 }}
        siteId={null}
        width={1400}
      />,
    );
    expect(container.querySelector('[data-features-display="carousel"]')).toBeTruthy();
    expect(container.querySelector('[data-features-columns="3"]')).toBeTruthy();
    rerender(
      <FeaturesShowcase
        config={{ ...iconShowcase, display: "carousel", carousel_desktop: 3, carousel_tablet: 2, carousel_mobile: 1 }}
        siteId={null}
        width={390}
      />,
    );
    expect(container.querySelector('[data-features-columns="1"]')).toBeTruthy();
  });

  it("keeps legacy plain presentation usable as a minimal list", () => {
    const { getByRole } = render(
      <FeaturesShowcase
        config={{
          presentation: "plain",
          items: [{ id: "p1", title: "Library", text: "Open daily." }],
          columns: 2,
        }}
        siteId={null}
        width={900}
      />,
    );
    expect(getByRole("heading", { level: 3, name: "Library" })).toBeTruthy();
  });
});
