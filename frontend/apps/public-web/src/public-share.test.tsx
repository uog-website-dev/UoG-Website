import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/posts/campus-news",
}));

import { PublicShareBar, PublicShareButton, absoluteShareUrl, currentShareUrl, shareAllowed, shareTargets } from "./public-share";

describe("public share", () => {
  it("builds encoded Facebook and LinkedIn links and keeps badge pages private", () => {
    const targets = shareTargets("https://www.uog.edu.et/posts/campus-news", "Campus news");
    expect(targets.facebook).toBe("https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fwww.uog.edu.et%2Fposts%2Fcampus-news");
    expect(targets.linkedin).toBe("https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fwww.uog.edu.et%2Fposts%2Fcampus-news");
    expect(shareAllowed("/events/open-day/badge")).toBe(false);
    expect(shareAllowed("/staff/ada-lovelace")).toBe(true);
    expect(absoluteShareUrl("/api/documents/policy/file/", "https://www.uog.edu.et")).toBe("https://www.uog.edu.et/api/documents/policy/file/");
  });

  it("shares the canonical page unless the visitor filtered the listing", () => {
    const location = {
      href: "https://www.uog.edu.et/posts/campus-news#comments",
      origin: "https://www.uog.edu.et",
      pathname: "/posts/campus-news",
      search: "",
      hash: "#comments",
    };
    expect(currentShareUrl(location, "https://www.uog.edu.et/posts/campus-news")).toBe("https://www.uog.edu.et/posts/campus-news#comments");
    expect(currentShareUrl({ ...location, href: "https://www.uog.edu.et/documents?search=policy", pathname: "/documents", search: "?search=policy", hash: "" }, "https://www.uog.edu.et/documents")).toBe("https://www.uog.edu.et/documents?search=policy");
  });

  it("opens share destinations and copies the current link", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    document.title = "Campus news";
    window.history.replaceState({}, "", "/posts/campus-news");

    render(<PublicShareButton />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));

    const facebook = await screen.findByRole("menuitem", { name: "Facebook" });
    expect(facebook.getAttribute("href")).toContain("facebook.com/sharer/sharer.php?u=");
    expect(facebook.getAttribute("href")).toContain(encodeURIComponent(window.location.href));
    expect(screen.getByRole("menuitem", { name: "LinkedIn" }).getAttribute("href")).toContain("linkedin.com/sharing/share-offsite/");

    fireEvent.click(screen.getByRole("menuitem", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.href));
    expect(screen.getByRole("status").textContent).toBe("Link copied.");
  });

  it("shows the page share control", () => {
    render(<PublicShareBar />);
    expect(screen.getByRole("button", { name: "Share this page" })).toBeTruthy();
  });
});
