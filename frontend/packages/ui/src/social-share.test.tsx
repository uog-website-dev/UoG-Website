import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SocialMediaBar, socialTiles } from "./social-share";

afterEach(() => {
  window.localStorage.clear();
});

const LINKS = [
  { platform: "youtube" as const, url: "https://www.youtube.com/@uog" },
  { platform: "facebook" as const, url: "https://www.facebook.com/uog" },
  { platform: "x" as const, url: "https://x.com/uog" },
];

describe("socialTiles", () => {
  it("lists the Site's own profiles in a fixed order, then email", () => {
    const tiles = socialTiles(LINKS, "info@uog.edu.et");
    expect(tiles.map((tile) => tile.key)).toEqual(["facebook", "x", "youtube", "email"]);
    expect(tiles[0]!.href).toBe("https://www.facebook.com/uog");
    expect(tiles.at(-1)!.href).toBe("mailto:info@uog.edu.et");
  });

  it("drops non-web URLs, duplicates and invalid email", () => {
    const tiles = socialTiles(
      [
        { platform: "facebook", url: "javascript:alert(1)" },
        { platform: "x", url: "not a url" },
        { platform: "telegram", url: "https://t.me/uog" },
        { platform: "telegram", url: "https://t.me/other" },
      ],
      "not-an-email",
    );
    expect(tiles.map((tile) => [tile.key, tile.href])).toEqual([["telegram", "https://t.me/uog"]]);
  });
});

describe("SocialMediaBar", () => {
  it("renders nothing when the Site has no social links", () => {
    const { container } = render(<SocialMediaBar links={[]} />);
    expect(container.querySelector("[data-social-bar]")).toBeNull();
  });

  it("links to the Site profiles in a new tab and remembers the collapsed state", () => {
    render(<SocialMediaBar links={LINKS} email="info@uog.edu.et" siteName="University of Gondar" />);
    expect(screen.getByRole("navigation", { name: "University of Gondar on social media" })).toBeTruthy();
    const facebook = screen.getByRole("link", { name: "University of Gondar on Facebook (opens in a new tab)" });
    expect(facebook.getAttribute("href")).toBe("https://www.facebook.com/uog");
    expect(facebook.getAttribute("target")).toBe("_blank");
    expect(facebook.getAttribute("rel")).toBe("noopener noreferrer");
    const email = screen.getByRole("link", { name: "Email us" });
    expect(email.getAttribute("href")).toBe("mailto:info@uog.edu.et");
    expect(email.hasAttribute("target")).toBe(false);

    const toggle = screen.getByRole("button", { name: "Hide social media links" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Show social media links" }).getAttribute("aria-expanded")).toBe("false");
    expect(window.localStorage.getItem("uog.social.collapsed")).toBe("1");
  });

  it("hides the bar when floating social media is disabled", () => {
    const { container } = render(<SocialMediaBar links={LINKS} enabled={false} />);
    expect(container.querySelector("[data-social-bar]")).toBeNull();
  });

  it("places the bar on the configured edge and height", () => {
    const { container } = render(<SocialMediaBar links={LINKS} side="right" align="bottom" />);
    const bar = container.querySelector("[data-social-bar]");
    expect(bar?.getAttribute("data-social-side")).toBe("right");
    expect(bar?.getAttribute("data-social-align")).toBe("bottom");
  });
});
