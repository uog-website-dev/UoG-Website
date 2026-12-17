import { render, screen } from "@testing-library/react";
import { Button, ThemeProvider } from "@mui/material";
import { describe, expect, it } from "vitest";
import { adminTheme, highContrastTheme, uogTheme, blueTheme, navyBlueTheme } from "./theme";
import { PresentationLink, HeroView } from "./visual-presentation";

describe("theme defaults and authored colours", () => {
  for (const [name, theme] of Object.entries({ public: uogTheme, blue:blueTheme, navy:navyBlueTheme, admin: adminTheme, highContrast: highContrastTheme })) {
    it(`preserves explicit control foreground/background in ${name}`, () => {
      render(<ThemeProvider theme={theme}><Button sx={{color:"#ffffff",bgcolor:"#173B1B"}}>Top</Button></ThemeProvider>);
      const style = getComputedStyle(screen.getByRole("button",{name:"Top"}));
      expect(style.color).toBe("rgb(255, 255, 255)");
      expect(style.backgroundColor).toBe("rgb(23, 59, 27)");
    });
    it(`preserves light hero actions on a dark panel in ${name}`, () => {
      render(<ThemeProvider theme={theme}><PresentationLink href="/study" label="Study" inverse variant="solid" /></ThemeProvider>);
      const style=getComputedStyle(screen.getByRole("link",{name:"Study"}));
      expect(style.backgroundColor).toBe("rgb(255, 255, 255)");
      const expected=theme.palette.primary.dark.match(/[a-f\d]{2}/gi)!.map(part=>parseInt(part,16));
      expect(style.color).toBe(`rgb(${expected.join(", ")})`);
    });
  }
  it("reflects a changed custom hero panel and heading immediately", () => {
    const props={asset_id:"00000000-0000-4000-8000-000000000001",alt:"Campus",title:"Welcome",layout:"split" as const,panel_tone:"#173B1B",heading_color:"#FBD632"};
    const view=render(<ThemeProvider theme={uogTheme}><HeroView props={props} siteId={null} width={1280}/></ThemeProvider>);
    expect(getComputedStyle(screen.getByRole("heading",{name:"Welcome"})).color).toBe("rgb(251, 214, 50)");
    view.rerender(<ThemeProvider theme={uogTheme}><HeroView props={{...props,panel_tone:"#ffffff",heading_color:"#173B1B"}} siteId={null} width={1280}/></ThemeProvider>);
    expect(getComputedStyle(screen.getByRole("heading",{name:"Welcome"})).color).toBe("rgb(23, 59, 27)");
    expect(getComputedStyle(view.container.querySelector("[data-hero-frame]")!).backgroundColor).toBe("rgb(255, 255, 255)");
  });
});
