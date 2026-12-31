"use client";

import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { MediaPickerResult } from "@/sites/media-picker";
import { RichTextEditor } from "@/sites/rich-text-editor";
import { documentsCopy } from "@uog/types";
import { useConfirmDialog } from "@uog/ui";
import {
  SAFE_LINK_MESSAGE,
  fieldMessages,
  initialValue,
  newWidget,
  remapIds,
  isSafeLink,
  uid,
  type PropertySchema,
} from "@/sites/visual-builder-model";

const human = (key: string) => key.replaceAll("_", " ").replace(/^./, (value) => value.toUpperCase());

/** Style fields rendered as colour swatches rather than plain selects. */
const SWATCH_KEYS = ["panel_tone", "heading_color", "curve_border", "background", "text_color", "tone", "color"];
const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/u;

/** Authoring groups for Feature / Content Showcase (`features` widget). */
const FEATURES_GROUPS: { title: string; keys: string[]; modes?: Array<"statistics" | "showcase"> }[] = [
  { title: "Mode", keys: ["presentation", "design", "display", "preset"] },
  {
    title: "Section header",
    keys: [
      "heading",
      "subtitle",
      "intro",
      "heading_align",
      "heading_size",
      "heading_weight",
      "heading_color",
      "subtitle_size",
      "subtitle_weight",
      "subtitle_color",
      "underline",
      "underline_color",
      "underline_width",
      "underline_thickness",
      "header_gap",
      "section_label",
      "section_href",
    ],
    modes: ["showcase"],
  },
  { title: "Content items", keys: ["items"] },
  {
    title: "Layout",
    keys: [
      "columns",
      "tablet_columns",
      "mobile_columns",
      "alignment",
      "dividers",
      "spacing",
      "padding",
      "reverse",
      "search",
      "category_filter",
      "initial_count",
    ],
  },
  {
    title: "Carousel",
    keys: [
      "carousel_desktop",
      "carousel_tablet",
      "carousel_mobile",
      "autoplay_seconds",
      "loop",
      "show_arrows",
      "show_dots",
    ],
    modes: ["showcase"],
  },
  {
    title: "Icon & image",
    keys: [
      "icon_size",
      "icon_color",
      "icon_background",
      "icon_shape",
      "icon_background_size",
      "icon_border",
      "image_ratio",
      "image_shape",
      "image_fit",
      "image_size",
      "image_hover",
    ],
    modes: ["showcase"],
  },
  {
    title: "Cards & CTA",
    keys: [
      "card_background",
      "card_radius",
      "card_shadow",
      "card_padding",
      "cta_style",
      "show_cta",
      "title_size",
      "title_weight",
      "body_size",
    ],
    modes: ["showcase"],
  },
  {
    title: "Appearance",
    keys: [
      "background_color",
      "gradient_end",
      "label_color",
      "asset_id",
      "pattern",
      "overlay_color",
      "overlay_opacity",
      "number_color",
      "number_size",
      "number_weight",
      "radius",
    ],
  },
  {
    title: "Animation",
    keys: ["animate", "duration_ms", "easing", "replay"],
    modes: ["statistics"],
  },
];

const ICON_KEYS = ["icon_size", "icon_color", "icon_background", "icon_shape", "icon_background_size", "icon_border"];
const IMAGE_KEYS = ["image_ratio", "image_shape", "image_fit", "image_size", "image_hover"];
const CAROUSEL_KEYS = ["carousel_desktop", "carousel_tablet", "carousel_mobile", "autoplay_seconds", "loop", "show_arrows", "show_dots"];

function featuresMode(presentation: unknown): "statistics" | "showcase" {
  return presentation === "statistics" ? "statistics" : "showcase";
}

function featuresFieldOrder(keys: string[], record: Record<string, unknown>): string[] {
  const mode = featuresMode(record.presentation);
  const design = String(record.design ?? "icon");
  const display = String(record.display ?? "grid");
  const allowed = new Set(
    keys.filter((key) => {
      const group = FEATURES_GROUPS.find((entry) => entry.keys.includes(key));
      if (!group) return true;
      if (!group.modes) return true;
      return group.modes.includes(mode);
    }),
  );
  if (!record.animate) for (const key of ["duration_ms", "easing", "replay"]) allowed.delete(key);
  // Statistics keeps a tighter authoring surface for metric-only fields.
  if (mode === "statistics") {
    for (const key of [
      "design",
      "display",
      "heading",
      "subtitle",
      "intro",
      "heading_align",
      "heading_size",
      "heading_weight",
      "heading_color",
      "subtitle_size",
      "subtitle_weight",
      "subtitle_color",
      "underline",
      "underline_color",
      "underline_width",
      "underline_thickness",
      "header_gap",
      "section_label",
      "section_href",
      ...CAROUSEL_KEYS,
      ...ICON_KEYS,
      ...IMAGE_KEYS,
      "reverse",
      "search",
      "category_filter",
      "initial_count",
      "card_background",
      "card_radius",
      "card_shadow",
      "card_padding",
      "cta_style",
      "show_cta",
      "title_size",
      "title_weight",
      "body_size",
    ]) {
      allowed.delete(key);
    }
  } else {
    for (const key of ["alignment", "number_color", "number_size", "number_weight", "animate", "duration_ms", "easing", "replay"]) {
      allowed.delete(key);
    }
    const focus = design === "partners" || design === "campuses";
    if (design === "strip" || design === "campuses") allowed.delete("preset");
    if (design === "campuses") {
      for (const key of ["subtitle", "intro", "heading_size", "subtitle_size", "subtitle_weight",
        "subtitle_color", "header_gap", "underline", "underline_width", "underline_color", "underline_thickness"]) allowed.delete(key);
    }
    if (focus) {
      for (const key of ["display", "columns", "tablet_columns", "mobile_columns", "carousel_desktop",
        "carousel_tablet", "carousel_mobile", "show_dots", "category_filter", "search", "initial_count",
        "dividers", "spacing", "card_background", "card_shadow", "card_padding", "card_radius",
        "asset_id", "gradient_end", "pattern", "overlay_color", "overlay_opacity",
        "show_cta", "cta_style", "title_size", "title_weight", ...IMAGE_KEYS, ...ICON_KEYS]) allowed.delete(key);
    } else if (display !== "carousel") {
      for (const key of CAROUSEL_KEYS) allowed.delete(key);
    }
    if (display !== "grid") for (const key of ["columns", "tablet_columns", "mobile_columns"]) allowed.delete(key);
    if (display === "carousel") allowed.delete("dividers");
    if (record.show_cta === false) allowed.delete("cta_style");
    if (!record.underline) for (const key of ["underline_width", "underline_color", "underline_thickness"]) allowed.delete(key);
    // Media is selected per card. Mixed grids need both groups of controls.
    if (design !== "horizontal") allowed.delete("reverse");
  }
  const ordered: string[] = [];
  for (const group of FEATURES_GROUPS) {
    if (group.modes && !group.modes.includes(mode)) continue;
    for (const key of group.keys) {
      if (allowed.has(key) && !ordered.includes(key)) ordered.push(key);
    }
  }
  for (const key of keys) {
    if (allowed.has(key) && !ordered.includes(key)) ordered.push(key);
  }
  return ordered;
}

