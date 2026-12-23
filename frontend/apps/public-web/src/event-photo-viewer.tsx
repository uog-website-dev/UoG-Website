"use client";

import type { Dispatch, SetStateAction } from "react";
import { Box, Button, Dialog, DialogContent, IconButton, Typography } from "@mui/material";

export interface PublicGalleryImage {
  id: string;
  caption: string;
  alt_text: string;
  session_title?: string | null;
  thumbnail_url: string;
  display_url: string;
  sort_order: number;
}

export function EventPhotoViewer({visibleGallery,lightboxIndex,setLightboxIndex}: {
  visibleGallery: PublicGalleryImage[];
  lightboxIndex: number | null;
  setLightboxIndex: Dispatch<SetStateAction<number | null>>;
}) {
  const lightboxImage = lightboxIndex != null ? visibleGallery[lightboxIndex] : undefined;
  function stepLightbox(delta: number) {
    setLightboxIndex((value) => (
      value == null ? value : Math.min(visibleGallery.length - 1, Math.max(0, value + delta))
    ));
  }
  return (
    <Dialog
      open={lightboxImage != null}
      onClose={() => setLightboxIndex(null)}
      maxWidth="lg"
      fullWidth
      onKeyDown={(keyEvent) => {
        if (keyEvent.key === "ArrowLeft") { keyEvent.preventDefault(); stepLightbox(-1); }
        if (keyEvent.key === "ArrowRight") { keyEvent.preventDefault(); stepLightbox(1); }
      }}
      slotProps={{ paper: { "aria-label": "Event photo viewer", sx: { m:{xs:1,sm:4},width:{xs:"calc(100% - 16px)",sm:"calc(100% - 64px)"},overflowWrap:"anywhere", bgcolor: "#0b0f17", color: "#fff" } } }}
    >
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5, p: { xs: 1.5, sm: 2.5 } }}>
        {lightboxIndex != null && lightboxImage ? (
          <>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1 }}>
              <Typography variant="body2" sx={{ color: "rgba(255,255,255,.75)" }}>
                {lightboxIndex + 1} / {visibleGallery.length}
                {lightboxImage.session_title ? ` · ${lightboxImage.session_title}` : ""}
              </Typography>
              <IconButton aria-label="Close photo viewer" onClick={() => setLightboxIndex(null)} sx={{ color: "#fff" }}>
                <Typography component="span" aria-hidden sx={{ fontSize: "1.5rem", lineHeight: 1 }}>×</Typography>
              </IconButton>
            </Box>
            <Box
              component="img"
              src={lightboxImage.display_url}
              alt={lightboxImage.alt_text || ""}
              sx={{ width: "100%", maxHeight: "72vh", objectFit: "contain" }}
            />
            {lightboxImage.caption ? (
              <Typography sx={{ color: "#fff" }}>{lightboxImage.caption}</Typography>
            ) : null}
            <Box sx={{ display: "flex", gap: 1, justifyContent: "space-between" }}>
              <Button
                variant="outlined"
                disabled={lightboxIndex <= 0}
                onClick={() => stepLightbox(-1)}
                sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)", "&.Mui-disabled": { color: "rgba(255,255,255,.35)", borderColor: "rgba(255,255,255,.15)" } }}
              >
                Previous
              </Button>
              <Button
                variant="outlined"
                disabled={lightboxIndex >= visibleGallery.length - 1}
                onClick={() => stepLightbox(1)}
                sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)", "&.Mui-disabled": { color: "rgba(255,255,255,.35)", borderColor: "rgba(255,255,255,.15)" } }}
              >
                Next
              </Button>
            </Box>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
