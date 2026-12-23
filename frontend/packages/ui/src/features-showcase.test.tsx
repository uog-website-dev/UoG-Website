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

it("renders the campuses coverflow with active caption and portrait cards", () => {
  const campuses: WidgetPropsMap["features"] = {
    presentation: "showcase",
    design: "campuses",
    heading: "Explore our Campuses",
    preset: "navy",
    background_color: "#00325A",
    label_color: "#FFFFFF",
    show_arrows: true,
    loop: true,
    items: [
      { id: "c1", title: "Sidist Kilo Campus", text: "Main campus overview.", asset_id: "11111111-1111-1111-1111-111111111111", alt: "Sidist", enabled: true, label: "Explore this campus", href: "https://aau.edu.et/campuses" },
      { id: "c2", title: "FBE Campus", text: "Business and economics.", asset_id: "22222222-2222-2222-2222-222222222222", alt: "FBE", enabled: true },
      { id: "c3", title: "Science Campus", text: "Science faculties.", asset_id: "33333333-3333-3333-3333-333333333333", alt: "Science", enabled: true },
    ],
  };
  const { container, getByRole, getByText } = render(
    <FeaturesShowcase config={campuses} siteId={1} width={1200} />,
  );
  expect(container.querySelector('[data-features-design="campuses"]')).toBeTruthy();
  expect(getByRole("button", { name: "Previous campus" })).toBeTruthy();
  expect(getByRole("button", { name: "Next campus" })).toBeTruthy();
  expect(getByRole("heading", { level: 3, name: "Sidist Kilo Campus" })).toBeTruthy();
  expect(getByText("Main campus overview.")).toBeTruthy();
});

it("renders the partners focus carousel with centre caption and view-all", () => {
  const partners: WidgetPropsMap["features"] = {
    presentation: "showcase",
    design: "partners",
    heading: "FEATURED PARTNERS",
    subtitle: "If you are interested in becoming a partner, please feel free to contact us.",
    section_label: "View all",
    section_href: "https://aau.edu.et/partners",
    preset: "mist",
    background_color: "#E9EDF2",
    show_arrows: true,
    loop: true,
    items: [
      { id: "p1", title: "Partner One", text: "First partner description.", asset_id: "11111111-1111-1111-1111-111111111111", alt: "One", enabled: true },
      { id: "p2", title: "Ethio-Telecom", text: "TeleBirr partnership description.", asset_id: "22222222-2222-2222-2222-222222222222", alt: "Ethio", enabled: true },
      { id: "p3", title: "Partner Three", text: "Third partner description.", asset_id: "33333333-3333-3333-3333-333333333333", alt: "Three", enabled: true },
    ],
  };
  const { container, getByRole, getByText } = render(
    <FeaturesShowcase config={partners} siteId={1} width={1200} />,
  );
  expect(container.querySelector('[data-features-design="partners"]')).toBeTruthy();
  expect(getByRole("button", { name: "Previous partner" })).toBeTruthy();
  expect(getByRole("button", { name: "Next partner" })).toBeTruthy();
  expect(getByRole("heading", { level: 3, name: "Ethio-Telecom" })).toBeTruthy();
  expect(getByText("TeleBirr partnership description.")).toBeTruthy();
  expect(getByRole("link", { name: "View all" }).getAttribute("href")).toBe("https://aau.edu.et/partners");
});

it("mixes icon, image and combined media without dropping sibling icons", () => {
  for (const design of ["image", "icon", "strip"] as const) {
    const view = render(
      <FeaturesShowcase
        siteId={11}
        width={1440}
        config={{
          ...iconShowcase,
          design,
          items: [
            { id: "photo", title: "Library", asset_id: image, alt: "Books" },
            { id: "icon", title: "Students", icon: "people" },
            { id: "both", title: "Research", icon: "research", asset_id: image, alt: "Lab", media_mode: "both" },
          ],
        }}
      />,
    );
    expect(view.container.querySelectorAll("[data-features-image]")).toHaveLength(2);
    expect(view.container.querySelectorAll("[data-features-icon]")).toHaveLength(2);
    view.unmount();
  }
});
