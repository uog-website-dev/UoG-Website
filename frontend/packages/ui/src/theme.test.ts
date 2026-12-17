import { describe, expect, it } from "vitest";

import { adminTheme, highContrastTheme, uogColors, uogTheme, publicThemeFor } from "./theme";

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color.match(/[a-f\d]{2}/gi)!.slice(0, 3).map((part) => {
      const value = parseInt(part, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

describe("uogTheme", () => {
  it("uses coherent forest and white primary actions with gold accents", () => {
    expect(uogTheme.palette.primary.main).toBe("#164B35");
    expect(uogTheme.palette.primary.contrastText).toBe("#ffffff");
  });

  it("uses the UoG gold as the secondary accent", () => {
    expect(uogTheme.palette.secondary.main).toBe("#D4A843");
  });

  it("matches the five digital colours and typeface specified in the brand PDF",()=>{
    expect([uogColors.blue,uogColors.sky,uogColors.gold,uogColors.saffron,uogColors.forest]).toEqual(["#0A74FB","#3A96EA","#FBD632","#FAC632","#173B1B"]);
    expect(uogTheme.typography.fontFamily).toContain("Roboto Condensed");
    expect(uogTheme.typography.fontFamily).toContain("Ethiopia Jiret");
    expect(contrastRatio("#ffffff",uogColors.forest)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(uogColors.forest,"#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
  it("renders on a light background", () => {
    expect(uogTheme.palette.mode).toBe("light");
  });

  it("keeps approved institutional and high-contrast text pairs above WCAG AA", () => {
    const pairs = [
      [uogTheme.palette.primary.contrastText, uogTheme.palette.primary.main],
      [uogTheme.palette.secondary.contrastText, uogTheme.palette.secondary.main],
      [highContrastTheme.palette.primary.contrastText, highContrastTheme.palette.primary.main],
      [highContrastTheme.palette.secondary.contrastText, highContrastTheme.palette.secondary.main],
      [uogTheme.palette.text.primary, uogTheme.palette.background.default],
      [highContrastTheme.palette.text.primary, highContrastTheme.palette.background.default],
    ];
    for (const [foreground, background] of pairs) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

for(const name of ["institutional","blue","navy-blue","high-contrast"]){
  it(`keeps ${name} action, hover, text and link pairs accessible`,()=>{
    const t=publicThemeFor(name);
    for(const [fg,bg] of [[t.palette.primary.contrastText,t.palette.primary.main],[t.palette.primary.contrastText,name==="high-contrast"?t.palette.secondary.main:t.palette.primary.dark],[t.palette.secondary.contrastText,t.palette.secondary.main],[t.palette.secondary.contrastText,t.palette.secondary.dark],[t.palette.text.primary,t.palette.background.default],[t.palette.primary.main,t.palette.background.paper]]){
      expect(contrastRatio(fg,bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
}

describe("adminTheme", () => {
  it("uses institutional forest as the console primary (not bright blue)", () => {
    expect(adminTheme.palette.primary.main).toBe(uogColors.forest);
    expect(adminTheme.palette.primary.contrastText).toBe("#ffffff");
  });

  it("keeps admin primary text pairs above WCAG AA", () => {
    expect(
      contrastRatio(adminTheme.palette.primary.contrastText, adminTheme.palette.primary.main),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

it("applies custom colors without mutating presets and rejects invalid values", () => {
  const colors = {primary:"#453377",dark:"#103B70",accent:"#D5A63C",background:"#EAF2FB",text:"#102A43"};
  const palette = publicThemeFor("custom", colors).palette;
  expect(palette.primary.main).toBe(colors.primary);
  expect(palette.primary.dark).toBe(colors.dark);
  expect(palette.secondary.main).toBe(colors.accent);
  expect(palette.background.default).toBe(colors.background);
  expect(palette.text.primary).toBe(colors.text);
  expect(publicThemeFor("custom", {...colors, dark:"url(x)"})).toBe(uogTheme);
  expect(publicThemeFor("custom", {...colors, primary:"#ffffff"})).toBe(uogTheme);
  expect(publicThemeFor("custom")).toBe(uogTheme);
});