interface TokenChoice {
  tokens: unknown[];
  enumLabels?: Record<string, string>;
  customHex: boolean;
}

/**
 * Recognises an enum field or a token-or-hex union such as Background, whose
 * branches are approved tokens plus an optional custom #RRGGBB colour.
 */
function isHex(branch: PropertySchema) {
  return branch.type === "string" && branch.pattern === "^#[0-9A-Fa-f]{6}$";
}

function tokenChoice(child: PropertySchema): TokenChoice | null {
  if (child.enum) return { tokens: child.enum, enumLabels: child.enumLabels, customHex: false };
  if (!child.oneOf) return null;
  const tokenBranch = child.oneOf.find((branch) => branch.enum);
  if (!tokenBranch?.enum) return null;
  if (!child.oneOf.every((branch) => Boolean(branch.enum) || isHex(branch))) return null;
  return {
    tokens: tokenBranch.enum,
    enumLabels: tokenBranch.enumLabels ?? child.enumLabels,
    customHex: child.oneOf.some(isHex),
  };
}

/** Public Site brand colours (literal) — not admin theme primary. */
const SWATCH_COLOURS: Record<string, string> = {none:"transparent",transparent:"transparent",auto:"transparent",inherit:"transparent",default:"transparent",light:"#ffffff",paper:"#ffffff",white:"#ffffff",brand:"#0A74FB",blue:"#0A74FB",dark:"#172536",navy:"#173B1B",inverse:"#ffffff",muted:"#64748b",mist:"#edf3f7",gold:"#f8edce",brand_gradient:"linear-gradient(135deg,#0A74FB,#173B1B)",blue_gradient:"linear-gradient(135deg,#0A74FB,#38bdf8)",dark_gradient:"linear-gradient(135deg,#173B1B,#111827)",navy_gradient:"linear-gradient(135deg,#173B1B,#0A74FB)"};

/** Token swatches plus, for token-or-hex unions, a native colour picker. */
function TokenColourField({label, fieldKey, value, choice, optional, disabled, messages, description, onChange, onClear}: {
  label: string;
  fieldKey: string;
  value: unknown;
  choice: TokenChoice;
  optional: boolean;
  disabled: boolean;
  messages: string[];
  description?: string;
  onChange: (value: unknown) => void;
  onClear: () => void;
}) {
  const current = typeof value === "string" ? value : "";
  const custom = choice.customHex && HEX_COLOUR.test(current);
  const swatch = (token: string) => token === "gold" && fieldKey !== "panel_tone" ? "#FBD632"
    : fieldKey === "underline_color" && token === "dark" ? "#102a43" : SWATCH_COLOURS[token];
  const tokenColour = swatch(current);
  const pickerValue = custom ? current : tokenColour && HEX_COLOUR.test(tokenColour) ? tokenColour : "#0A74FB";
  const helper = messages.join(" ")
    || description
    || (choice.customHex ? "Choose a theme colour or pick any colour. Default removes the custom colour." : "");
  return <Box component="fieldset" sx={{border:0,p:0,m:0,minWidth:0}}>
    <Typography component="legend" variant="body2" sx={{mb:1,fontWeight:600}}>{label}</Typography>
    <Box role="group" aria-label={label} sx={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:1}}>
      {[...(optional?[""]:[]),...choice.tokens].map(option=>{const token=String(option);const active=current===token;const name=token?(choice.enumLabels?.[token]??human(token)):"Default";const colour=swatch(token)??"transparent";
        return <Button key={token} type="button" disabled={disabled} aria-label={`${label}: ${name}`} aria-pressed={active} onClick={()=>{if(token)onChange(option);else onClear();}}
          sx={{minWidth:0,minHeight:64,p:.75,gap:.5,flexDirection:"column",border:active?"2px solid":"1px solid",borderColor:active?"primary.main":"divider",bgcolor:active?"action.selected":"transparent",fontSize:11,textTransform:"none","&:focus-visible":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:2}}}>
          <Box aria-hidden sx={{width:26,height:26,borderRadius:"50%",border:1,borderColor:"divider",...(colour.startsWith("linear")?{background:colour}:{bgcolor:colour}),...(colour==="transparent"?{backgroundImage:"linear-gradient(135deg,transparent 45%,#94a3b8 46%,#94a3b8 54%,transparent 55%)"}:{}),boxShadow:active?"0 0 0 2px white,0 0 0 3px #173B1B":undefined}}/>{name}
        </Button>;
      })}
    </Box>
    {choice.customHex?<Box sx={{mt:1,display:"flex",alignItems:"center",gap:1,flexWrap:"wrap"}}>
      <Box component="label" sx={{display:"inline-flex",alignItems:"center",gap:1,border:"1px solid",borderColor:"divider",borderRadius:1,p:.5,pr:1.25,cursor:disabled?"default":"pointer","&:focus-within":{outline:"3px solid",outlineColor:"primary.main",outlineOffset:2}}}>
        <Box component="input" type="color" aria-label={`${label} custom colour`} value={pickerValue} disabled={disabled}
          onChange={(event)=>onChange(event.target.value)}
          sx={{width:40,height:30,p:0,border:0,borderRadius:.75,bgcolor:"transparent",cursor:"inherit","&::-webkit-color-swatch-wrapper":{p:0},"&::-webkit-color-swatch":{border:0,borderRadius:"4px"},"&::-moz-color-swatch":{border:0,borderRadius:"4px"}}}/>
        <Typography variant="caption" component="span" sx={{fontFamily:"monospace",fontSize:12}}>{custom?current:"Pick a colour"}</Typography>
      </Box>
      <Typography variant="caption" color="text.secondary">Or choose a theme colour above.</Typography>
    </Box>:null}
    {messages.length||helper?<Typography variant="caption" color={messages.length?"error":"text.secondary"} role={messages.length?"alert":undefined} sx={{mt:choice.customHex?0.5:0,display:"block"}}>{messages.join(" ")||helper}</Typography>:null}
  </Box>;
}

