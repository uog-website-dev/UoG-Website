"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { usePathname } from "next/navigation";

const SHOW_AFTER = 300;

function contentPane(): HTMLElement | null {
  return document.getElementById("main-content");
}

/**
 * Admin pages scroll inside the content pane, not the window. The control
 * follows that pane so it appears on narrow screens after the page moves down.
 */
export function AdminBackToTop() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const main = contentPane();
    if (!main) {
      setVisible(false);
      return;
    }
    const onScroll = () => setVisible(main.scrollTop > SHOW_AFTER);
    main.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => main.removeEventListener("scroll", onScroll);
  }, [pathname]);

  return (
    <Button
      aria-label="Back to top"
      onClick={() => {
        const main = contentPane();
        if (!main) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (typeof main.scrollTo === "function") {
          main.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
        } else {
          main.scrollTop = 0;
        }
        main.focus({ preventScroll: true });
      }}
      sx={{
        position: "fixed",
        bottom: "calc(24px + env(safe-area-inset-bottom))",
        right: "calc(16px + env(safe-area-inset-right))",
        zIndex: 1200,
        width: 52,
        height: 52,
        minWidth: 52,
        minHeight: 52,
        p: 0,
        borderRadius: "50%",
        bgcolor: "primary.main",
        color: "primary.contrastText",
        boxShadow: "0 5px 16px rgba(10,18,32,.25)",
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(8px)",
        visibility: visible ? "visible" : "hidden",
        pointerEvents: visible ? "auto" : "none",
        transition: "opacity 180ms ease, transform 180ms ease, background-color 150ms ease",
        "&:hover": { bgcolor: "primary.dark", boxShadow: "0 7px 20px rgba(10,18,32,.32)" },
        "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: -5 },
        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
      }}
    >
      <Box
        component="svg"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        sx={{ width: 26, height: 26, display: "block" }}
      >
        <path d="M12 5 5 12l1.5 1.5L11 9v10h2V9l4.5 4.5L19 12z" fill="currentColor" />
      </Box>
    </Button>
  );
}
