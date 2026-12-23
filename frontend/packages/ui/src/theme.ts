/**
 * University of Gondar — shared Material UI themes.
 *
 * Public sites use `uogTheme` (brand-guide forest primary). The admin console
 * uses `adminTheme` (institutional forest primary) so chrome and actions match.
 */
import { createTheme } from "@mui/material/styles";
import type { Theme } from "@mui/material/styles";
import type { SiteColors, SiteTheme } from "@uog/types";

/** Exact digital palette: Revised UoG Brand Guideline, PDF page 7. */
export const uogColors = {
  blue: "#0A74FB",
  sky: "#3A96EA",
  gold: "#FBD632",
  saffron: "#FAC632",
  forest: "#173B1B",
  // Compatibility name for consumers of the former navy token.
  navy: "#0A74FB",
  ink: "#173B1B",
  mist: "#f4f7fb",
} as const;

const sharedTypography = {
  fontFamily:
    'var(--font-uog-latin, "Roboto Condensed"), "Ethiopia Jiret", Nyala, "Noto Sans Ethiopic", Arial, sans-serif',
  h1: { fontWeight: 700, fontSize: "2.25rem", lineHeight: 1.15, letterSpacing: "-0.02em" },
  h2: { fontWeight: 700, fontSize: "1.875rem", lineHeight: 1.2, letterSpacing: "-0.015em" },
  h3: { fontWeight: 600, fontSize: "1.5rem", lineHeight: 1.25 },
  h4: { fontWeight: 600, fontSize: "1.25rem", lineHeight: 1.3 },
  h5: { fontWeight: 600, fontSize: "1.125rem", lineHeight: 1.35 },
  h6: { fontWeight: 600, fontSize: "1rem", lineHeight: 1.4 },
  subtitle1: { fontWeight: 600, fontSize: "1.0625rem", lineHeight: 1.45 },
  body1: { fontSize: "1rem", lineHeight: 1.65 },
  body2: { fontSize: "0.9375rem", lineHeight: 1.6 },
  caption: { fontSize: "0.8125rem", lineHeight: 1.5 },
  button: { textTransform: "none" as const, fontWeight: 600, letterSpacing: "0.01em" },
};

const sharedComponents = {
  MuiCssBaseline: {
    styleOverrides: {
      ':lang(am), .MuiTypography-root:lang(am), .MuiButtonBase-root:lang(am), .MuiInputBase-root:lang(am)': {
        fontFamily: '"Ethiopia Jiret", Nyala, "Noto Sans Ethiopic", var(--font-uog-latin, "Roboto Condensed"), sans-serif',
      },
    },
  },
  MuiButton: {
    defaultProps: {
      disableElevation: true,
    },
    styleOverrides: {
      root: {
        borderRadius: 8,
        "&:focus-visible": { outline: "3px solid", outlineColor: "currentColor", outlineOffset: 2 },
      },
    },
  },
  MuiAppBar: {
    styleOverrides: {
      root: {
        backgroundImage: "none",
      },
    },
  },
  MuiLink: {
    styleOverrides: {
      root: {
        "&:focus-visible": { outline: "3px solid", outlineColor: "currentColor", outlineOffset: 2, borderRadius: 2 },
      },
    },
  },
} as const;

/** Public Site theme — coherent forest, white and gold institutional palette. */
export const uogTheme: Theme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: "#164B35",
      light: "#237A50",
      dark: "#103B29",
      contrastText: "#ffffff",
    },
    secondary: {
      main: "#D4A843",
      light: "#E7CA80",
      dark: "#BE9433",
      contrastText: "#102A43",
    },
    background: {
      default: "#F7F8F4",
      paper: "#ffffff",
    },
    text: {
      primary: "#102A43",
      secondary: "#465867",
    },
  },
  shape: {
    borderRadius: 8,
  },
  typography: sharedTypography,
  components: {
    ...sharedComponents,
    MuiButton: {
      ...sharedComponents.MuiButton,
      styleOverrides: {
        root: ({ ownerState, theme }) => ({
          ...sharedComponents.MuiButton.styleOverrides.root,
          // Defaults have the same specificity as sx so authored colours win.
          ...(ownerState.variant !== "contained" && ["primary", "secondary"].includes(ownerState.color ?? "primary") ? { color: theme.palette.primary.main } : {}),
        }),
      },
    },
    MuiTab: { styleOverrides: { textColorInherit: { opacity: 1 }, textColorPrimary: ({theme}) => ({ color: theme.palette.primary.main, "&.Mui-selected": { color: theme.palette.primary.main } }) } },
    MuiFormLabel: { styleOverrides: { root: ({theme}) => ({ "&.Mui-focused": { color: theme.palette.primary.main } }) } },
    MuiLink: {
      ...sharedComponents.MuiLink,
      defaultProps: { color: "primary.dark" },
    },
  },
});

