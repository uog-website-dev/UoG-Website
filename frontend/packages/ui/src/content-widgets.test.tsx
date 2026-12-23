import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AlertWidget,
  AuthorBoxWidget,
  CallToActionWidget,
  ImageWidget,
  PriceTableWidget,
  TestimonialWidget,
} from "./content-widgets";

describe("content widgets", () => {
  it("shows an image caption when one is set", () => {
    render(
      <ImageWidget
        props={{ asset_id: "00000000-0000-4000-8000-000000000001", alt: "Campus", caption: "Main campus" }}
        siteId={11}
      />,
    );
    expect(screen.getByText("Main campus").tagName).toBe("FIGCAPTION");
  });

  it("styles alerts by severity and skips empty text", () => {
    const { container, rerender } = render(<AlertWidget props={{ text: "Registration closes Friday.", severity: "warning" }} />);
    expect(screen.getByRole("note").getAttribute("data-severity")).toBe("warning");
    rerender(<AlertWidget props={{ text: "  ", severity: "info" }} />);
    expect(container.querySelector("[role=note]")).toBeNull();
  });

  it("omits the call to action button until both label and link are set", () => {
    const { rerender } = render(<CallToActionWidget props={{ title: "Apply now", text: "Admissions are open.", label: "Apply" }} />);
    expect(screen.getByRole("heading", { name: "Apply now" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<CallToActionWidget props={{ title: "", text: "Admissions are open.", label: "Apply", href: "/admissions" }} />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("link", { name: "Apply" }).getAttribute("href")).toBe("/admissions");
  });

  it("renders an author box with initials", () => {
    render(<AuthorBoxWidget props={{ title: "Ada Lovelace", text: "Mathematician" }} />);
    expect(screen.getByText("AL")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ada Lovelace" })).toBeTruthy();
  });

  it("renders a testimonial as a quote with attribution", () => {
    const { container } = render(<TestimonialWidget props={{ text: "A great place to learn.", attribution: "Graduate, 2025" }} />);
    expect(container.querySelector("blockquote")?.textContent).toContain("A great place to learn.");
    expect(container.querySelector("cite")?.textContent).toBe("Graduate, 2025");
  });

  it("drops empty price table rows and the button without a link", () => {
    render(
      <PriceTableWidget
        props={{
          title: "Short course",
          price: "ETB 1,500",
          items: [
            { id: "a", text: "Certificate" },
            { id: "b", text: " " },
          ],
          label: "Enrol",
          href: "",
        }}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
