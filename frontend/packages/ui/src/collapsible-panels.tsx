"use client";
/** Shared professional collapsible / FAQ panels for the visual layout. */
import {useId,useMemo,useState} from "react";
import type {ReactNode} from "react";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import KeyboardArrowRightRoundedIcon from "@mui/icons-material/KeyboardArrowRightRounded";

import WorkspacePremiumOutlined from "@mui/icons-material/WorkspacePremiumOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import HandshakeOutlined from "@mui/icons-material/HandshakeOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import LocalLibraryOutlined from "@mui/icons-material/LocalLibraryOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import SupportAgentOutlined from "@mui/icons-material/SupportAgentOutlined";

const itemIcons = {
  medal: WorkspacePremiumOutlined, globe: PublicOutlined, handshake: HandshakeOutlined,
  group: GroupsOutlined, school: SchoolOutlined, library: LocalLibraryOutlined,
  calendar: CalendarMonthOutlined, support: SupportAgentOutlined,
};

export type CollapsibleItem = {
  item_icon?: keyof typeof itemIcons | "none";
  id: string;
  title: string;
  text: string;
  default_open?: boolean;
  category?: string;
};

export type CollapsibleConfig = {
  heading?: string;
  subtitle?: string;
  expand_mode?: "single" | "multiple";
  open_first?: boolean;
  icon_position?: "left" | "right";
  icon_style?: "chevron" | "plus" | "caret";
  title_size?: "sm" | "md" | "lg";
  title_weight?: 500 | 600 | 700 | 800;
  body_size?: "sm" | "md" | "lg";
  border_style?: "none" | "divider" | "boxed" | "card";
  gap?: 0 | 4 | 8 | 12 | 16 | 24;
  padding?: 8 | 12 | 16 | 20 | 24 | 32;
  radius?: 0 | 4 | 8 | 12 | 16;
  preset?: "light" | "mist" | "navy" | "forest" | "gold" | "dark";
  background_color?: string;
  title_color?: string;
  body_color?: string;
  border_color?: string;
  icon_color?: string;
  columns?: 1 | 2;
  search?: boolean;
  category_filter?: boolean;
  items: CollapsibleItem[];
};

const PRESETS: Record<string, {bg: string; title: string; body: string; border: string; icon: string; panel: string}> = {
  light: {bg: "transparent", title: "#172536", body: "#3a4654", border: "rgba(23,37,54,.14)", icon: "#1f4e79", panel: "#ffffff"},
  mist: {bg: "#f4f7fb", title: "#172536", body: "#3a4654", border: "rgba(23,37,54,.12)", icon: "#1f4e79", panel: "#ffffff"},
  navy: {bg: "#0f2740", title: "#ffffff", body: "rgba(255,255,255,.86)", border: "rgba(255,255,255,.18)", icon: "#FBD632", panel: "#163554"},
  forest: {bg: "#143028", title: "#ffffff", body: "rgba(255,255,255,.86)", border: "rgba(255,255,255,.16)", icon: "#9ad4b1", panel: "#1b3d33"},
  gold: {bg: "#fff8e8", title: "#172536", body: "#4a3b18", border: "rgba(176,137,24,.28)", icon: "#8a6a10", panel: "#ffffff"},
  dark: {bg: "#12171e", title: "#ffffff", body: "rgba(255,255,255,.84)", border: "rgba(255,255,255,.14)", icon: "#FBD632", panel: "#1b222c"},
};

const TITLE_SIZE = {sm: ".95rem", md: "1.05rem", lg: "1.2rem"} as const;
const BODY_SIZE = {sm: ".875rem", md: ".95rem", lg: "1.05rem"} as const;
const focusRing = {"&:focus-visible": {outline: "3px solid", outlineColor: "currentColor", outlineOffset: -3}};

function initialOpen(items: CollapsibleItem[], openFirst: boolean, single: boolean): Set<string> {
  const open = new Set<string>();
  items.forEach((item) => {
    if (item.default_open && (!single || !open.size)) open.add(item.id);
  });
  if (openFirst && items.length && (!single || !open.size)) open.add(items[0].id);
  return open;
}

