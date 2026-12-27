"use client";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import ErrorOutline from "@mui/icons-material/ErrorOutline";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import type { WidgetPropsMap } from "@uog/types";
import { BlockView } from "./public-page";
import { PresentationLink } from "./visual-presentation";

/** Static content widgets: image, callouts, testimonial, alert and price table. */

const cardSx = {
  border: 1,
  borderColor: "divider",
  borderRadius: 2,
  bgcolor: "background.paper",
  color: "text.primary",
  p: { xs: 2.5, md: 3.5 },
  minWidth: 0,
} as const;

function hasText(value: string | undefined | null): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function ImageWidget({ props, siteId }: { props: WidgetPropsMap["image"]; siteId: number | null }) {
  if (!hasText(props.asset_id)) return null;
  const image = (
    <BlockView block={{ type: "image", ref: `sites/${siteId}/assets/${props.asset_id}`, alt: props.alt }} siteId={siteId} />
  );
  if (!hasText(props.caption)) return image;
  return (
    <Box component="figure" data-widget="image" sx={{ m: 0, minWidth: 0 }}>
      {image}
      <Typography component="figcaption" variant="body2" sx={{ mt: 1, color: "text.secondary" }}>
        {props.caption}
      </Typography>
    </Box>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  return parts.length === 0 ? "" : `${parts[0]![0] ?? ""}${parts.length > 1 ? parts[parts.length - 1]![0] ?? "" : ""}`.toUpperCase();
}

export function CallToActionWidget({ props }: { props: WidgetPropsMap["call_to_action"] }) {
  return (
    <Box data-widget="call_to_action" sx={{ ...cardSx, display: "grid", gap: 1.5, borderTop: 4, borderTopColor: "primary.main" }}>
      {hasText(props.title) ? (
        <Typography variant="h3" sx={{ fontSize: { xs: "1.35rem", md: "1.75rem" }, fontWeight: 700, lineHeight: 1.25 }}>
          {props.title}
        </Typography>
      ) : null}
      {hasText(props.text) ? <Typography sx={{ color: "text.secondary", whiteSpace: "pre-line" }}>{props.text}</Typography> : null}
      {hasText(props.href) && hasText(props.label) ? (
        <Box sx={{ pt: 0.5 }}>
          <PresentationLink href={props.href} label={props.label} variant="solid" />
        </Box>
      ) : null}
    </Box>
  );
}

export function AuthorBoxWidget({ props }: { props: WidgetPropsMap["author_box"] }) {
  return (
    <Box data-widget="author_box" sx={{ ...cardSx, display: "flex", gap: 2, alignItems: "flex-start" }}>
      {hasText(props.title) ? (
        <Avatar aria-hidden sx={{ width: 56, height: 56, bgcolor: "primary.main", color: "primary.contrastText", fontWeight: 700 }}>
          {initials(props.title)}
        </Avatar>
      ) : null}
      <Box sx={{ display: "grid", gap: 0.75, minWidth: 0 }}>
        {hasText(props.title) ? (
          <Typography variant="h3" sx={{ fontSize: "1.25rem", fontWeight: 700, lineHeight: 1.3 }}>
            {props.title}
          </Typography>
        ) : null}
        {hasText(props.text) ? <Typography sx={{ color: "text.secondary", whiteSpace: "pre-line" }}>{props.text}</Typography> : null}
        {hasText(props.href) && hasText(props.label) ? (
          <Box>
            <PresentationLink href={props.href} label={props.label} />
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

export function TestimonialWidget({ props }: { props: WidgetPropsMap["testimonials"] }) {
  if (!hasText(props.text)) return null;
  return (
    <Box
      component="figure"
      data-widget="testimonials"
      sx={{ ...cardSx, m: 0, borderLeft: 4, borderLeftColor: "secondary.main", display: "grid", gap: 1.5 }}
    >
      <Box component="blockquote" sx={{ m: 0 }}>
        <Typography sx={{ fontSize: { xs: "1.05rem", md: "1.2rem" }, fontStyle: "italic", lineHeight: 1.6, whiteSpace: "pre-line" }}>
          “{props.text}”
        </Typography>
      </Box>
      {hasText(props.attribution) ? (
        <Typography component="figcaption" variant="body2" sx={{ fontWeight: 700 }}>
          — <Box component="cite" sx={{ fontStyle: "normal" }}>{props.attribution}</Box>
        </Typography>
      ) : null}
    </Box>
  );
}

const ALERT_TONES = {
  info: "info",
  success: "success",
  warning: "warning",
  error: "error",
} as const;

const ALERT_ICONS = { info: InfoOutlined, success: CheckCircleOutline, warning: WarningAmberRounded, error: ErrorOutline } as const;
const ALERT_LABELS = { info: "Information", success: "Success", warning: "Warning", error: "Important" } as const;

export function AlertWidget({ props }: { props: WidgetPropsMap["alert"] }) {
  if (!hasText(props.text)) return null;
  const tone = ALERT_TONES[props.severity] ?? "info";
  const Icon = ALERT_ICONS[tone];
  return (
    <Box
      role="note"
      data-widget="alert"
      data-severity={tone}
      sx={{
        display: "flex",
        gap: 1.5,
        alignItems: "flex-start",
        borderLeft: 4,
        borderColor: `${tone}.main`,
        bgcolor: (theme) => `color-mix(in srgb, ${theme.palette[tone].main} 10%, ${theme.palette.background.paper})`,
        color: "text.primary",
        borderRadius: 1,
        px: 2,
        py: 1.5,
        textAlign: "start",
      }}
    >
      <Icon aria-hidden sx={{ color: `${tone}.main`, fontSize: 22, mt: "1px", flex: "0 0 auto" }} />
      <Typography component="p" sx={{ m: 0, minWidth: 0, whiteSpace: "pre-line" }}>
        <Box component="span" sx={{ position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>{ALERT_LABELS[tone]}: </Box>
        {props.text}
      </Typography>
    </Box>
  );
}

export function PriceTableWidget({ props }: { props: WidgetPropsMap["price_table"] }) {
  const items = props.items.filter((item) => hasText(item.text));
  return (
    <Box data-widget="price_table" sx={{ ...cardSx, display: "grid", gap: 2, textAlign: "center", justifyItems: "center" }}>
      {hasText(props.title) ? (
        <Typography variant="h3" sx={{ fontSize: "1.25rem", fontWeight: 700 }}>
          {props.title}
        </Typography>
      ) : null}
      {hasText(props.price) ? (
        <Typography sx={{ fontSize: { xs: "2rem", md: "2.5rem" }, fontWeight: 800, color: "primary.main", lineHeight: 1.1 }}>
          {props.price}
        </Typography>
      ) : null}
      {items.length > 0 ? (
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1, width: "100%" }}>
          {items.map((item) => (
            <Box component="li" key={item.id} sx={{ py: 0.75, borderBottom: 1, borderColor: "divider" }}>
              {item.text}
            </Box>
          ))}
        </Box>
      ) : null}
      {hasText(props.href) && hasText(props.label) ? (
        <PresentationLink href={props.href} label={props.label} variant="solid" />
      ) : null}
    </Box>
  );
}
