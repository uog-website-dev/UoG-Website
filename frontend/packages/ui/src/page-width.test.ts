import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_WIDTH,
  PAGE_CONTENT_WIDTHS,
  PAGE_SAFE_GUTTER_PX,
  contentWidthStyle,
  normalizePageWidthToken,
  resolvePageWidth,
} from "./page-width";

describe("resolvePageWidth", () => {
  it("defaults to Standard with the safe gutter", () => {
    for (const settings of [undefined, null, {}]) {
      const resolved = resolvePageWidth(settings);
      expect(resolved.width).toBe(DEFAULT_PAGE_WIDTH);
      expect(resolved.width).toBe("standard");
      expect(resolved.maxWidth).toBe(1120);
      expect(resolved.gutter).toBe(PAGE_SAFE_GUTTER_PX);
      expect(resolved.gutter).toBe(24);
      expect(resolved.bleed).toBe(false);
      expect(resolved.label).toBe("Standard · 1120px");
    }
  });

  it("keeps the approved content width caps", () => {
    expect(resolvePageWidth({ content_width: "compact" })).toMatchObject({
      width: "compact", maxWidth: 960, gutter: 24, bleed: false,
    });
    expect(resolvePageWidth({ content_width: "standard" })).toMatchObject({
      width: "standard", maxWidth: 1120, gutter: 24, bleed: false,
    });
    expect(resolvePageWidth({ content_width: "wide" })).toMatchObject({
      width: "wide", maxWidth: 1280, gutter: 24, bleed: false,
    });
    expect(resolvePageWidth({ content_width: "extra_wide" })).toMatchObject({
      width: "extra_wide", maxWidth: 1440, gutter: 24, bleed: false,
    });
    expect(PAGE_CONTENT_WIDTHS).toEqual({
      compact: 960, standard: 1120, wide: 1280, extra_wide: 1440, full: "100%",
    });
  });

  it("maps the retired Reading token to Compact", () => {
    expect(normalizePageWidthToken("reading")).toBe("compact");
    expect(resolvePageWidth({ content_width: "reading" })).toMatchObject({
      width: "compact", maxWidth: 960, gutter: 24,
    });
  });

  it("uses the available width while preserving the safe gutter for Full Width", () => {
    const resolved = resolvePageWidth({ content_width: "full" });
    expect(resolved).toMatchObject({
      width: "full", maxWidth: "100%", bleed: false, gutter: PAGE_SAFE_GUTTER_PX,
      label: "Full Width · 100%",
    });
  });

  it("only bleeds when the explicit setting is literally true", () => {
    const bleeding = resolvePageWidth({ content_width: "standard", bleed: true });
    expect(bleeding.bleed).toBe(true);
    expect(bleeding.gutter).toBe(0);
    expect(bleeding.warning).toContain("24 px safe gutter");

    for (const value of ["true", 1, {}, "false", false, undefined, null]) {
      const resolved = resolvePageWidth({ content_width: "standard", bleed: value });
      expect(resolved.bleed).toBe(false);
      expect(resolved.gutter).toBe(PAGE_SAFE_GUTTER_PX);
      expect(resolved.warning).toBe("");
    }
  });

  it("falls back to the safe default for unknown or invalid widths", () => {
    for (const value of ["huge", "", "Wide", 1280, true, {}, [], null]) {
      const resolved = resolvePageWidth({ content_width: value });
      expect(resolved.width).toBe("standard");
      expect(resolved.maxWidth).toBe(1120);
      expect(resolved.gutter).toBe(PAGE_SAFE_GUTTER_PX);
    }
  });

  it("keeps the gutter independent of the content width", () => {
    for (const width of ["compact", "standard", "wide", "extra_wide", "full"] as const) {
      expect(resolvePageWidth({ content_width: width }).gutter).toBe(24);
    }
  });
});

describe("contentWidthStyle", () => {
  it("maps every approved Presentation width token to a centered max-width", () => {
    expect(contentWidthStyle("compact")).toMatchObject({ width: "100%", maxWidth: 960 });
    expect(contentWidthStyle("standard")).toMatchObject({ width: "100%", maxWidth: 1120 });
    expect(contentWidthStyle("wide")).toMatchObject({ width: "100%", maxWidth: 1280 });
    expect(contentWidthStyle("extra_wide")).toMatchObject({ width: "100%", maxWidth: 1440 });
    expect(contentWidthStyle("full")).toMatchObject({ width: "100%", maxWidth: "100%" });
    expect(contentWidthStyle("reading")).toMatchObject({ width: "100%", maxWidth: 960 });
  });
});