const UTC_INSTANT = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$";

/** Stored instants are UTC (YYYY-MM-DDTHH:MM:SSZ); editors pick in their own time zone. */
function utcToLocalInput(value: unknown) {
  if (typeof value !== "string") return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToUtc(value: string) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : `${date.toISOString().slice(0, 19)}Z`;
}

/** Plain-language rules for restricted text fields, shown before validation fails. */
const FIELD_HINTS: Record<string, string> = {
  anchor: "Lowercase letters, numbers and hyphens, starting with a letter. Link to it with #name.",
  video_id: "The video ID or the full YouTube or Vimeo link.",
  animation_code: "The code of an approved animation for this Site.",
  form_code: "A short code that labels submissions from this form, e.g. contact or admissions.",
  menu_code: "The code of a published menu on this Site.",
};

const STAFF_CATEGORIES = { FACULTY: "Faculty", ACADEMIC_STAFF: "Academic staff", ADMINISTRATIVE: "Administrative", RESEARCH: "Research", OTHER: "Other" };
const STAFF_SORT_LABELS: Record<string, string> = { NAME_ASC: "Name (A–Z)", NAME_DESC: "Name (Z–A)", TITLE_ASC: "Title (A–Z)", DEPARTMENT_ASC: "Department (A–Z)" };
const JOB_SORT_LABELS: Record<string, string> = { CLOSING_SOONEST: "Closing soonest", PUBLISHED_DESC: "Newest published", TITLE_ASC: "Title (A–Z)", DEPARTMENT_ASC: "Department (A–Z)" };
const CATEGORY_HINTS: Record<string, string> = {
  posts: "Optional. The slug of a Post category, e.g. research-news.",
  events: "Optional. The slug of an Event category.",
  jobs: "Optional. The code of a vacancy category.",
};
const HERO_GROUPS = [
  ["Content", "asset_id", "alt", "title", "text", "actions"],
  ["Image and layout", "design", "layout", "height", "media_ratio", "mask", "curve_border", "curve_border_width", "media_inset", "image_position", "image_animation"],
  ["Text panel", "panel_tone", "pattern", "text_align"],
  ["Typography", "heading_level", "heading_size", "heading_weight", "heading_case", "heading_color", "body_size"],
  ["Interactive cards", "cards_label", "items"],
];
const HERO_LABELS: Record<string, string> = {
  asset_id: "Hero image", alt: "Alternative text", text: "Description", actions: "Buttons",
  items: "Information cards", design: "Design preset", mask: "Image shape", media_ratio: "Image width",
  media_inset: "Image padding", image_position: "Image focal point", text_align: "Text alignment",
  heading_level: "Heading level", body_size: "Description size", pattern: "Background pattern",
};
const HERO_DEFAULTS: Record<string, string | number> = {
  design: "custom", layout: "stacked", height: "medium", mask: "none", image_position: "center",
  image_animation: "none", media_ratio: 50, heading_level: 2, heading_weight: "bold",
  heading_case: "normal", text_align: "left", body_size: "md",
};
const SLIDER_LABELS: Record<string, string> = {
  items: "Slides", height: "Slide height", navigation: "Slide controls", autoplay_seconds: "Automatic rotation",
};
const HERO_SHAPED_MASKS = new Set(["circle", "oval", "rounded", "soft"]);
const PEOPLE_CAROUSEL_KEYS = ["carousel_desktop", "carousel_tablet", "carousel_mobile", "autoplay_seconds", "loop", "show_arrows", "show_dots"];

/**
 * Hides props the public renderer ignores for the current settings, so editors
 * only see controls that change the output. Stored values are kept untouched.
 */
export function relevantWidgetKeys(widgetType: string | undefined, record: Record<string, unknown>, keys: string[]): string[] {
  const hide = new Set<string>();
  if (keys.includes("source") && keys.includes("profile_ids")) {
    const source = String(record.source ?? "posts");
    const carousel = widgetType === "post_carousel" || widgetType === "loop_carousel";
    if (source !== "jobs") { hide.add("status"); hide.add("featured"); }
    if (source !== "staff" && source !== "leadership") { hide.add("profile_ids"); hide.add("organization"); }
    if (source !== "leadership") hide.add("role");
    if (source !== "staff" && source !== "jobs") hide.add("sort");
    if (!["posts", "events", "staff", "jobs"].includes(source)) hide.add("category");
    if (source === "pages" || source === "jobs") hide.add("image_hover");
    if (widgetType === "recent_posts" || record.display === "slider") hide.add("presentation");
    const fixedColumns = widgetType === "recent_posts" || record.presentation === "list" || record.presentation === "featured" || carousel;
    if (fixedColumns && record.display !== "slider") hide.add("columns");
  }
  if (widgetType === "hero_image") {
    const preset = Boolean(record.design) && record.design !== "custom";
    const cards = Array.isArray(record.items) && record.items.length > 0;
    if (preset) for (const key of ["layout", "mask", "media_inset", "panel_tone"]) hide.add(key);
    if (cards) {
      hide.add("layout");
      hide.add("text_align");
    } else hide.add("cards_label");
    if (!record.text) hide.add("body_size");
    const layout = cards ? "overlay" : preset ? "split" : String(record.layout ?? "stacked");
    const shaped = preset ? !["classic", "diagonal_panel"].includes(String(record.design)) : HERO_SHAPED_MASKS.has(String(record.mask));
    const mask = preset ? "" : String(record.mask ?? "none");
    const split = layout === "split" || layout === "split_reverse" || (layout === "overlay" && shaped);
    if (cards && !split) hide.add("panel_tone");
    if (!split) hide.add("media_ratio");
    if (!split || mask !== "curve") { hide.add("curve_border"); hide.add("curve_border_width"); }
    else if (!record.curve_border || record.curve_border === "none") hide.add("curve_border_width");
  }
  if (widgetType === "shape") {
    if (record.kind === "rule") hide.add("width");
    if (record.kind === "spacer") hide.add("color");
    if (["spacer", "circle", "square"].includes(String(record.kind))) hide.add("thickness");
  }
  if (widgetType === "video_showcase" && record.asset_id) hide.add("poster_url");
  if (widgetType === "anything_carousel" && Array.isArray(record.items) &&
      !record.items.some(item => item.children?.some((node: {type:string}) => node.type === "hero_image"))) hide.add("height");
  if ((widgetType === "layout_slider" || widgetType === "anything_carousel") && Array.isArray(record.items) && record.items.length < 2) {
    hide.add("navigation");
    hide.add("autoplay_seconds");
  }
  if (widgetType === "people") {
    const display = String(record.display ?? "grid");
    if (display !== "carousel") for (const key of PEOPLE_CAROUSEL_KEYS) hide.add(key);
    if (display !== "grid") for (const key of ["columns", "tablet_columns", "mobile_columns"]) hide.add(key);
    if (record.layout !== "horizontal" && record.layout !== "featured") hide.add("reverse");
    if (record.show_social === false) hide.add("social_labels");
    if (record.show_images === false) for (const key of ["image_shape", "image_ratio", "image_fit", "image_size", "image_frame", "photo_gap"]) hide.add(key);
    if (record.preset === "none" || record.background_color === "transparent") hide.add("gradient_end");
  }
  return keys.filter((key) => !hide.has(key));
}