function ToggleIcon({style, open, color}:{style: NonNullable<CollapsibleConfig["icon_style"]>; open: boolean; color: string}) {
  const sx = {color, fontSize: 22, transition: "transform .2s ease", transform: open && style !== "plus" ? "rotate(180deg)" : undefined};
  if (style === "plus") return open ? <RemoveRoundedIcon sx={sx}/> : <AddRoundedIcon sx={sx}/>;
  if (style === "caret") return <KeyboardArrowRightRoundedIcon sx={{...sx, transform: open ? "rotate(90deg)" : undefined}}/>;
  return <ExpandMoreRoundedIcon sx={sx}/>;
}

export function CollapsiblePanels({config, variant = "collapsible"}:{config: CollapsibleConfig; variant?: "collapsible" | "faq"}) {
  // Reapply author defaults only when the disclosure configuration changes.
  const resetKey = JSON.stringify([
    variant, config.expand_mode, config.open_first, config.search, config.category_filter,
    config.items?.map(item => [item.id, item.default_open, item.category]),
  ]);
  return <PanelList key={resetKey} config={config} variant={variant}/>;
}

function PanelList({config, variant}:{config: CollapsibleConfig; variant: "faq" | "collapsible"}) {
  const baseId = useId();
  const items = config.items ?? [];
  const expandMode = config.expand_mode ?? (variant === "faq" ? "single" : "multiple");
  const iconPosition = config.icon_position ?? "right";
  const iconStyle = config.icon_style ?? (variant === "faq" ? "plus" : "chevron");
  const borderStyle = config.border_style ?? (variant === "faq" ? "divider" : "boxed");
  const preset = PRESETS[config.preset ?? "light"] ?? PRESETS.light;
  const [openIds, setOpenIds] = useState(() => initialOpen(items, config.open_first ?? true, expandMode === "single"));
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");

  const categories = useMemo(() => {
    const values = items.map((item) => item.category?.trim()).filter((value): value is string => Boolean(value));
    return [...new Set(values)];
  }, [items]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category && item.category?.trim() !== category) return false;
      if (!needle) return true;
      return `${item.title} ${item.text} ${item.category ?? ""}`.toLowerCase().includes(needle);
    });
  }, [items, query, category]);

  function toggle(id: string) {
    setOpenIds((previous) => {
      if (expandMode === "single") return previous.has(id) ? new Set() : new Set([id]);
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (items.length === 0) {
    return <Typography role="status" color="text.secondary">{variant === "faq" ? "No FAQ items are available." : "No collapsible panels are available."}</Typography>;
  }

  const gap = config.gap ?? 8;
  const padding = config.padding ?? 16;
  const radius = config.radius ?? (borderStyle === "card" ? 12 : 8);
  const bg = config.background_color || preset.bg;
  const titleColor = config.title_color || preset.title;
  const bodyColor = config.body_color || preset.body;
  const borderColor = config.border_color || preset.border;
  const iconColor = config.icon_color || preset.icon;
  const columns = config.columns ?? 1;

  const filterStyle = {
    color: titleColor, border: "1px solid currentColor", backgroundColor: "transparent",
    "&[aria-pressed=true], &:hover": {backgroundColor: preset.title, color: preset.panel},
    ...focusRing,
  };
  const panelSx = {
    none: {border: "none", bgcolor: "transparent", boxShadow: "none"},
    divider: {border: "none", borderBottom: `1px solid ${borderColor}`, bgcolor: "transparent", boxShadow: "none", borderRadius: 0},
    boxed: {border: `1px solid ${borderColor}`, bgcolor: preset.panel, boxShadow: "none"},
    card: {border: `1px solid ${borderColor}`, bgcolor: preset.panel, boxShadow: "0 8px 24px rgba(15,39,64,.08)"},
  }[borderStyle];

  return (
    <Box
      data-widget={variant}
      component={variant === "faq" ? "section" : "div"}
      {...(variant === "faq" ? {"itemScope": true, "itemType": "https://schema.org/FAQPage"} : {})}
      sx={{display: "grid", gap: 2, minWidth: 0, overflowWrap: "anywhere", bgcolor: bg, p: bg === "transparent" ? 0 : 2, borderRadius: radius + "px"}}
    >
      {(config.heading || config.subtitle) ? (
        <Box sx={{display: "grid", gap: 0.75}}>
          {config.heading ? <Typography component="h2" sx={{m: 0, fontWeight: 750, fontSize: {xs: "1.35rem", md: "1.6rem"}, color: titleColor}}>{config.heading}</Typography> : null}
          {config.subtitle ? <Typography sx={{color: bodyColor, lineHeight: 1.6}}>{config.subtitle}</Typography> : null}
        </Box>
      ) : null}

      {(config.search || (config.category_filter && categories.length > 0)) ? (
        <Box sx={{display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center"}}>
          {config.search ? (
            <TextField
              size="small"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              label={variant === "faq" ? "Search questions" : "Search panels"}
              sx={{flex: "1 1 220px", bgcolor: "#fff", borderRadius: 1, minWidth: 0}}
            />
          ) : null}
          {config.category_filter && categories.length ? (
            <Box sx={{display: "flex", gap: 0.75, flexWrap: "wrap"}}>
              <Button size="small" aria-pressed={category === ""} sx={filterStyle} variant={category === "" ? "contained" : "outlined"} onClick={() => setCategory("")}>All</Button>
              {categories.map((value) => (
                <Button key={value} size="small" aria-pressed={category === value} sx={filterStyle} variant={category === value ? "contained" : "outlined"} onClick={() => setCategory(value)}>{value}</Button>
              ))}
            </Box>
          ) : null}
        </Box>
      ) : null}

      <Box sx={{
        display: "grid",
        gap: `${gap}px`,
        gridTemplateColumns: {xs: "minmax(0,1fr)", md: columns === 2 ? "repeat(2, minmax(0,1fr))" : "minmax(0,1fr)"},
        alignItems: "start",
      }}>
        {visible.map((item) => {
          const open = openIds.has(item.id);
          const ItemIcon = item.item_icon && item.item_icon !== "none" ? itemIcons[item.item_icon] : null;
          const panelId = `${baseId}-${item.id}-panel`;
          const buttonId = `${baseId}-${item.id}-button`;
          const icon = <ToggleIcon style={iconStyle} open={open} color={iconColor}/>;
          return (
            <Box
              key={item.id}
              {...(variant === "faq" ? {itemScope: true, itemProp: "mainEntity", itemType: "https://schema.org/Question"} : {})}
              sx={{minWidth: 0, borderRadius: `${radius}px`, overflow: "hidden", ...panelSx}}
            >
              <Box component="h3" sx={{m: 0, font: "inherit"}}>
              <Box
                component="button"
                type="button"
                id={buttonId}
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => toggle(item.id)}
                sx={{
                  appearance: "none",
                  border: 0,
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 1.25,
                  justifyContent: "space-between",
                  textAlign: "left",
                  cursor: "pointer",
                  bgcolor: "transparent",
                  color: titleColor,
                  px: `${padding}px`,
                  py: Math.max(12, padding - 4) + "px",
                  minHeight: 48,
                  font: "inherit",
                  ...focusRing,
                }}
              >
                {iconPosition === "left" ? icon : null}
                {ItemIcon ? <ItemIcon aria-hidden sx={{color: iconColor, fontSize: {xs: 36, md: 60}, mr: {md: 2}}}/> : null}
                <Typography component="span" itemProp={variant === "faq" ? "name" : undefined} sx={{flex: 1, fontWeight: config.title_weight ?? 700, fontSize: TITLE_SIZE[config.title_size ?? "md"], lineHeight: 1.35}}>
                  {item.title}
                </Typography>
                {iconPosition === "right" ? icon : null}
              </Box>
              </Box>
              <Box
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                hidden={!open}
                {...(variant === "faq" ? {itemScope: true, itemProp: "acceptedAnswer", itemType: "https://schema.org/Answer"} : {})}
                sx={{px: `${padding}px`, pb: open ? `${padding}px` : 0, pt: 0}}
              >
                <Typography itemProp={variant === "faq" ? "text" : undefined} sx={{color: bodyColor, fontSize: BODY_SIZE[config.body_size ?? "md"], lineHeight: 1.7, whiteSpace: "pre-wrap"}}>{item.text}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      {visible.length === 0 ? <Typography role="status" sx={{color: bodyColor}}>No matching items.</Typography> : null}
    </Box>
  );
}

export function CollapsibleWidget(props: CollapsibleConfig): ReactNode {
  return <CollapsiblePanels config={props} variant="collapsible"/>;
}

export function FaqWidget(props: CollapsibleConfig): ReactNode {
  return <CollapsiblePanels config={props} variant="faq"/>;
}
