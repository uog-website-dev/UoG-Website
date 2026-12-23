"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { BadgeLookupForm } from "@/public-event-badge";

export function PublicEventBadgePage({ slug }: { slug: string }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5, maxWidth: 720 }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        <Typography variant="h1" component="h1" sx={{ fontSize: { xs: "1.9rem", sm: "2.4rem" }, fontWeight: 700 }}>
          Find your badge
        </Typography>
        <Typography color="text.secondary">
          Enter the email you registered with and the badge code shown after registration.
          You can print your badge or save it to your phone.
        </Typography>
      </Box>
      <BadgeLookupForm slug={slug} />
      <Button href={`/events/${encodeURIComponent(slug)}`} sx={{ alignSelf: "flex-start" }}>
        Back to the event
      </Button>
    </Box>
  );
}
