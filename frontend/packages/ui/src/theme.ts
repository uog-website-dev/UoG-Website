/**
 * University of Gondar — shared Material UI themes.
 *
 * Public sites use `uogTheme` (brand-guide blue primary). The admin console
 * uses `adminTheme` (institutional forest primary) so chrome and actions match.
 */
import { createTheme } from "@mui/material/styles";
import type { Theme } from "@mui/material/styles";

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

/** Public Site theme — brand-guide bright blue primary. */
export const uogTheme: Theme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: uogColors.blue,
      light: uogColors.sky,
      dark: uogColors.forest,
      contrastText: "#000000",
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
        root: {
          ...sharedComponents.MuiButton.styleOverrides.root,
          "&.MuiButton-containedPrimary:hover": { color: "#ffffff" },
          "&.MuiButton-textPrimary, &.MuiButton-outlinedPrimary, &.MuiButton-textSecondary, &.MuiButton-outlinedSecondary": { color: uogColors.forest },
        },
      },
    },
    MuiTab: { styleOverrides: { textColorInherit: { opacity: 1 }, textColorPrimary: { color: uogColors.forest, "&.Mui-selected": { color: uogColors.forest } } } },
    MuiFormLabel: { styleOverrides: { root: { "&.Mui-focused": { color: uogColors.forest } } } },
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
  typography: sharedTypography,
  components: {
    ...sharedComponents,
    MuiButton: {
      ...sharedComponents.MuiButton,
      styleOverrides: {
        root: {
          ...sharedComponents.MuiButton.styleOverrides.root,
          "&.MuiButton-containedPrimary": {
            backgroundColor: uogColors.forest,
            color: "#ffffff",
            "&:hover": { backgroundColor: "#0f2412", color: "#ffffff" },
          },
          "&.MuiButton-textPrimary, &.MuiButton-outlinedPrimary": {
            color: uogColors.forest,
            borderColor: uogColors.forest,
          },
          "&.MuiButton-textSecondary, &.MuiButton-outlinedSecondary": {
            color: uogColors.forest,
          },
        },
      },
    },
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
  components: { MuiButton: { styleOverrides: { root: { "&.MuiButton-textPrimary, &.MuiButton-outlinedPrimary, &.MuiButton-textSecondary, &.MuiButton-outlinedSecondary": { color: "#ffffff" }, "&.MuiButton-containedPrimary:hover": { color: "#ffffff" } } } }, MuiLink: { defaultProps: { color: "text.primary" } }, MuiFormLabel: { styleOverrides: { root: { "&.Mui-focused": { color: "#ffffff" } } } }, MuiTab: { styleOverrides: { textColorInherit: { opacity: 1 }, textColorPrimary: { color: "#ffffff", "&.Mui-selected": { color: "#ffffff" } } } } },
  palette: {
    mode: "light",
    primary: { main: "#ffffff", light: "#ffffff", dark: "#000000", contrastText: "#000000" },
    secondary: { main: "#ffff00", contrastText: "#000000" },
    background: { default: "#000000", paper: "#000000" },
    text: { primary: "#ffffff", secondary: "#ffffff" },
  },
});
