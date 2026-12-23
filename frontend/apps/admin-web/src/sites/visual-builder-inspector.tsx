"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { MediaPickerResult } from "@/sites/media-picker";
import { documentsCopy } from "@uog/types";
import { useConfirmDialog } from "@uog/ui";
import {
  SAFE_LINK_MESSAGE,
  fieldMessages,
  initialValue,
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
      "label_color",
    ],
    modes: ["showcase"],
  },
  {
    title: "Appearance",
    keys: [
      "background_color",
      "gradient_end",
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
    if (display !== "carousel") for (const key of CAROUSEL_KEYS) allowed.delete(key);
    // Media is selected per card. Mixed grids need both groups of controls.
    if (design !== "horizontal") allowed.delete("reverse");
  }
  const ordered: string[] = [];
  for (const group of FEATURES_GROUPS) {
    if (group.modes && !group.modes.includes(mode)) continue;
    for (const key of group.keys) {
      if (allowed.has(key)) ordered.push(key);
    }
  }
  for (const key of keys) {
    if (allowed.has(key) && !ordered.includes(key)) ordered.push(key);
  }
  return ordered;
}

function featuresGroupTitle(key: string, presentation: unknown): string | null {
  const mode = featuresMode(presentation);
  for (const group of FEATURES_GROUPS) {
    if (group.modes && !group.modes.includes(mode)) continue;
    if (group.keys[0] === key) return group.title;
  }
  return null;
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
const SWATCH_COLOURS: Record<string, string> = {none:"transparent",auto:"transparent",inherit:"transparent",default:"transparent",light:"#ffffff",paper:"#ffffff",white:"#ffffff",brand:"#0A74FB",blue:"#0A74FB",dark:"#172536",navy:"#173B1B",inverse:"#ffffff",muted:"#64748b",mist:"#edf3f7",gold:"#f8edce",brand_gradient:"linear-gradient(135deg,#0A74FB,#173B1B)",blue_gradient:"linear-gradient(135deg,#0A74FB,#38bdf8)",dark_gradient:"linear-gradient(135deg,#173B1B,#111827)",navy_gradient:"linear-gradient(135deg,#173B1B,#0A74FB)"};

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
}: InspectorFieldsProps) {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  if (schema.type === "object") {
    const record = (value ?? {}) as Record<string, unknown>;
    const stats = !!schema.properties?.number_size;
    const statItem = !!schema.properties?.value && !!schema.properties?.suffix;
    const propertyEntries = Object.entries(schema.properties ?? {}).filter(
      ([key]) => key !== "id" && key !== "children",
    );
    const orderedKeys = stats
      ? featuresFieldOrder(
          propertyEntries.map(([key]) => key),
          record,
        )
      : propertyEntries
          .map(([key]) => key)
          .sort((a, b) => Number(a === "items") - Number(b === "items"));
    const propertyMap = Object.fromEntries(propertyEntries);
    return (
      <Box sx={{ display: "grid", gap: 2 }}>
        {orderedKeys.map((key) => {
            const child = propertyMap[key]!;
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
            const label = prefix
              ? `${prefix} ${itemLabel??human(key)}`
              : isDocumentWidget
                ? (documentLabels[key]??human(key))
                : stats
                  ? (statsLabels[key]??human(key))
                  : key==="width_percent" ? "Width (% of container)" : key==="overlap" ? "Overlap above (px)" : human(key);
            const fieldPath = path ? `${path}.${key}` : key;
            const messages = fieldMessages(errors, fieldPath);
            const update = (next: unknown) => {
              const changed={...record,[key]:next};
              if ((next==="" || next===undefined) && !schema.required?.includes(key)) delete changed[key];
              onChange(changed);
            };
            const groupTitle = stats ? featuresGroupTitle(key, record.presentation) : null;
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
                    {record[key] ? `Image selected (#${String(record[key])})` : "No image selected."}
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
                    {stats ? "Choose background image" : "Choose ready image"}
                  </Button>
                  <Typography variant="caption" color="text.secondary">
                    {child.description || "Choose an image from this Site's Media Library. Other fields stay unchanged."}
                  </Typography>
                  {(statItem || schema.properties?.poster_url) && record[key] ? <Button disabled={disabled} onClick={()=>{
                    const next={...record};
                    delete next.asset_id;
                    delete next.alt;
                    onChange(next);
                  }}>{statItem ? "Remove card image" : "Remove poster image"}</Button> : null}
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
                  onChange={event=>update(typeof event.target.value==="string"?event.target.value.split(","):event.target.value as unknown as string[])}>
                  {documentCategories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}
                </TextField>);
                return wrap(<TextField size="small" label={label} value={Array.isArray(record[key]) ? (record[key] as string[]).join(", ") : ""}
                  disabled={disabled} multiline minRows={2} helperText={messages.join(" ")||"Enter values separated by commas."}
                  error={messages.length>0} onChange={event=>update(event.target.value.split(",").map(value=>value.trim()).filter(Boolean))}/>);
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
                    prefix={stats ? "Statistic" : label}
                    path={fieldPath}
                    errors={errors}
                    documentCategories={documentCategories}
                    documentLanguage={documentLanguage}
                  />
                </Box>,
              );
            }

            if (child.enum) {
              return wrap(
                <TextField
                  select
                  size="small"
                  label={label}
                  disabled={disabled}
                  value={child.enum.includes(record[key]) ? String(record[key]) : ""}
                  error={messages.length > 0}
                  helperText={messages.join(" ") || child.description || undefined}
                  onChange={(event) => {
                    if(event.target.value===""){
                      const next={...record};delete next[key];onChange(next);
                    }else update(child.enum!.find((item) => String(item) === event.target.value));
                  }}
                >
                  {!schema.required?.includes(key)?<MenuItem value="">Default</MenuItem>:null}
                  {child.enum.map((option) => (
                    <MenuItem key={String(option)} value={String(option)}>{isDocumentWidget?(documentCopy[String(option) as keyof typeof documentCopy]??human(String(option))):child.enumLabels?.[String(option)]??human(String(option))}</MenuItem>
                  ))}
                </TextField>,
              );
            }

            if (child.type === "boolean") {
              if (stats) {
                return wrap(
                  <FormControlLabel
                    sx={{ m: 0, alignItems: "flex-start", gap: 1 }}
                    control={
                      <Switch
                        size="small"
                        checked={Boolean(record[key])}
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
                <Button
                  size="small"
                  aria-pressed={Boolean(record[key])}
                  disabled={disabled}
                  onClick={() => update(!record[key])}
                >
                  {label}: {record[key] ? "On" : "Off"}
                </Button>,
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
                helperText={messages.join(" ") || child.description || (statItem && key==="value" ? "Example: 45,000 or 97.50. Leave empty to show only the title and text." : key === "html" ? "Approved Editor HTML only. Scripts and CSS are not accepted outside this field." : undefined)}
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
    return (
      <Box sx={{ display: "grid", gap: 2 }}>
        {confirmDialog}
        {items.map((item, index) => (
          <Paper key={String(item.id ?? index)} variant="outlined" sx={{ p: 1.5, minWidth: 0, display: "grid", gap: 1 }}>
            <Typography variant="caption" component="p">{prefix || "Item"} {index + 1}</Typography>
            <InspectorFields
              schema={schema.items!}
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
            {"children" in item ? (
              <Typography variant="caption">Select nested content from the outline.</Typography>
            ) : null}
            <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
              <Button
                size="small"
                disabled={disabled || index === 0}
                aria-label={`Move ${prefix || "item"} ${index + 1} up`}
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
                aria-label={`Move ${prefix || "item"} ${index + 1} down`}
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
                aria-label={`Duplicate ${prefix || "item"} ${index + 1}`}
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
                disabled={disabled}
                aria-label={`Remove ${prefix || "item"} ${index + 1}`}
                onClick={() => {
                  void confirm({
                    title: `Remove ${prefix || "item"} ${index + 1}?`,
                    description: `Remove ${prefix || "item"} ${index + 1} and its contents?`,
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
        <Button
          size="small"
          disabled={disabled || items.length >= maxItems}
          onClick={() => {
            const item = initialValue(schema.items!) as Record<string, unknown>;
            if(schema.items?.properties?.suffix)Object.assign(item,{title:"New item",text:"Add your content here",value:"",prefix:"",suffix:"",label:"Read More",href:"/",enabled:true,icon:"info"});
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
          {schema.items?.properties?.suffix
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