/** Per-source choices for loop widgets: real Staff categories and the sort orders a source accepts. */
function widgetFieldOverride(widgetType: string | undefined, record: Record<string, unknown>, key: string, child: PropertySchema): PropertySchema {
  if (!widgetType || record.source === undefined) return child;
  const source = String(record.source);
  if (key === "category") {
    if (source === "staff") return { type: "string", enum: Object.keys(STAFF_CATEGORIES), enumLabels: STAFF_CATEGORIES };
    return { ...child, description: CATEGORY_HINTS[source] ?? child.description };
  }
  if (key === "sort" && child.enum && (source === "jobs" || source === "staff")) {
    const allowed = source === "jobs" ? JOB_SORT_LABELS : STAFF_SORT_LABELS;
    return { ...child, enum: child.enum.filter((value) => String(value) in allowed), enumLabels: allowed };
  }
  return child;
}

/** Accepts a pasted YouTube/Vimeo link where only the video ID is stored. */
export function videoFromInput(value: string): { id: string; provider?: "youtube" | "vimeo" } {
  const text = value.trim();
  const youtube = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,64})/u.exec(text);
  if (youtube) return { id: youtube[1]!, provider: "youtube" };
  const vimeo = /vimeo\.com\/(?:video\/)?(\d{6,12})(?:[/?#]|$)/u.exec(text);
  if (vimeo) return { id: vimeo[1]!, provider: "vimeo" };
  return { id: text };
}

export interface InspectorFieldsProps {
  schema: PropertySchema;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  chooseImage?: (apply: (result: MediaPickerResult) => void) => void;
  prefix?: string;
  path?: string;
  errors?: Record<string, string[]>;
  documentCategories?: Array<{id:string;name:string}>;
  documentLanguage?: string;
  /** Top-level widget type; enables per-widget field relevance. */
  widgetType?: string;
  featureMode?: "statistics" | "showcase" | "partners" | "campuses";
  sliderChild?: boolean;
  editSlideContent?: (id: string) => void;
}

// Keep incomplete separators while typing. Undo and external edits replace the draft.
function ValueList({ label, disabled, messages, values, update }: {
  label: string; disabled: boolean; messages: string[]; values: string[]; update: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parse = (text: string) => text.split(/[,\n]/).map(value => value.trim()).filter(Boolean);
  const canonical = values.join(", ");
  const value = draft !== null && parse(draft).join(", ") === canonical ? draft : canonical;
  return <TextField size="small" label={label} value={value} disabled={disabled} multiline minRows={2}
    helperText={messages.join(" ") || "Separate entries with commas or line breaks."}
    error={messages.length > 0} onBlur={() => setDraft(null)} onChange={event => {
      setDraft(event.target.value);
      const next = parse(event.target.value);
      if (next.join(", ") !== canonical) update(next);
    }}/>;
}

/**
 * Registry-driven inspector controls for typed props. Media binds by asset ID,
 * href fields surface safe-link guidance, and repeater lists support add/reorder/remove
 * while preserving item IDs.
 */
export function InspectorFields({
  schema,
  value,
  onChange,
  disabled = false,
  chooseImage,
  prefix = "",
  path = "",
  errors = {},
  documentCategories = [],
  documentLanguage="en",
  widgetType, sliderChild, editSlideContent, featureMode,
}: InspectorFieldsProps) {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  if (schema.type === "object") {
    const record = (value ?? {}) as Record<string, unknown>;
    const stats = !!schema.properties?.number_size;
    const statItem = !!schema.properties?.value && !!schema.properties?.suffix;
    const hidden = new Set(["id", "children"]);
    if (statItem && featureMode) {
      const unused = featureMode === "statistics"
        ? ["asset_id", "alt", "category", "label", "media_mode"]
        : ["value", "prefix", "suffix"];
      if (featureMode === "partners" || featureMode === "campuses") unused.push("category", "icon", "media_mode");
      if (featureMode === "partners") unused.push("label");
      for (const key of unused) hidden.add(key);
    }
    const propertyEntries = Object.entries(schema.properties ?? {}).filter(([key]) => !hidden.has(key));
    const orderedKeys = stats
      ? featuresFieldOrder(
          propertyEntries.map(([key]) => key),
          record,
        )
      : relevantWidgetKeys(widgetType, record, propertyEntries
          .map(([key]) => key)
          .sort((a, b) => Number(a === "items") - Number(b === "items")));
    const groupTitles = new Map<string, string>();
    if (stats) {
      for (const group of FEATURES_GROUPS) {
        const first = group.keys.find(key => orderedKeys.includes(key));
        if (first) groupTitles.set(first, group.title);
      }
    }
    if (widgetType === "hero_image") {
      const order = HERO_GROUPS.flatMap(group => group.slice(1));
      if (sliderChild && orderedKeys.includes("height")) orderedKeys.splice(orderedKeys.indexOf("height"), 1);
      orderedKeys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      for (const [title, ...keys] of HERO_GROUPS) {
        const first = keys.find(key => orderedKeys.includes(key));
        if (first && title) groupTitles.set(first, title);
      }
    }
    const propertyMap = Object.fromEntries(propertyEntries);
    return (
      <Box sx={{ display: "grid", gap: 2 }}>
        {orderedKeys.map((key) => {
            const child = widgetFieldOverride(widgetType, record, key, propertyMap[key]!);
            const isDocumentWidget=Boolean(schema.properties?.categories);
            const documentCopy=documentsCopy(documentLanguage);
            const documentLabels:Record<string,string>={categories:documentCopy.categoryLabel,limit:documentCopy.limitLabel,display:documentCopy.displayLabel,sort:documentCopy.sortLabel,title:documentCopy.titleLabel};
            const statsLabels: Record<string, string> = {
              presentation: "Mode",
              design: "Design preset",
              display: "Display mode",
              preset: "Appearance preset",
              heading: "Section title",
              subtitle: "Section subtitle",
              intro: "Introductory text",
              heading_align: "Title alignment",
              heading_size: "Title size",
              heading_weight: "Title weight",
              heading_color: "Title colour",
              subtitle_size: "Subtitle size",
              subtitle_weight: "Subtitle weight",
              subtitle_color: "Subtitle colour",
              underline: "Decorative underline",
              underline_color: "Underline colour",
              underline_width: "Underline width",
              underline_thickness: "Underline thickness",
              header_gap: "Header spacing",
              section_label: "Section link label",
              section_href: "Section link URL",
              columns: "Desktop columns",
              tablet_columns: "Tablet columns",
              mobile_columns: "Mobile columns",
              carousel_desktop: "Carousel desktop visible",
              carousel_tablet: "Carousel tablet visible",
              carousel_mobile: "Carousel mobile visible",
              autoplay_seconds: "Carousel autoplay",
              loop: "Loop carousel",
              show_arrows: "Show arrows",
              show_dots: "Show dots",
              alignment: "Item layout",
              dividers: "Show dividers",
              reverse: "Swap media side",
              search: "Show search",
              category_filter: "Filter by category",
              initial_count: "Load more (initial count)",
              spacing: "Card spacing",
              padding: "Section padding",
              icon_border: "Icon border",
              background_color: "Background colour",
              gradient_end: "Gradient end colour",
              asset_id: "Background image",
              pattern: "Background pattern",
              overlay_color: "Overlay colour",
              overlay_opacity: "Overlay opacity",
              label_color: "Title colour",
              number_color: "Number colour",
              number_size: "Number size",
              number_weight: "Number weight",
              radius: "Section corner radius",
              animate: "Count-up animation",
              duration_ms: "Animation duration (ms)",
              easing: "Animation easing",
              replay: "Replay on re-enter",
              icon_size: "Icon size",
              icon_color: "Icon colour",
              icon_background: "Icon background",
              icon_shape: "Icon background shape",
              icon_background_size: "Icon background size",
              image_ratio: "Image aspect ratio",
              image_shape: "Image shape",
              image_fit: "Image fit",
              image_size: "Image size",
              image_hover: "Image hover",
              card_background: "Card background",
              card_radius: "Card corner radius",
              card_shadow: "Card shadow",
              card_padding: "Card padding",
              cta_style: "CTA style",
              show_cta: "Show CTA buttons",
              title_size: "Card title size",
              title_weight: "Card title weight",
              body_size: "Description size",
            };
            const itemLabel = statItem ? ({media_mode:"Card media",text:"Description",value:"Statistic value",href:"Link / CTA URL",prefix:"Prefix",suffix:"Suffix",icon:"Icon",title:"Title",label:"CTA label",asset_id:"Image",alt:"Image alt text",category:"Category",enabled:"Enabled",new_tab:"Open in new tab"} as Record<string,string>)[key] : undefined;
            const widgetLabel = widgetType === "shape" && key === "width" && record.kind === "spacer" ? "Spacer height" : widgetType === "hero_image" ? HERO_LABELS[key] : widgetType === "layout_slider" ? SLIDER_LABELS[key] : undefined;
            const label = widgetLabel ?? (prefix
              ? `${prefix} ${itemLabel??human(key)}`
              : isDocumentWidget
                ? (documentLabels[key]??human(key))
                : stats
                  ? (statsLabels[key]??human(key))
                  : key==="width_percent" ? "Width (% of container)" : key==="overlap" ? "Overlap above (px)" : human(key));
            const fieldPath = path ? `${path}.${key}` : key;
            const messages = [...fieldMessages(errors, fieldPath)];
            if (widgetType && ["author_box", "call_to_action", "price_table"].includes(widgetType) &&
                ((key === "label" && record.href && !record.label) || (key === "href" && record.label && !record.href))) {
              messages.push("Enter both a label and a destination to display the link.");
            }
            const update = (next: unknown) => {
              const changed={...record,[key]:next};
              if ((next==="" || next===undefined) && !schema.required?.includes(key)) delete changed[key];
              if (key === "source" && next !== record.source && schema.properties?.profile_ids) {
                delete changed.category;
                delete changed.sort;
              }
              if (widgetType === "people" && key === "preset" && next === "none") {
                delete changed.background_color;
                delete changed.gradient_end;
              }
              if (widgetType === "people" && key === "background_color" && typeof next === "string" && next !== "transparent" && changed.preset === "none") {
                changed.preset = "light";
              }
              onChange(changed);
            };
            const groupTitle = groupTitles.get(key);
            const wrap = (node: ReactNode) => (
              <Box key={key} sx={{ display: "grid", gap: 1 }}>
                {groupTitle ? (
                  <Typography variant="subtitle2" sx={{ mt: key === "presentation" ? 0 : 1, fontWeight: 700 }}>
                    {groupTitle}
                  </Typography>
                ) : null}
                {node}
              </Box>
            );

            const choice = (child.oneOf || SWATCH_KEYS.includes(key)) ? tokenChoice(child) : null;
            if (choice) {
              const optional=!schema.required?.includes(key);
              return wrap(<TokenColourField
                label={label}
                fieldKey={key}
                value={record[key]}
                choice={choice}
                optional={optional}
                disabled={disabled}
                messages={messages}
                description={child.description}
                onChange={update}
                onClear={()=>{const next={...record};delete next[key];onChange(next);}}
              />);
            }
            if (isHex(child)) {
              const raw = record[key];
              const valid = typeof raw === "string" && HEX_COLOUR.test(raw);
              const invalid = raw !== undefined && !valid;
              return wrap(<Box sx={{display:"flex",alignItems:"center",gap:1}}>
                <TextField fullWidth size="small" type="color" label={label} disabled={disabled}
                  value={valid ? raw : key==="overlay_color" ? "#000000" : "#ffffff"}
                  helperText={messages.join(" ") || (invalid ? "Choose a valid colour or reset this field." : child.description || (valid ? raw : "Leave unset to use the appearance preset."))}
                  error={invalid || messages.length>0}
                  onChange={e=>update(e.target.value)}/>
                <Button size="small" disabled={disabled||raw===undefined} onClick={()=>update(undefined)}>Reset</Button>
              </Box>);
            }

            if (key === "asset_id") {
              return wrap(
                <Box sx={{ display: "grid", gap: 0.75 }}>
                  <Typography variant="subtitle2">{label}</Typography>
                  <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                    {record[key] ? widgetType === "hero_image" ? "Image selected" : `Image selected (#${String(record[key])})` : "No image selected."}
                  </Typography>
                  <Button
                    disabled={disabled || !chooseImage}
                    onClick={() => chooseImage?.((asset) => {
                      const next: Record<string, unknown> = { ...record, asset_id: asset.assetId };
                      if (statItem && (record.media_mode==="icon" || record.media_mode==="none")) next.media_mode="auto";
                      const currentAlt = typeof record.alt === "string" ? record.alt.trim() : "";
                      if (!stats && !currentAlt && asset.altText) {
                        next.alt = [...asset.altText].slice(0, 255).join("");
                      }
                      onChange(next);
                    })}
                  >
                    {widgetType === "hero_image" ? record[key] ? "Replace hero image" : "Choose hero image"
                      : stats ? "Choose background image" : "Choose ready image"}
                  </Button>
                  <Typography variant="caption" color="text.secondary">
                    {child.description || "Choose an image from this Site's Media Library. Other fields stay unchanged."}
                  </Typography>
                  {!stats && !schema.required?.includes(key) && record[key] ? <Button disabled={disabled} onClick={()=>{
                    const next={...record};
                    delete next.asset_id;
                    delete next.alt;
                    onChange(next);
                  }}>{statItem ? "Remove card image" : schema.properties?.poster_url ? "Remove poster image" : "Remove image"}</Button> : null}
                  {stats && record[key] ? <Button disabled={disabled} onClick={()=>update(undefined)}>Remove background image</Button> : null}
                  {messages.length ? <Typography color="error" variant="caption" role="alert">{messages.join(" ")}</Typography> : null}
                </Box>
              );
            }

            if (key === "alt") {
              return wrap(
                <TextField
                  size="small"
                  label={label}
                  value={String(record[key] ?? "")}
                  disabled={disabled}
                  multiline
                  minRows={2}
                  error={messages.length > 0}
                  helperText={messages.join(" ") || "Describe the image for screen readers. Prefer the library alt text when it fits."}
                  slotProps={{ htmlInput: { maxLength: child.maxLength ?? 255, "aria-label": label } }}
                  onChange={(event) => update(event.target.value)}
                />,
              );
            }

            if (key === "email" || key === "email_alt" || key === "website" || key === "phone" || key === "mobile" || (key === "url" && typeof record.platform === "string")) {
              const value = String(record[key] ?? "");
              const whatsapp = key === "url" && record.platform === "whatsapp";
              const localError = !value ? ""
                : key === "email" || key === "email_alt"
                  ? (/^(?:mailto:)?[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u.test(value) ? "" : "Enter an email address such as name@uog.edu.et.")
                  : key === "website"
                    ? (/^(?:\/(?!\/)[^\s\\]*|https?:\/\/[^/\s\\?#]+[^\s\\]*|(?:www\.)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?:\/[^\s\\]*)?)$/u.test(value) ? "" : "Use a site path (/about), an http(s) URL, or a domain such as uog.edu.et.")
                    : key === "phone" || key === "mobile"
                      ? (/\d/u.test(value) ? "" : "Enter a phone number.")
                      : whatsapp
                        ? ((/^\+?[0-9][0-9 ().-]{5,30}$/u.test(value) || /^https?:\/\//u.test(value) || isSafeLink(value)) ? "" : "Enter a WhatsApp phone number or an https WhatsApp link.")
                        : (/^\+?[0-9][0-9 ().-]{5,30}$/u.test(value) ? "Use an https profile link for this network." : isSafeLink(value) ? "" : "Use an https profile link.");
              const hint = key === "email" || key === "email_alt"
                ? "Type the address. The public page turns it into an email link."
                : key === "website"
                  ? "Site path, http(s) URL, or a domain such as uog.edu.et."
                  : key === "phone" || key === "mobile"
                    ? "Enter the number as visitors should see it."
                    : whatsapp
                      ? "Phone number such as +251911234567, or an https WhatsApp link."
                      : "Use an https profile link.";
              return wrap(
                <TextField
                  size="small"
                  label={label}
                  value={value}
                  disabled={disabled}
                  error={Boolean(localError || messages.length)}
                  helperText={[...new Set([localError, ...messages, hint].filter(Boolean))].join(" ") || hint}
                  slotProps={{ htmlInput: { maxLength: child.maxLength ?? 320, "aria-label": label } }}
                  onChange={(event) => update(event.target.value)}
                />,
              );
            }

            if (key === "href" || key === "poster_url" || Boolean(child.pattern?.includes("mailto"))) {
              const href = String(record[key] ?? "");
              const posterOnly = key === "poster_url";
              const localError = href && (posterOnly
                ? (!/^https?:\/\//u.test(href) ? "Use an http(s) image URL." : "")
                : (!isSafeLink(href) ? SAFE_LINK_MESSAGE : ""));
              const mapped = messages.map((message) => (
                /safe link|Invalid identifier|date or safe/i.test(message) ? (posterOnly ? "Use an http(s) image URL." : SAFE_LINK_MESSAGE) : message
              ));
              const helper = [...new Set([...mapped, localError].filter(Boolean))].join(" ")
                || (posterOnly ? "External https poster when the image is not in Site media." : "Site path, http(s) URL or mailto only.");
              return wrap(
                <TextField
                  size="small"
                  label={label}
                  value={href}
                  disabled={disabled || (posterOnly && Boolean(record.asset_id))}
                  error={Boolean(localError || messages.length)}
                  helperText={posterOnly && record.asset_id ? "Remove the library poster to use an external image." : helper}
                  slotProps={{ htmlInput: { maxLength: child.maxLength ?? 2000, "aria-label": label } }}
                  onChange={(event) => update(event.target.value)}
                />,
              );
            }

            if (child.type === "array") {
              if (child.items?.type === "string") {
                if(key==="categories")return wrap(<TextField select size="small" label={label} value={Array.isArray(record[key])?record[key] as string[]:[]} disabled={disabled} SelectProps={{multiple:true,native:true}}
                  helperText={messages.join(" ")||documentsCopy(documentLanguage).categoryHint} error={messages.length>0}
                  onChange={event=>update(Array.from((event.target as unknown as HTMLSelectElement).selectedOptions, option => option.value))}>
                  {documentCategories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}
                </TextField>);
                return wrap(<ValueList label={label} disabled={disabled} messages={messages}
                  values={Array.isArray(record[key]) ? record[key] as string[] : []} update={update}/>);
              }
              return wrap(
                <Box>
                  {!stats ? <Typography variant="subtitle2">{label}</Typography> : null}
                  {messages.length > 0 && <Typography role="alert" color="error" variant="caption">{messages.join(" ")}</Typography>}
                  <InspectorFields
                    schema={child}
                    value={record[key] ?? []}
                    onChange={update}
                    disabled={disabled}
                    chooseImage={chooseImage}
                    prefix={stats ? record.presentation === "statistics" ? "Statistic" : "Card" : label}
                    featureMode={stats ? record.presentation === "statistics" ? "statistics"
                      : record.design === "partners" || record.design === "campuses" ? record.design : "showcase" : undefined}
                    widgetType={widgetType === "layout_slider" ? widgetType : undefined}
                    editSlideContent={editSlideContent}
                    path={fieldPath}
                    errors={errors}
                    documentCategories={documentCategories}
                    documentLanguage={documentLanguage}
                  />
                </Box>,
              );
            }

            if (child.enum) {
              const defaultValue = widgetType === "hero_image" ? HERO_DEFAULTS[key]
                : widgetType === "layout_slider" ? ({navigation:"standard", autoplay_seconds:0} as Record<string, string | number>)[key]
                : undefined;
              const selectedValue = record[key] ?? defaultValue;
              return wrap(
                <TextField
                  select
                  size="small"
                  label={label}
                  disabled={disabled}
                  value={child.enum.includes(selectedValue) ? String(selectedValue) : ""}
                  error={messages.length > 0}
                  helperText={messages.join(" ") || child.description || undefined}
                  onChange={(event) => {
                    if(event.target.value===""){
                      const next={...record};delete next[key];onChange(next);
                    }else update(child.enum!.find((item) => String(item) === event.target.value));
                  }}
                >
                  {defaultValue === undefined && !schema.required?.includes(key) ? (
                    <MenuItem value="">{widgetType === "layout_slider" && key === "height" ? "Follow first hero" : "Default"}</MenuItem>
                  ) : null}
                  {child.enum.map((option) => (
                    <MenuItem key={String(option)} value={String(option)}>{isDocumentWidget?(documentCopy[String(option) as keyof typeof documentCopy]??human(String(option))):child.enumLabels?.[String(option)]??human(String(option))}</MenuItem>
                  ))}
                </TextField>,
              );
            }

            if (child.type === "boolean") {
              // Match optional switches to the shared renderer when props are omitted.
              const defaultOn = ["enabled", "show_arrows", "show_cta", "show_images", "show_contact",
                "show_actions", "show_social", "show_bio", "open_first", "muted", "show_controls",
                "show_captions"].includes(key) || (key === "loop" && (widgetType === "video_showcase" ||
                  (stats && (record.design === "campuses" || record.design === "partners"))));
              const checked = Boolean(record[key] ?? defaultOn);
              if (stats) {
                return wrap(
                  <FormControlLabel
                    sx={{ m: 0, alignItems: "flex-start", gap: 1 }}
                    control={
                      <Switch
                        size="small"
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => update(event.target.checked)}
                        inputProps={{ "aria-label": label }}
                      />
                    }
                    label={
                      <Box>
                        <Typography variant="body2" fontWeight={600}>{label}</Typography>
                        {child.description ? (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {child.description}
                          </Typography>
                        ) : null}
                      </Box>
                    }
                  />,
                );
              }
              return wrap(
                <FormControlLabel
                  sx={{ m: 0, gap: 1 }}
                  control={
                    <Switch
                      size="small"
                      checked={checked}
                      disabled={disabled}
                      onChange={(event) => update(event.target.checked)}
                    />
                  }
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={600}>{label}</Typography>
                      {child.description ? <Typography variant="caption" color="text.secondary" display="block">{child.description}</Typography> : null}
                    </Box>
                  }
                />,
              );
            }

            if (child.pattern === UTC_INSTANT) {
              const stored = typeof record[key] === "string" ? record[key] as string : "";
              const utcText = stored ? `${stored.slice(0, 10)} ${stored.slice(11, 16)} UTC` : "";
              return wrap(
                <TextField
                  size="small"
                  type="datetime-local"
                  label={label}
                  value={utcToLocalInput(stored)}
                  disabled={disabled}
                  error={messages.length > 0}
                  helperText={messages.join(" ") || (utcText ? `Saved as ${utcText}. Pick the time in your own time zone.` : "Pick the date and time in your own time zone.")}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { "aria-label": label } }}
                  onChange={(event) => update(localInputToUtc(event.target.value))}
                />,
              );
            }

            if (key === "video_id" && child.pattern) {
              return wrap(
                <TextField
                  size="small"
                  label="Video ID"
                  value={String(record[key] ?? "")}
                  disabled={disabled}
                  error={messages.length > 0}
                  helperText={messages.join(" ") || "Paste the YouTube or Vimeo link, or just the video ID."}
                  slotProps={{ htmlInput: { maxLength: 2000, "aria-label": "Video ID" } }}
                  onChange={(event) => {
                    const video = videoFromInput(event.target.value);
                    const next: Record<string, unknown> = { ...record, video_id: video.id };
                    if (video.provider && schema.properties?.provider) next.provider = video.provider;
                    onChange(next);
                  }}
                />,
              );
            }

            // The Editor widget is the rich-text body. Edit it with the same editor used on standard Pages.
            if (key === "html" && widgetType === "editor") {
              return wrap(
                <RichTextEditor
                  value={String(record[key] ?? "")}
                  disabled={disabled}
                  onSave={() => undefined}
                  label="Editor content"
                  toolbarLabel="Editor formatting"
                  placeholder="Write the rich-text content here…"
                  onChange={(html) => update(html.trim() ? html : "<p><br></p>")}
                />,
              );
            }

            // html is the approved Editor rich-text prop; free CSS/script props are not in the registry.
            return wrap(
              <TextField
                size="small"
                label={label}
                value={String(record[key] ?? "")}
                disabled={disabled}
                multiline={key === "text" || key === "html" || key === "body" || key === "question"}
                minRows={key === "html" ? 3 : undefined}
                type={child.type === "integer" || child.type === "number" ? "number" : "text"}
                error={messages.length > 0}
                helperText={messages.join(" ") || child.description || FIELD_HINTS[key] || (statItem && key==="value" ? "Example: 45,000 or 97.50. Leave empty to show only the title and text." : key === "html" ? "Approved Editor HTML only. Scripts and CSS are not accepted outside this field." : undefined)}
                slotProps={{ htmlInput: { maxLength: child.maxLength, step: child.type === "number" ? "any" : undefined, min: child.minimum, max: child.maximum, "aria-label": label } }}
                onChange={(event) => update(
                  child.type === "integer" || child.type === "number"
                    ? event.target.value==="" ? undefined : Number(event.target.value)
                    : event.target.value,
                )}
              />,
            );
          })}
      </Box>
    );
  }

  if (schema.type === "array") {
    const items = (value ?? []) as Record<string, unknown>[];
    const maxItems = schema.maxItems ?? 50;
    const slider = widgetType === "layout_slider";
    const itemLabel = slider ? "slide" : prefix || "item";
    function chooseHero(index?: number) {
      chooseImage?.(asset => {
        const hero = newWidget("hero_image", asset);
        if (hero.type !== "hero_image") return;
        delete hero.props.height;
        const existing = index === undefined ? undefined : items[index];
        const children = existing?.children as Array<{props: { text?: string }}> | undefined;
        hero.props.title = children?.[0]?.props.text || "Slide title";
        const slide = { id: existing?.id ?? uid(), children: [hero] };
        onChange(existing ? items.map((item, i) => i === index ? slide : item) : [...items, slide]);
        editSlideContent?.(hero.id);
      });
    }
    return (
      <Box sx={{ display: "grid", gap: 2 }}>
        {confirmDialog}
        {items.map((item, index) => (
          <Paper key={String(item.id ?? index)} variant="outlined" sx={{ p: 1.5, minWidth: 0, display: "grid", gap: 1 }}>
            <Typography variant="caption" component="p">{slider ? "Slide" : prefix || "Item"} {index + 1}</Typography>
            <InspectorFields
              schema={schema.items!}
              featureMode={featureMode}
              value={item}
              onChange={(next) => onChange(items.map((old, i) => (i === index ? next : old)))}
              disabled={disabled}
              chooseImage={chooseImage}
              prefix={`${prefix} ${index + 1}`.trim()}
              path={`${path}[${index}]`}
              errors={errors}
              documentCategories={documentCategories}
              documentLanguage={documentLanguage}
            />
            {slider && Array.isArray(item.children) ? (
              <>
                {item.children.map((child: {id: string; type: string; props: {title?: string; text?: string}}) => (
                  <Button key={child.id} size="small" variant="outlined" disabled={disabled || !editSlideContent}
                    sx={{ justifyContent: "start", overflowWrap: "anywhere" }}
                    onClick={() => editSlideContent?.(child.id)}>
                    Edit {human(child.type)}: {String(child.props.title || child.props.text || "Content").slice(0, 44)}
                  </Button>
                ))}
                {item.children.length === 1 && item.children[0]?.type === "headline" &&
                  item.children[0].props.text === "Slide headline" && !item.children[0].style &&
                  <Button disabled={disabled || !chooseImage} onClick={() => chooseHero(index)}>Use a hero image</Button>}
              </>
            ) : "children" in item ? (
              <Typography variant="caption">Select nested content from the outline.</Typography>
            ) : null}
            <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
              <Button
                size="small"
                disabled={disabled || index === 0}
                aria-label={`Move ${itemLabel} ${index + 1} up`}
                onClick={() => {
                  const next = items.slice();
                  const [row] = next.splice(index, 1);
                  next.splice(index - 1, 0, row!);
                  onChange(next);
                }}
              >
                Move up
              </Button>
              <Button
                size="small"
                disabled={disabled || index === items.length - 1}
                aria-label={`Move ${itemLabel} ${index + 1} down`}
                onClick={() => {
                  const next = items.slice();
                  const [row] = next.splice(index, 1);
                  next.splice(index + 1, 0, row!);
                  onChange(next);
                }}
              >
                Move down
              </Button>
              <Button
                size="small"
                disabled={disabled || items.length >= maxItems || !schema.items?.properties?.id}
                aria-label={`Duplicate ${itemLabel} ${index + 1}`}
                onClick={() => {
                  const source = items[index] as Record<string, unknown>;
                  const copy = {
                    ...remapIds(source),
                    ...(schema.items?.properties?.name
                      ? { name: `${String(source.name ?? "Profile")} (copy)` }
                      : schema.items?.properties?.title
                        ? { title: `${String(source.title ?? "Item")} (copy)` }
                        : {}),
                  };
                  const next = items.slice();
                  next.splice(index + 1, 0, copy);
                  onChange(next);
                }}
              >
                Duplicate
              </Button>
              <Button
                color="error"
                size="small"
                disabled={disabled || (slider && items.length <= 1)}
                aria-label={`Remove ${itemLabel} ${index + 1}`}
                onClick={() => {
                  void confirm({
                    title: `Remove ${itemLabel} ${index + 1}?`,
                    description: `Remove ${itemLabel} ${index + 1} and its contents?`,
                    confirmLabel: "Remove",
                    confirmColor: "error",
                  }).then((accepted) => {
                    if (accepted) onChange(items.filter((_, i) => i !== index));
                  });
                }}
              >
                Remove
              </Button>
            </Box>
          </Paper>
        ))}
        {slider && <Button variant="outlined" disabled={disabled || !chooseImage || items.length >= maxItems}
          onClick={() => chooseHero()}>Add image slide</Button>}
        <Button
          size="small"
          disabled={disabled || items.length >= maxItems}
          onClick={() => {
            const item = initialValue(schema.items!) as Record<string, unknown>;
            if (schema.items?.properties?.suffix) Object.assign(item, featureMode === "statistics"
              ? { title: "New statistic", value: "0", enabled: true }
              : { title: "New item", text: "Add your content here", enabled: true, icon: "info" });
            if(schema.items?.properties?.name)Object.assign(item,{
              enabled:true,
              name:"New profile",
              title:"",
              department:"",
              bio:"",
              links:[],
              actions:[],
            });
            if (schema.items?.properties?.children) {
              item.children = [{ id: uid(), type: "headline", props: { text: "Slide headline", level: 2 } }];
            }
            onChange([...items, item]);
          }}
        >
          {slider ? "Add text slide" : schema.items?.properties?.suffix
            ? "Add item"
            : schema.items?.properties?.name
              ? "Add profile"
              : `Add ${prefix ? prefix.replace(/s$/i, "").toLowerCase() || "item" : "item"}`}
        </Button>
      </Box>
    );
  }

  return null;
}