/**
 * Admin console theme — institutional forest primary so actions match the
 * console chrome (no bright brand-blue buttons).
 */
export const adminTheme: Theme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: uogColors.forest,
      light: "#2a5a30",
      dark: "#0f2412",
      contrastText: "#ffffff",
    },
    secondary: {
      main: uogColors.gold,
      light: uogColors.gold,
      dark: uogColors.saffron,
      contrastText: uogColors.ink,
    },
    background: {
      default: uogColors.mist,
      paper: "#ffffff",
    },
    text: {
      primary: uogColors.ink,
      secondary: "rgba(23, 59, 27, 0.72)",
    },
  },
  shape: {
    borderRadius: 8,
  },
  // Console headings are bold at every level so screens don't each restyle them.
  typography: {
    ...sharedTypography,
    h4: { ...sharedTypography.h4, fontWeight: 700 },
    h5: { ...sharedTypography.h5, fontWeight: 700 },
    h6: { ...sharedTypography.h6, fontWeight: 700 },
  },
  components: {
    ...sharedComponents,
    MuiButton: {
      ...sharedComponents.MuiButton,
      styleOverrides: {
        root: ({ ownerState }) => ({
          ...sharedComponents.MuiButton.styleOverrides.root,
          ...(ownerState.variant !== "contained" && ["primary", "secondary"].includes(ownerState.color ?? "primary") ? { color: uogColors.forest } : {}),
        }),
        // One control height across the console: "small" and "medium" buttons
        // sit side by side in toolbars, tables and dialogs, so they share a
        // 36 px height and type size. "large" is kept for the sign-in screen.
        sizeSmall: { minHeight: 36, padding: "6px 14px", fontSize: "0.875rem" },
        sizeMedium: { minHeight: 36, padding: "6px 16px", fontSize: "0.875rem" },
        sizeLarge: { minHeight: 44, padding: "10px 22px", fontSize: "0.9375rem" },
        textSizeSmall: { padding: "6px 10px" },
        textSizeMedium: { padding: "6px 12px" },
        outlinedSizeSmall: { padding: "5px 13px" },
        outlinedSizeMedium: { padding: "5px 15px" },
        startIcon: { marginRight: 6 },
        endIcon: { marginLeft: 6 },
      },
    },
    MuiToggleButton: { styleOverrides: { root: { minHeight: 36, textTransform: "none", fontWeight: 600 } } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: "rgba(23, 59, 27, 0.14)" } } },
    MuiCard: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiTableCell: {
      styleOverrides: {
        head: { fontWeight: 700, color: "rgba(23, 59, 27, 0.72)", backgroundColor: "#F6F8F5" },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 700, fontSize: "1.25rem" } } },
    MuiDialogActions: { styleOverrides: { root: { padding: "12px 24px 20px" } } },
    MuiAlert: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiTab: {
      styleOverrides: {
        textColorInherit: { opacity: 1 },
        textColorPrimary: { color: uogColors.forest, "&.Mui-selected": { color: uogColors.forest } },
      },
    },
    MuiFormLabel: { styleOverrides: { root: { "&.Mui-focused": { color: uogColors.forest } } } },
    MuiLink: {
      ...sharedComponents.MuiLink,
      defaultProps: { color: "primary.main" },
    },
    MuiChip: {
      styleOverrides: {
        colorPrimary: {
          backgroundColor: "rgba(23, 59, 27, 0.1)",
          color: uogColors.forest,
        },
        outlinedPrimary: {
          borderColor: uogColors.forest,
          color: uogColors.forest,
        },
      },
    },
  },
});

