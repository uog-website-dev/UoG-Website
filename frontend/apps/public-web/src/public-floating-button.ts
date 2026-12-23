/** Shared public assistant and back-to-top controls. */
export const floatingButton = {
  width: 52,
  height: 52,
  minWidth: 52,
  minHeight: 52,
  p: 0,
  borderRadius: "50%",
  border: "2px solid",
  borderColor: "secondary.main",
  bgcolor: "primary.main",
  color: "primary.contrastText",
  boxShadow: "0 5px 16px rgba(10,18,32,.25)",
  "&:hover": { bgcolor: "primary.dark", boxShadow: "0 7px 20px rgba(10,18,32,.32)" },
  "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: -5 },
  "@media (prefers-reduced-motion: no-preference)": {
    "@keyframes assistantGreeting": {
      "0%, 60%, 100%": { transform: "translateY(0) rotate(0)" },
      "20%": { transform: "translateY(-3px) rotate(-9deg)" },
      "40%": { transform: "translateY(-1px) rotate(6deg)" },
    },
    "@keyframes upwardHint": {
      "0%, 55%, 100%": { transform: "translateY(0)" },
      "25%": { transform: "translateY(-4px)" },
    },
    "&[aria-expanded=false] > svg": { animation: "assistantGreeting 2.4s ease-in-out 2" },
    "&:not([aria-expanded]) > svg": { animation: "upwardHint 2s ease-in-out 2" },
    "&:hover > svg, &:focus-visible > svg": { animationIterationCount: "infinite" },
    "&:active": { scale: ".95" },
  },
  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
} as const;