/** Approved high-contrast presentation. It is selected only by a Site theme name. */
export const highContrastTheme: Theme = createTheme(uogTheme, {
  components: { MuiButton: { styleOverrides: { root: ({ ownerState }: { ownerState: { variant?: string; color?: string } }) => ({ ...sharedComponents.MuiButton.styleOverrides.root, ...(ownerState.variant === "contained" ? { "&:hover": { backgroundColor: "#ffff00", color: "#000000" } } : {}), ...(ownerState.variant !== "contained" && ["primary", "secondary"].includes(ownerState.color ?? "primary") ? { color: "#ffffff" } : {}) }) } }, MuiLink: { defaultProps: { color: "text.primary" } }, MuiFormLabel: { styleOverrides: { root: { "&.Mui-focused": { color: "#ffffff" } } } }, MuiTab: { styleOverrides: { textColorInherit: { opacity: 1 }, textColorPrimary: { color: "#ffffff", "&.Mui-selected": { color: "#ffffff" } } } } },
  palette: {
    mode: "light",
    primary: { main: "#ffffff", light: "#ffffff", dark: "#000000", contrastText: "#000000" },
    secondary: { main: "#ffff00", contrastText: "#000000" },
    background: { default: "#000000", paper: "#000000" },
    text: { primary: "#ffffff", secondary: "#ffffff" },
  },
});

export const blueTheme: Theme = createTheme(uogTheme, {
  palette: {
    primary: { main: "#1456A0", light: "#2A75BD", dark: "#103B70", contrastText: "#ffffff" },
    secondary: { main: "#D5A63C", light: "#E8CA7C", dark: "#BF9230", contrastText: "#102A43" },
    background: { default: "#EAF2FB", paper: "#ffffff" },
  },
});

export const navyBlueTheme: Theme = createTheme(uogTheme, {
  palette: {
    primary: { main: "#102A43", light: "#174A7E", dark: "#0A2035", contrastText: "#ffffff" },
    secondary: { main: "#D4AF37", light: "#E9D17F", dark: "#BD992C", contrastText: "#102A43" },
    background: { default: "#F3F6FA", paper: "#ffffff" },
  },
});

export function presetColors(name: SiteTheme): SiteColors {
  const p = publicThemeFor(name).palette;
  return {primary:p.primary.main, dark:p.primary.dark, accent:p.secondary.main, background:p.background.default, text:p.text.primary};
}

export function paletteError(colors: SiteColors): string {
  const luminance = (hex:string) => [1,3,5].reduce((sum,i,index) => {
    const s = parseInt(hex.slice(i,i+2),16)/255;
    return sum + [0.2126,0.7152,0.0722][index]! * (s <= .04045 ? s/12.92 : ((s+.055)/1.055)**2.4);
  },0);
  for (const key of ["primary","dark","accent","background","text"] as const) {
    if (typeof colors[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(colors[key])) return "Choose five valid colors.";
  }
  for (const key of ["primary","dark","text"] as const) {
    if (luminance(colors.background)+.05 < 4.5*(luminance(colors[key])+.05))
      return "Darken the " + key + " color or lighten the background to reach 4.5:1 contrast.";
  }
  return luminance(colors.accent)+.05 < 4.5*(luminance("#102A43")+.05)
    ? "Lighten the accent for readable button text (4.5:1)." : "";
}

/** One public resolver shared by Site chrome, Builder canvas and private previews. */
export function publicThemeFor(value: unknown, colors?: SiteColors): Theme {
  if(value === "custom" && colors && !paletteError(colors)) {
    return createTheme(uogTheme,{palette:{
      primary:{main:colors.primary,dark:colors.dark,light:colors.primary,contrastText:"#ffffff"},
      secondary:{main:colors.accent,dark:colors.accent,light:colors.accent,contrastText:"#102A43"},
      background:{default:colors.background,paper:"#ffffff"},
      text:{primary:colors.text,secondary:colors.text},
    }});
  }
  if(value === "blue") return blueTheme;
  if(value === "navy-blue") return navyBlueTheme;
  if(value === "high-contrast") return highContrastTheme;
  return uogTheme;
}

export const PUBLIC_THEME_OPTIONS: ReadonlyArray<{id:SiteTheme;label:string;description:string;colours:readonly string[]}> = [
  {id:"institutional",label:"Theme 1 · Forest Green",description:"Traditional, elegant and prestigious",colours:["#164B35","#237A50","#D4A843","#FFFFFF","#F7F8F4"]},
  {id:"blue",label:"Theme 2 · Blue",description:"Modern, clean and technology-oriented",colours:["#1456A0","#103B70","#D5A63C","#FFFFFF","#EAF2FB"]},
  {id:"navy-blue",label:"Theme 3 · Navy Blue",description:"Authoritative, premium and professional",colours:["#102A43","#174A7E","#D4AF37","#FFFFFF","#F3F6FA"]},
  {id:"custom",label:"Custom",description:"Choose your own Site colors",colours:[]},
  {id:"high-contrast",label:"High Contrast",description:"Accessibility · black, white and yellow",colours:["#000000","#FFFFFF","#FFFF00"]},
];
