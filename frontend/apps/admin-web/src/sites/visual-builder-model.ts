import { layoutSchema, widgetRegistry, validateVisualLayout } from "@uog/types";
import type { VisualLayout, WidgetNode, WidgetType, LayoutSection, LayoutColumn } from "@uog/types";

export interface PropertySchema {
  description?:string; enumLabels?:Record<string,string>;
  type?: string; const?: unknown; enum?: unknown[]; properties?: Record<string, PropertySchema>;
  required?: string[]; items?: PropertySchema; oneOf?: PropertySchema[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number;
  minItems?: number; maxItems?: number; pattern?: string;
}
const leaves = (layoutSchema.properties.rows.items.properties.columns.items.properties.children.items.oneOf as unknown) as PropertySchema[];
export const registry = widgetRegistry.map(entry => ({
  ...entry,
  type: entry.type as WidgetType,
  // Authoring label — type remains `features` for backward compatibility.
  label:
    entry.type === "features" ? "Feature / Content Showcase"
    : entry.type === "people" ? "Profile / People"
    : entry.label,
}));
export const categories: {label:string; shortLabel:string; types:WidgetType[]}[] = [
  {label:"Media & sliders",shortLabel:"MEDIA",types:["hero_image","image_slider","image_grid","layout_slider","simple_masonry","anything_carousel","lottie_player","video_player","video_showcase","image"]},
  {label:"Interactive",shortLabel:"INTERACTIVE",types:["button","button_grid","contact_form","tabs","collapsible","faq","call_to_action"]},
  {label:"Content",shortLabel:"CONTENT",types:["headline","editor","shape","people","blog","recent_posts","post_carousel","testimonials","author_box","features"]},
  {label:"Information",shortLabel:"INFORMATION",types:["taxonomy","icon","price_table","google_maps","social_media_buttons"]},
  {label:"Page & navigation",shortLabel:"PAGE NAV",types:["page_title","breadcrumbs"]},
  {label:"Dynamic content",shortLabel:"DYNAMIC",types:["loop_grid","loop_carousel","taxonomy_filter","post_title","post_excerpt","featured_image","document_list"]},
  {label:"Page utilities",shortLabel:"PAGE",types:["alert","table_of_contents","menu_anchor","countdown"]},
];
export const uid = () => crypto.randomUUID();
/**
 * Site branding and menus belong to the global header, never to page content.
 * The renderer keeps supporting these nodes so published legacy layouts do not
 * lose content, but the palette no longer offers them.
 */
export const LEGACY_CHROME_TYPES = ["site_logo","site_title","menu"] as const;
const isLegacyChromeType = (type:string) => (LEGACY_CHROME_TYPES as readonly string[]).includes(type);
/** The only registry both palette surfaces may offer; legacy chrome stays renderable. */
export const paletteRegistry = registry.filter(entry=>!isLegacyChromeType(entry.type) && entry.type !== "accordion");

// Upgrade only the editable copy. Published snapshots and history stay untouched.
export function upgradeAccordions(layout:VisualLayout):VisualLayout {
  return {...layout, rows:layout.rows.map(row=>({...row,columns:row.columns.map(column=>({
    ...column, children:column.children.map((node):WidgetNode=>node.type==="accordion"
      ? {...node,type:"collapsible",props:{...node.props,open_first:true,expand_mode:"multiple"}}
      : node),
  }))}))};
}
/** Chrome widgets already stored in a layout; the builder warns instead of rewriting. */
export function chromeWidgetsIn(layout:VisualLayout):{id:string;type:string;label:string}[] {
  return outline(layout).filter(entry=>entry.kind==="widget" && isLegacyChromeType((entry.node as WidgetNode).type))
    .map(entry=>({id:entry.id,type:(entry.node as WidgetNode).type,label:entry.label}));
}
export const labelFor = (type:string) => registry.find(entry=>entry.type===type)?.label ?? type;
export const schemaFor = (type:WidgetType) => {
  const schema=leaves.find(schema=>schema.properties?.type?.const===type)!.properties!.props!;
  // Restrict authoring choices without invalidating legacy stored animation codes.
  if(type==="simple_masonry")return {...schema,properties:{items:schema.properties!.items!}};
  const descriptions:Record<string,string>={cards_label:"Optional section label above information cards. Cards appear over the image and stack on mobile.",height:"One consistent slide height for every image. Images crop to fill; long text remains scrollable.",navigation:"Choose clean arrows and dots, overlaid controls, or image thumbnails.",autoplay_seconds:"Automatic rotation pauses on hover, keyboard focus and hidden tabs; reduced motion turns it off. A pause control is available on keyboard focus.",curve_border:"Curved image edge accent. Applies to split heroes with a curve mask.",curve_border_width:"Accent width in pixels.",heading_level:"Choose H1 to H4. Use one H1 per page.",heading_size:"Visual size independent of semantic heading level.",heading_color:"Approved heading colour; check contrast against your panel tone.",heading_weight:"Heading emphasis.",heading_case:"Normal or uppercase heading.",text_align:"Alignment of heading, body and actions.",body_size:"Paragraph text size.",pattern:"Approved decorative pattern behind the hero text; no uploaded CSS or scripts.",panel_tone:"Background and accessible text colors for the text/action panel.",media_ratio:"Image share of the split hero width. Mobile always stacks image and text.",display:"Grid keeps a static list. Slider adds a horizontal, swipeable card track.",columns:"Visible cards across on desktop. Narrow screens reduce the column count.",image_hover:"Zoom stays inside the image frame and respects reduced-motion preferences.",image_animation:"Motion for the hero image. Zoom in/out loops slowly; Hover zooms when the pointer moves over the image. Reduced motion turns animation off.",mask:"Shape of the hero image edge.",layout:"How image and text are arranged.",image_position:"Focal point used when the image is cropped.",design:"Ready-made hero looks for sliders: rounded, oval, circle, diagonal, and dark circle panels. Custom keeps the layout, mask and inset below.",media_inset:"Padding around shaped images so circle, oval and rounded photos sit inside the panel."};
  if(["hero_image","layout_slider","anything_carousel","loop_grid","blog","recent_posts"].includes(type)){
    const next={...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).map(([key,value])=>[key,{...value,description:descriptions[key],...(key==="autoplay_seconds"?{enumLabels:{0:"Off",5:"Every 5 seconds",8:"Every 8 seconds",10:"Every 10 seconds"}}:{}),...(key==="media_ratio"?{enumLabels:{40:"40% image / 60% text",50:"Equal image and text",60:"60% image / 40% text"}}:{}),...(key==="image_animation"?{enumLabels:{none:"None",zoom_in:"Zoom in",zoom_out:"Zoom out",hover:"Hover zoom"}}:{}),...(key==="design"?{enumLabels:{custom:"Custom",classic:"Classic split",rounded_panel:"Rounded panel",oval_panel:"Oval panel",circle_panel:"Circle panel",diagonal_panel:"Diagonal panel",circle_dark:"Circle on dark",rounded_dark:"Rounded on dark",overlay_circle:"Circle overlay"}}:{}),...(key==="mask"?{enumLabels:{none:"Square",curve:"Curve",rounded:"Rounded",soft:"Soft rounded",circle:"Circle",oval:"Oval",diagonal:"Diagonal"}}:{}),...(key==="media_inset"?{enumLabels:{none:"None",sm:"Small",md:"Medium",lg:"Large"}}:{})}]))};
    if (type === "hero_image") {
      const labels: Record<string, Record<string, string>> = {
        heading_level: {1:"H1", 2:"H2", 3:"H3", 4:"H4"},
        heading_size: {sm:"Small", md:"Medium", lg:"Large", xl:"Extra large", display:"Display"},
        body_size: {sm:"Small", md:"Medium", lg:"Large"},
        layout: {stacked:"Image above text", split:"Image left", split_reverse:"Image right", overlay:"Text over image"},
        curve_border_width: {4:"4 px", 8:"8 px", 12:"12 px"},
      };
      for (const [key, options] of Object.entries(labels)) {
        const field = next.properties[key];
        if (field) Object.assign(field, {enumLabels: options});
      }
    }
    if (type === "layout_slider" && next.properties.navigation) {
      Object.assign(next.properties.navigation, {enumLabels: {standard:"Below slides", overlay:"Over image", thumbnails:"Image thumbnails"}});
    }
    if(type==="hero_image" && next.properties?.items?.items?.properties){
      const itemProps=next.properties.items.items.properties;
      next.properties.items={
        ...next.properties.items,
        description:descriptions.items??"Up to two information cards that open over the hero.",
        items:{
          ...next.properties.items.items,
          properties:{
            ...itemProps,
            chip_icon:{
              ...itemProps.chip_icon,
              description:"Icon shown on the closed card chip.",
              enumLabels:{
                plus:"Plus",
                school:"School",
                book:"Book",
                calendar:"Calendar",
                location:"Location",
                people:"People",
                music:"Music",
                sports:"Sports",
                arts:"Arts",
                research:"Research",
                building:"Building",
                globe:"Globe",
                info:"Info",
              },
            },
            chip_style:{
              ...itemProps.chip_style,
              description:"Closed chip shows an icon only, or icon with the card title.",
              enumLabels:{icon:"Icon only",icon_title:"Icon and title"},
            },
          },
        },
      };
    }
    return next;
  }
  if(type==="shape")return {...schema,properties:{
    ...schema.properties,
    kind:{...schema.properties!.kind,enumLabels:{line:"Underline",bar:"Bar",rule:"Full rule",circle:"Circle",square:"Square",spacer:"Vertical spacer"},description:"Choose an underline for headings, a thicker bar, a full-width rule, or a small mark."},
    width:{...schema.properties!.width,enumLabels:{xs:"Extra short",sm:"Short",md:"Medium",lg:"Wide",full:"Full width"},description:"How long the line or mark is relative to the column."},
    thickness:{...schema.properties!.thickness,enumLabels:{thin:"Thin",regular:"Regular",thick:"Thick",heavy:"Heavy"},description:"Line weight. Circle and square use width for size instead."},
    color:{...schema.properties!.color,description:"Theme accent (gold), brand, or any custom colour."},
  }};
  if(type==="people"){
    const labels:Record<string,Record<string,string>>={
      layout:{horizontal:"Horizontal profile",vertical:"Vertical cards",circular:"Circular portrait",compact:"Compact directory",featured:"Featured profile"},
      display:{grid:"Standard grid",list:"Horizontal list",carousel:"Carousel / slider"},
      image_shape:{square:"Square",spacer:"Vertical spacer",rounded:"Rounded",circle:"Circle"},
      image_ratio:{"1:1":"1:1", "3:4":"3:4", "4:3":"4:3", "16:9":"16:9", original:"Original"},
      image_fit:{cover:"Cover",contain:"Contain"},
      image_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large"},
      image_frame:{none:"No frame",line:"Thin line",classic:"Classic frame",double:"Double frame",shadow:"Soft shadow",gold:"Gold frame",offset:"Offset frame"},
      preset:{light:"Light",mist:"Mist",navy:"Navy",forest:"Forest",gold:"Gold",dark:"Dark",none:"No background"},
      background_color:{transparent:"Transparent"},
      align:{start:"Left",center:"Center",end:"Right"},
      photo_gap:{"0":"None","8":"8 px","12":"12 px","16":"16 px","24":"24 px","32":"32 px","48":"48 px"},
      width:{full:"Full width",content:"Content width"},
      detail_mode:{none:"Listing only",link:"Link to URL",modal:"Biography popup"},
      card_shadow:{none:"None",sm:"Soft",md:"Medium"},
    };
    const help:Record<string,string>={
      heading:"Optional section heading above the profiles.",
      subtitle:"Optional supporting text under the heading.",
      layout:"Visual design for each profile card.",
      display:"Arrange profiles as a grid, list, or carousel.",
      align:"Align the profile photo and the other details to the left, centre or right.",
      gap:"Space between profile cards.",
      photo_gap:"Space between the profile photo and the name, contact details and links.",
      width:"Full width uses the section. Content width keeps the profiles in a narrower column.",
      columns:"Equal-width columns on desktop.",
      tablet_columns:"Columns on tablet widths.",
      mobile_columns:"Columns on small screens.",
      carousel_desktop:"Visible profiles per row on desktop when Carousel is selected.",
      carousel_tablet:"Visible profiles per row on tablet.",
      carousel_mobile:"Visible profiles per row on mobile.",
      autoplay_seconds:"Automatic carousel advance. Off respects reduced motion.",
      show_images:"Show or hide profile photographs.",
      image_frame:"Decorative frame around each profile photograph.",
      show_bio:"Show or hide short biographies.",
      show_contact:"Show or hide contact details when filled in.",
      show_social:"Show or hide social and professional links.",
      show_actions:"Show or hide profile action buttons.",
      social_labels:"Show text labels beside social icons.",
      detail_mode:"Optional full biography link or popup.",
      search:"Show a search field above the profiles.",
      initial_count:"Show this many profiles first, then Load more. 0 shows all.",
      items:"Add, reorder and edit people. Disable a profile to hide it without deleting.",
      reverse:"Swap image and content sides for horizontal and featured layouts.",
      preset:"No background keeps the profile transparent. Other presets paint a section colour.",
      background_color:"Choose Transparent for no fill, or pick a colour. Leave unset to use the appearance preset.",
    };
    return {...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).map(([key,value])=>[key,{
      ...value,
      description:help[key],
      ...(labels[key]?{enumLabels:labels[key]}:{}),
    }]))};
  }
  if(type==="features"){
    // Keep inspector tokens aligned with layout-v1 even if a stale bundle
    // briefly lags behind schema JSON (partners / campuses focus designs).
    const designEnum=["icon","image","horizontal","vertical","minimal","strip","partners","campuses"] as const;
    const labels:Record<string,Record<string,string>>={
      presentation:{showcase:"Feature showcase",plain:"Plain cards (legacy)",statistics:"Statistics / Numbers"},
      design:{strip:"Quick links strip",icon:"Icon features",image:"Image cards",horizontal:"Horizontal cards",vertical:"Vertical cards",minimal:"Minimal list",partners:"Featured partners focus",campuses:"Campus coverflow focus"},
      display:{grid:"Grid",list:"List",carousel:"Carousel"},
      preset:{light:"Light",mist:"Mist",forest:"Forest",navy:"Navy",gold:"Gold",dark:"Dark"},
      heading_align:{left:"Left",center:"Center",right:"Right"},
      heading_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large"},
      subtitle_size:{sm:"Small",md:"Medium",lg:"Large"},
      underline_color:{gold:"Gold",brand:"Brand",dark:"Dark",white:"White"},
      underline_width:{xs:"Extra short",sm:"Short",md:"Medium",lg:"Wide"},
      underline_thickness:{thin:"Thin",regular:"Regular",thick:"Thick"},
      alignment:{vertical:"Stacked (vertical)",horizontal:"Inline (horizontal)"},
      pattern:{none:"None",dots:"Dots",diagonal:"Diagonal",grid:"Grid"},
      easing:{"ease-out":"Ease out",linear:"Linear","ease-in-out":"Ease in-out"},
      columns:{"1":"1 column","2":"2 columns","3":"3 columns","4":"4 columns","5":"5 columns","6":"6 columns"},
      tablet_columns:{"1":"1 column","2":"2 columns","3":"3 columns","4":"4 columns"},
      mobile_columns:{"1":"1 column","2":"2 columns"},
      carousel_desktop:{"2":"2 visible","3":"3 visible","4":"4 visible","5":"5 visible","6":"6 visible"},
      carousel_tablet:{"1":"1 visible","2":"2 visible","3":"3 visible"},
      carousel_mobile:{"1":"1 visible","2":"2 visible"},
      autoplay_seconds:{"0":"Off","3":"Every 3 seconds","5":"Every 5 seconds","8":"Every 8 seconds","10":"Every 10 seconds"},
      icon_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large"},
      icon_background_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large"},
      icon_shape:{none:"No background",circle:"Circle",rounded:"Rounded square"},
      image_ratio:{"1:1":"1:1","4:3":"4:3","3:4":"3:4","16:9":"16:9",original:"Original"},
      image_shape:{rectangle:"Rectangle",rounded:"Rounded",circle:"Circle"},
      image_fit:{cover:"Cover",contain:"Contain"},
      image_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large"},
      image_hover:{none:"None",zoom:"Zoom on hover"},
      card_shadow:{none:"None",sm:"Soft",md:"Medium"},
      cta_style:{text:"Text link",outline:"Outlined button",solid:"Solid button"},
      title_size:{sm:"Small",md:"Medium",lg:"Large"},
      body_size:{sm:"Small",md:"Medium",lg:"Large"},
      icon:{school:"School",book:"Book",calendar:"Calendar",location:"Location",mail:"Mail",phone:"Phone",check:"Check",info:"Info",people:"People",research:"Research",building:"Building",globe:"Globe",music:"Music",sports:"Sports",arts:"Arts"},
    };
    const help:Record<string,string>={
      presentation:"Feature showcase for icon/image cards. Statistics / Numbers for animated metrics.",
      design:"Choose a layout. Campus coverflow fans portrait campus cards with an active caption. Partners focus uses circular logos with a larger centre item. For a compact overlay strip, use zero section padding and a small gap.",
      display:"Grid, stacked list, or horizontal carousel. Campus coverflow and partners focus manage their own carousels; display is ignored for those designs.",
      heading:"Section title shown above the cards.",
      subtitle:"Supporting text under the title.",
      intro:"Optional short introductory sentence.",
      heading_align:"Alignment of the section header.",
      underline:"Optional decorative line under the section title (off unless enabled).",
      underline_color:"Underline colour. Gold matches brand accents.",
      header_gap:"Space between title, underline and subtitle.",
      section_label:"Optional section-level link label (for example View all).",
      section_href:"Destination for the section-level link.",
      preset:"University-ready colour themes. Custom colours override the preset when set.",
      columns:"Equal-width columns on desktop (about 1280px and wider).",
      tablet_columns:"Columns between 768px and 1279px.",
      mobile_columns:"Columns below 768px.",
      carousel_desktop:"Visible cards on desktop in carousel mode.",
      carousel_tablet:"Visible cards on tablet in carousel mode.",
      carousel_mobile:"Visible cards on mobile in carousel mode.",
      autoplay_seconds:"Carousel autoplay. Pauses on hover, keyboard focus and hidden tabs.",
      loop:"When the carousel reaches the end, continue from the start.",
      show_arrows:"Previous and next controls for the carousel.",
      show_dots:"Page dots under the carousel.",
      alignment:"Statistics only: stack icon and number or place them side by side.",
      dividers:"Subtle separators between cards or statistics.",
      reverse:"Horizontal design: place media on the right.",
      search:"Show a search field above the cards (off by default).",
      category_filter:"Filter chips from item categories (off by default).",
      initial_count:"Show this many items first, then Load more. 0 shows all.",
      spacing:"Gap between cards or statistic columns.",
      padding:"Inner padding around the section.",
      icon_border:"Outline around circular or rounded icon badges.",
      background_color:"Solid section background. Leave unset to use the preset.",
      gradient_end:"Optional second colour for a gentle gradient.",
      asset_id:"Optional section background image from the Site media library.",
      pattern:"Light decorative texture over the background.",
      overlay_color:"Colour washed over a background image.",
      overlay_opacity:"Overlay strength from 0 (clear) to 100 (solid).",
      label_color:"Colour for card titles.",
      number_color:"Statistics only: colour for the metric value.",
      number_size:"Statistics only: maximum number size.",
      number_weight:"Statistics only: emphasis of the metric value.",
      radius:"Rounded corners for the section.",
      animate:"Statistics only: count from zero when the section scrolls into view.",
      duration_ms:"Statistics only: how long the count-up takes (200–5000 ms).",
      easing:"Statistics only: motion curve for the count-up.",
      replay:"Statistics only: animate again when the section re-enters the viewport.",
      icon_size:"Glyph size inside icon badges.",
      icon_color:"Icon glyph colour.",
      icon_background:"Circular or rounded icon badge colour.",
      icon_shape:"Icon badge shape.",
      icon_background_size:"Overall badge size.",
      image_ratio:"Crop ratio for card images.",
      image_shape:"Image corner treatment.",
      image_fit:"How images fill their frame.",
      image_size:"Image height scale.",
      image_hover:"Subtle zoom when the pointer moves over an image.",
      card_background:"Card surface colour.",
      card_radius:"Card corner radius.",
      card_shadow:"Card elevation.",
      card_padding:"Inner padding on each card.",
      cta_style:"Style for Read more / CTA buttons.",
      show_cta:"Show CTA buttons when an item has a label and link.",
      title_size:"Card title size.",
      title_weight:"Card title weight.",
      body_size:"Card description size.",
    };
    const next={...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).map(([key,value])=>{
      const enriched={
        ...value,
        description:help[key] ?? (key==="design"
          ? "Choose a layout. Campus coverflow fans portrait campus cards; partners focus uses circular logos with a larger centre item."
          : undefined),
        ...(labels[key]?{enumLabels:labels[key]}:{}),
        ...(key==="design"?{enum:[...designEnum]}:{}),
      };
      if(key==="items" && value.items?.properties){
        enriched.items={
          ...value.items,
          properties:Object.fromEntries(Object.entries(value.items.properties).map(([itemKey,itemValue])=>[itemKey,{
            ...itemValue,
            description:({
              title:"Card or statistic title.",
              text:"Short description.",
              value:"Statistic value (Statistics mode).",
              prefix:"Optional prefix before the statistic value.",
              suffix:"Optional suffix after the statistic value.",
              icon:"Icon from the approved library.",
              href:"Destination URL for the card or CTA.",
              label:"CTA button label (for example Read More).",
              asset_id:"Optional card image from the Site media library.",
              alt:"Image alternative text.",
              category:"Optional small category label.",
              enabled:"Hide this item without deleting it.",
              new_tab:"Open the link in a new browser tab.",
            } as Record<string,string>)[itemKey],
            ...(itemKey==="icon"&&labels.icon?{enumLabels:labels.icon}:{}),
          }])),
        };
      }
      return [key,enriched];
    }))};
    return next;
  }
  if(type==="video_showcase"){
    const labels:Record<string,Record<string,string>>={
      provider:{youtube:"YouTube",vimeo:"Vimeo"},
      text_position:{bottom_left:"Bottom left",bottom_center:"Bottom centre",center:"Centre",bottom_right:"Bottom right"},
      height:{compact:"Compact",medium:"Medium",tall:"Tall",cinematic:"Cinematic",screen:"Near full screen"},
      title_size:{sm:"Small",md:"Medium",lg:"Large",xl:"Extra large",display:"Display"},
      radius:{none:"None",sm:"Small",md:"Medium",lg:"Large"},
    };
    const help:Record<string,string>={
      provider:"Fallback host when you enter an id only. Full YouTube/Vimeo links set the host automatically.",
      video_id:"Paste a YouTube or Vimeo link (watch, share, or embed) or just the video id — no media upload required.",
      title:"Large overlay title shown over the footage.",
      subtitle:"Optional supporting line under the title.",
      href:"Optional link when visitors click the title.",
      asset_id:"Optional poster from the Site media library (shown before play).",
      poster_url:"Optional external https poster image URL when the image is not in Site media.",
      alt:"Alternative text for the poster image.",
      autoplay:"Start playing automatically when the page loads (respects reduced motion).",
      muted:"Mute audio. Required for most browsers when autoplay is on.",
      loop:"Replay the clip continuously.",
      show_controls:"Show player controls. Visitors can always stop playback.",
      show_captions:"Request captions when playback begins, where available.",
      overlay_opacity:"Darken the footage so overlay text stays readable (0–90).",
      overlay_color:"Overlay wash colour.",
      text_position:"Where the title and play control sit on the frame.",
      height:"Vertical size of the showcase.",
      title_size:"Overlay title size.",
      title_weight:"Overlay title weight.",
      radius:"Corner rounding for the frame.",
      play_label:"Accessible name for the play control.",
    };
    return {...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).map(([key,value])=>[key,{
      ...value,
      description:help[key],
      ...(key==="video_id"?{maxLength:2000}:{}),
      ...(labels[key]?{enumLabels:labels[key]}:{}),
    }]))};
  }
  if(type==="collapsible"||type==="faq"){
    const faq=type==="faq";
    const labels:Record<string,Record<string,string>>={
      expand_mode:{single:"One panel open",multiple:"Multiple panels open"},
      icon_position:{left:"Icon left",right:"Icon right"},
      icon_style:{chevron:"Chevron",plus:"Plus / minus",caret:"Caret"},
      title_size:{sm:"Small",md:"Medium",lg:"Large"},
      body_size:{sm:"Small",md:"Medium",lg:"Large"},
      border_style:{none:"None",divider:"Underline dividers",boxed:"Boxed rows",card:"Elevated cards"},
      preset:{light:"Light",mist:"Mist",navy:"Navy",forest:"Forest",gold:"Gold",dark:"Dark"},
      columns:{"1":"1 column","2":"2 columns"},
    };
    const help:Record<string,string>={
      heading:faq?"Optional FAQ section title.":"Optional section title above the panels.",
      subtitle:"Supporting text under the title.",
      expand_mode:"Allow one open panel at a time, or several at once.",
      open_first:"Open the first item when the section loads.",
      icon_position:"Where the expand/collapse icon appears on each row.",
      icon_style:"Chevron, plus/minus, or caret indicator.",
      title_size:faq?"Question text size.":"Panel title size.",
      title_weight:"Title emphasis.",
      body_size:faq?"Answer text size.":"Panel body text size.",
      border_style:"Visual separation between items.",
      gap:"Space between panels.",
      padding:"Inner padding for each panel.",
      radius:"Corner radius for boxed and card styles.",
      preset:"Ready-made colour theme. Custom colours override when set.",
      background_color:"Section background colour.",
      title_color:"Title / question colour.",
      body_color:"Body / answer colour.",
      border_color:"Divider or panel border colour.",
      icon_color:"Expand/collapse icon colour.",
      columns:"FAQ layout columns on desktop.",
      search:faq?"Show a search field above the questions.":"Show a search field above the panels.",
      category_filter:"Show category chips when items have categories.",
      items:faq?"Add questions and answers. Categories are optional.":"Add collapsible panels. Mark Default open to expand a panel by default.",
    };
    return {...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).map(([key,value])=>{
      const enriched={
        ...value,
        description:help[key],
        ...(labels[key]?{enumLabels:labels[key]}:{}),
      };
      if(key==="items" && value.items?.properties){
        enriched.items={
          ...value.items,
          properties:Object.fromEntries(Object.entries(value.items.properties).map(([itemKey,itemValue])=>[itemKey,{
            ...itemValue,
            description:({
              title:faq?"Question":"Panel title",
              text:faq?"Answer":"Panel content",
              item_icon:"Optional decorative icon beside the panel title.",
              default_open:"In single mode the first marked item takes priority over Open first.",
              category:"Optional category for filtering.",
            } as Record<string,string>)[itemKey],
          }])),
        };
      }
      return [key,enriched];
    }))};
  }
  return type==="lottie_player"?{...schema,properties:{...schema.properties,animation_code:{...schema.properties!.animation_code,enum:["campus","research","community","item-example","example"]}}}:schema;
};
const CONTENT_WIDTH_LABELS={compact:"Compact · 960px",standard:"Standard · 1120px",wide:"Wide · 1280px",extra_wide:"Extra Wide · 1440px",full:"Full Width · 100%"};
const CONTENT_WIDTH_CHOICES=["compact","standard","wide","extra_wide","full"];
export const presentationSchema = {
  ...(layoutSchema.properties.rows.items.properties.style as PropertySchema),
  properties:Object.fromEntries(Object.entries((layoutSchema.properties.rows.items.properties.style as PropertySchema).properties??{}).map(([key,value])=>[key,key==="width_percent"?{...value,description:"10 to 100% of the parent, centred. Mobile uses full width. Content width sets the maximum."}:key==="overlap"?{...value,description:"Lift over the previous widget or section by 0 to 200 px. Disabled below 768 px. Keep slider controls visible."}:key==="content_width"?{...value,enum:CONTENT_WIDTH_CHOICES,enumLabels:CONTENT_WIDTH_LABELS,description:"Optional max width for this section. Leave default to follow the Page content width."}:value])),
} as PropertySchema;
export const emptyLayout = ():VisualLayout => ({schema_version:1,rows:[]});

/** Matches the layout contract safe-link pattern (site path, http(s), mailto). */
export const SAFE_LINK_PATTERN = /^(?:#[a-z][a-z0-9-]{0,63}|\/(?!\/)[^\s\\]*|https?:\/\/[^/\s\\?#]+[^\s\\]*|mailto:[^\s\\]+)$/u;
export const SAFE_LINK_MESSAGE = "Use a site path (/about), http(s) URL or mailto link. javascript: and other unsafe destinations are not allowed.";
export function isSafeLink(value: string): boolean {
  return SAFE_LINK_PATTERN.test(value);
}
export function fieldMessages(errors: Record<string, string[]>, path: string): string[] {
  return errors[path] ?? [];
}
export function newRow():LayoutSection {
  return {id:uid(),type:"section",ratios:[100],columns:[{id:uid(),type:"column",children:[]}]};
}
/** Required values come from the contract; media identity is supplied by the scoped picker. */
export function initialValue(schema:PropertySchema, key=""):unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  if (schema.oneOf?.length) return initialValue(schema.oneOf[0]!, key);
  if (schema.type==="object") return Object.fromEntries((schema.required??[]).map(name=>[name,initialValue(schema.properties![name]!,name)]));
  if (schema.type==="array") return [];
  if (schema.type==="boolean") return false;
  if (schema.type==="integer" || schema.type==="number") return Math.max(0,schema.minimum??0);
  if (key==="id") return uid();
  if (key==="asset_id") return "";
  if (key==="taxonomy_code") return "categories";
  if (key==="menu_code") return "header";
  if (key==="href") return "/";
  if (key==="ends_at") return "2030-01-01T00:00:00Z";
  if (key==="html") return "<p>Add your content here.</p>";
  if (key==="alt" || key==="caption") return "";
  if (schema.pattern) return "example";
  return key==="text" ? "Add your content here" : key.replaceAll("_"," ");
}
export function newWidget(type:WidgetType, asset?:{assetId:string;altText:string}):WidgetNode {
  const props=initialValue(schemaFor(type)) as Record<string,unknown>;
  if(type==="features")Object.assign(props,{
    presentation:"showcase",
    design:"icon",
    display:"grid",
    heading:"What we offer",
    subtitle:"Explore student life, academic facilities and opportunities to connect.",
    heading_align:"center",
    heading_size:"lg",
    heading_weight:700,
    underline:true,
    underline_color:"gold",
    underline_width:"md",
    underline_thickness:"regular",
    header_gap:16,
    preset:"mist",
    columns:4,
    tablet_columns:2,
    mobile_columns:1,
    spacing:24,
    padding:48,
    icon_shape:"circle",
    icon_size:"lg",
    icon_background_size:"lg",
    show_cta:true,
    cta_style:"outline",
    items:[
      ["Learning support","Guidance and resources for every stage of study.","school","Read More","/learning"],
      ["Campus life","Clubs, events and spaces that help you belong.","people","Read More","/campus"],
      ["Research","Opportunities to discover and contribute.","research","Read More","/research"],
      ["Global outlook","Partnerships and programmes beyond campus.","globe","Read More","/global"],
    ].map(([title,text,icon,label,href])=>({id:uid(),title,text,icon,label,href,enabled:true})),
  });
  if(type==="hero_image")Object.assign(props,{layout:"split",height:"medium",mask:"none",design:"custom"});
  if(type==="video_showcase")Object.assign(props,{
    provider:"youtube",
    video_id:"g6_titbqeFg",
    title:"Scenes from campus life",
    subtitle:"Watch highlights from teaching, research and community across the university.",
    autoplay:false,
    muted:true,
    loop:true,
    show_controls:true,
    show_captions:true,
    overlay_opacity:45,
    text_position:"bottom_left",
    height:"cinematic",
    title_size:"xl",
    title_weight:700,
    radius:"none",
    play_label:"Play campus footage",
    ...(asset?{asset_id:asset.assetId,alt:asset.altText}:{}),
  });
  if(type==="shape")Object.assign(props,{kind:"line",width:"md",thickness:"regular",color:"gold"});
  // Readable starter copy so a freshly added widget looks like content, not field names.
  const starter:Partial<Record<WidgetType,Record<string,unknown>>>={
    call_to_action:{title:"Ready to take the next step?",text:"Tell visitors what to do next.",label:"Learn more",href:"/"},
    author_box:{title:"Author name",text:"A short introduction to the author."},
    testimonials:{text:"Add a quote from a student, graduate or partner.",attribution:"Name, role"},
    alert:{text:"Add an important notice for visitors."},
    countdown:{label:"Countdown to the event"},
    icon:{label:"Add a short label"},
    video_player:{title:"Video title",video_id:"g6_titbqeFg"},
    google_maps:{title:"Location",latitude:12.5885,longitude:37.4444,zoom:15},
    button:{label:"Learn more",href:"/"},
    headline:{text:"Section heading"},
    contact_form:{form_code:"contact",submit_label:"Send message"},
    menu_anchor:{anchor:"section"},
    blog:{limit:6},recent_posts:{limit:5},post_carousel:{limit:6},loop_grid:{limit:6},loop_carousel:{limit:6},
    taxonomy:{limit:20},taxonomy_filter:{limit:20},
    document_list:{limit:10},
    table_of_contents:{title:"On this page",max_level:3},
    button_grid:{items:[{id:uid(),label:"Apply now",href:"/"},{id:uid(),label:"Contact us",href:"/"}]},
    tabs:{items:[{id:uid(),title:"Overview",text:"Add the first tab's content."},{id:uid(),title:"Details",text:"Add the second tab's content."}]},
    price_table:{title:"Programme or service",price:"Free",label:"Learn more",href:"/",items:[{id:uid(),text:"First benefit"},{id:uid(),text:"Second benefit"},{id:uid(),text:"Third benefit"}]},
  };
  const allowed=schemaFor(type).properties??{};
  for(const [key,value] of Object.entries(starter[type]??{}))if(key in allowed)props[key]=value;
  if(type==="collapsible")Object.assign(props,{
    heading:"Collapsible content",
    subtitle:"Expand a panel to read more.",
    expand_mode:"multiple",
    open_first:false,
    icon_position:"right",
    icon_style:"chevron",
    title_size:"md",
    title_weight:700,
    body_size:"md",
    border_style:"card",
    gap:16,
    padding:24,
    radius:4,
    preset:"light",
    items:[
      {id:uid(),item_icon:"school",title:"Admissions overview",text:"Find entry requirements, deadlines and how to apply.",default_open:false},
      {id:uid(),item_icon:"group",title:"Student support",text:"Academic advising, counselling and campus services.",default_open:false},
      {id:uid(),item_icon:"library",title:"Campus facilities",text:"Libraries, laboratories and learning spaces across campus.",default_open:false},
    ],
  });
  if(type==="faq")Object.assign(props,{
    heading:"Frequently asked questions",
    subtitle:"Answers to common questions from applicants and visitors.",
    expand_mode:"single",
    open_first:true,
    icon_position:"right",
    icon_style:"plus",
    title_size:"md",
    title_weight:700,
    body_size:"md",
    border_style:"divider",
    gap:0,
    padding:16,
    radius:0,
    preset:"light",
    columns:1,
    search:true,
    category_filter:false,
    items:[
      {id:uid(),title:"How do I apply?",text:"Create an account in the admissions portal, choose a programme, and submit the required documents before the deadline.",default_open:false,category:"Admissions"},
      {id:uid(),title:"When do classes start?",text:"The academic calendar publishes term start dates each year. Check the current calendar for exact dates.",default_open:false,category:"Academics"},
      {id:uid(),title:"Who can I contact for help?",text:"Use the Contact us page for admissions, registry and student support enquiries.",default_open:false,category:"Support"},
    ],
  });
  if(type==="people")Object.assign(props,{
    heading:"Our people",
    layout:"vertical",
    display:"grid",
    align:"start",
    width:"full",
    columns:3,
    tablet_columns:2,
    mobile_columns:1,
    carousel_desktop:3,
    carousel_tablet:2,
    carousel_mobile:1,
    preset:"light",
    image_shape:"rounded",
    image_ratio:"1:1",
    image_fit:"cover",
    image_size:"md",
    image_frame:"none",
    show_images:true,
    show_bio:true,
    show_contact:true,
    show_social:true,
    show_actions:true,
    show_arrows:true,
    show_dots:true,
    detail_mode:"none",
    gap:16,
    card_radius:12,
    card_shadow:"sm",
    items:[{
      id:uid(),
      enabled:true,
      name:"Add a name",
      title:"Role or designation",
      department:"Department or office",
      bio:"Short biography for this profile.",
      links:[],
      actions:[],
    }],
  });
  if (asset && (type==="image" || type==="hero_image")) {props.asset_id=asset.assetId;props.alt=[...asset.altText].slice(0,255).join("");}
  if (["layout_slider","anything_carousel","simple_masonry"].includes(type)) {
    props.items=[{id:uid(),children:[{id:uid(),type:"headline",props:{text:"Slide headline",level:2}}]}];
  }
  return {id:uid(),type,props} as WidgetNode;
}
export function nestedItems(widget:WidgetNode):{id:string;children:WidgetNode[]}[] {
  return widget.type==="layout_slider" || widget.type==="anything_carousel" || widget.type==="simple_masonry" ? widget.props.items : [];
}
/** Resolve the JSON path for any selected node so inspector fields can map client/server errors. */
export function layoutNodePath(layout: VisualLayout, widgetId: string): string | null {
  for (let i = 0; i < layout.rows.length; i++) {
    const row = layout.rows[i]!;
    if (row.id === widgetId) return `metadata.visual_layout.rows[${i}]`;
    for (let j = 0; j < row.columns.length; j++) {
      const column = row.columns[j]!;
      if (column.id === widgetId) return `metadata.visual_layout.rows[${i}].columns[${j}]`;
      for (let k = 0; k < column.children.length; k++) {
        const widget = column.children[k]!;
        const base = `metadata.visual_layout.rows[${i}].columns[${j}].children[${k}]`;
        if (widget.id === widgetId) return base;
        for (let itemIndex = 0; itemIndex < nestedItems(widget).length; itemIndex++) {
          const item = nestedItems(widget)[itemIndex]!;
          for (let childIndex = 0; childIndex < item.children.length; childIndex++) {
            if (item.children[childIndex]!.id === widgetId) {
              return `${base}.props.items[${itemIndex}].children[${childIndex}]`;
            }
          }
        }
      }
    }
  }
  return null;
}
export function widgetPropsPath(layout: VisualLayout, widgetId: string): string | null {
  const path = layoutNodePath(layout, widgetId);
  return path ? `${path}.props` : null;
}
export interface TreeEntry {id:string;kind:"row"|"column"|"widget";label:string;depth:number;node:LayoutSection|LayoutColumn|WidgetNode;columnId:string;itemId?:string}
export function outline(layout:VisualLayout):TreeEntry[] {
  const entries:TreeEntry[]=[];
  const visit=(node:WidgetNode,depth:number,columnId:string,itemId?:string) => {
    entries.push({id:node.id,kind:"widget",label:labelFor(node.type),node,depth,columnId,itemId});
    nestedItems(node).forEach(item=>item.children.forEach(child=>visit(child,depth+1,columnId,item.id)));
  };
  layout.rows.forEach((row,i)=>{
    entries.push({id:row.id,kind:"row",label:`Row ${i+1}`,depth:0,node:row,columnId:row.columns[0]!.id});
    row.columns.forEach((column,j)=>{
      entries.push({id:column.id,kind:"column",label:`Column ${j+1}`,depth:1,node:column,columnId:column.id});
      column.children.forEach(widget=>visit(widget,2,column.id));
    });
  });
  return entries;
}
export interface InsertionContext {columnId:string; widgetId?:string; itemId?:string; index?:number}
export function insertWidget(layout:VisualLayout,context:InsertionContext,widget:WidgetNode):VisualLayout {
  const next=structuredClone(layout);
  if(context.widgetId){
    const parent=outline(next).find(entry=>entry.id===context.widgetId)?.node as WidgetNode|undefined;
    const item=parent && nestedItems(parent).find(value=>value.id===context.itemId);
    if(!item || !["hero_image","headline","editor","image","button","shape"].includes(widget.type)) throw new Error("This insertion context is no longer available.");
    item.children.push(widget as typeof item.children[number]);
  } else {
    const column=next.rows.flatMap(row=>row.columns).find(value=>value.id===context.columnId);
    if(!column) throw new Error("This column is no longer available.");
    const index = typeof context.index === "number" ? context.index : column.children.length;
    column.children.splice(Math.max(0, Math.min(index, column.children.length)), 0, widget);
  }
  const checked=validateVisualLayout(next);
  if(!checked.ok) throw new Error(Object.values(checked.errors).flat()[0]??"The layout limit was reached.");
  return checked.value;
}

export type CompositionResult =
  | { ok: true; layout: VisualLayout; focusId: string | null; announcement: string }
  | { ok: false; layout: VisualLayout; announcement: string };

function commit(layout: VisualLayout, focusId: string | null, announcement: string): CompositionResult {
  const checked = validateVisualLayout(layout);
  if (!checked.ok) {
    return {
      ok: false,
      layout,
      announcement: Object.values(checked.errors).flat()[0] ?? "That change is not allowed.",
    };
  }
  return { ok: true, layout: checked.value, focusId, announcement };
}

export function orderedIds(layout: VisualLayout): string[] {
  return outline(layout).map((entry) => entry.id);
}

function findColumn(layout: VisualLayout, columnId: string): LayoutColumn | undefined {
  return layout.rows.flatMap((row) => row.columns).find((column) => column.id === columnId);
}

function locateWidget(layout: VisualLayout, widgetId: string): { column: LayoutColumn; index: number; parent?: WidgetNode; itemId?: string } | null {
  for (const row of layout.rows) {
    for (const column of row.columns) {
      const index = column.children.findIndex((widget) => widget.id === widgetId);
      if (index >= 0) return { column, index };
      for (const widget of column.children) {
        for (const item of nestedItems(widget)) {
          const nested = item.children.findIndex((child) => child.id === widgetId);
          if (nested >= 0) return { column, index: nested, parent: widget, itemId: item.id };
        }
      }
    }
  }
  return null;
}

/** Shared row reorder used by pointer drop and keyboard ↑/↓. */
export function moveRow(layout: VisualLayout, rowId: string, direction: -1 | 1): CompositionResult {
  const next = structuredClone(layout);
  const index = next.rows.findIndex((row) => row.id === rowId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.rows.length) {
    return { ok: false, layout, announcement: "That row cannot move further." };
  }
  const [row] = next.rows.splice(index, 1);
  next.rows.splice(target, 0, row!);
  return commit(next, rowId, `Moved row to position ${target + 1}.`);
}

export function reorderRowsByIds(layout: VisualLayout, order: string[]): CompositionResult {
  const next = structuredClone(layout);
  if (order.length !== next.rows.length || new Set(order).size !== order.length) {
    return { ok: false, layout, announcement: "Invalid row drop target." };
  }
  const byId = new Map(next.rows.map((row) => [row.id, row]));
  if (!order.every((id) => byId.has(id))) {
    return { ok: false, layout, announcement: "Invalid row drop target." };
  }
  next.rows = order.map((id) => byId.get(id)!);
  return commit(next, order[0] ?? null, "Rows reordered.");
}

/**
 * Move a top-level widget into a column at index. Rejects nested-section drops
 * and unknown targets without mutating the caller layout.
 */
export function moveWidget(
  layout: VisualLayout,
  widgetId: string,
  target: { columnId: string; index: number },
): CompositionResult {
  const next = structuredClone(layout);
  const source = locateWidget(next, widgetId);
  const column = findColumn(next, target.columnId);
  if (!source || !column || source.parent) {
    return { ok: false, layout, announcement: "That drop target is not available." };
  }
  if (column.children.some((child) => child.type === "section" as never)) {
    return { ok: false, layout, announcement: "Sections cannot be nested." };
  }
  const [widget] = source.column.children.splice(source.index, 1);
  if (!widget) return { ok: false, layout, announcement: "That widget is no longer available." };
  let index = target.index;
  if (source.column.id === column.id && source.index < target.index) index -= 1;
  index = Math.max(0, Math.min(index, column.children.length));
  column.children.splice(index, 0, widget);
  return commit(next, widgetId, "Widget moved.");
}

function siblings(source: NonNullable<ReturnType<typeof locateWidget>>): WidgetNode[] {
  if (!source.parent) return source.column.children;
  return nestedItems(source.parent).find(item=>item.id===source.itemId)!.children;
}

export function shiftWidget(layout: VisualLayout, widgetId: string, direction: -1 | 1): CompositionResult {
  const next = structuredClone(layout);
  const source = locateWidget(next, widgetId);
  if (!source) {
    return { ok: false, layout, announcement: "That widget cannot move here." };
  }
  const target = source.index + direction;
  if (target < 0 || target >= siblings(source).length) {
    return { ok: false, layout, announcement: "That widget cannot move further." };
  }
  const [widget] = siblings(source).splice(source.index, 1);
  siblings(source).splice(target, 0, widget!);
  return commit(next, widgetId, "Widget moved.");
}

export function removeNode(layout: VisualLayout, nodeId: string): CompositionResult {
  const next = structuredClone(layout);
  const entries = outline(next);
  const entry = entries.find((value) => value.id === nodeId);
  if (!entry || entry.kind === "column") {
    return { ok: false, layout, announcement: "That component cannot be removed." };
  }
  const siblings = entries.filter((value) => {
    if (entry.kind === "row") return value.kind === "row";
    return value.kind === "widget" && value.columnId === entry.columnId && value.depth === entry.depth && value.itemId === entry.itemId;
  });
  const index = siblings.findIndex((value) => value.id === nodeId);
  const focusId = siblings[index + 1]?.id ?? siblings[index - 1]?.id ?? (entry.kind === "widget" ? entry.columnId : null);

  if (entry.kind === "row") {
    next.rows = next.rows.filter((row) => row.id !== nodeId);
  } else {
    for (const row of next.rows) {
      for (const column of row.columns) {
        column.children = column.children.filter((widget) => widget.id !== nodeId);
        for (const widget of column.children) {
          for (const item of nestedItems(widget)) {
            item.children = item.children.filter((child) => child.id !== nodeId);
          }
        }
      }
    }
  }
  return commit(next, focusId, `Removed ${entry.label}.`);
}

export function remapIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => remapIds(entry)) as T;
  if (!value || typeof value !== "object") return value;
  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    next[key] = key === "id" && typeof entry === "string" ? uid() : remapIds(entry);
  }
  return next as T;
}

/** Duplicate a section with fresh IDs for the section, columns, widgets and repeater items. */
export function duplicateSection(layout: VisualLayout, rowId: string): CompositionResult {
  const next = structuredClone(layout);
  const index = next.rows.findIndex((row) => row.id === rowId);
  if (index < 0) return { ok: false, layout, announcement: "That section is no longer available." };
  if (next.rows.length >= 50) return { ok: false, layout, announcement: "A layout can contain at most 50 rows." };
  const clone = remapIds(structuredClone(next.rows[index]!));
  next.rows.splice(index + 1, 0, clone);
  return commit(next, clone.id, "Section duplicated with new component IDs.");
}

/** Duplicate a widget in its current container with fresh descendant IDs. */
export function duplicateWidget(layout: VisualLayout, widgetId: string): CompositionResult {
  const next = structuredClone(layout);
  const source = locateWidget(next, widgetId);
  if (!source) {
    return { ok: false, layout, announcement: "That widget cannot be duplicated here." };
  }
  const clone = remapIds(structuredClone(siblings(source)[source.index]!));
  siblings(source).splice(source.index + 1, 0, clone);
  return commit(next, clone.id, `${labelFor(clone.type)} duplicated with new component IDs.`);
}

/** Clipboard is held by the keyed editor, never persisted or shared across Sites. */
export function pasteNode(layout: VisualLayout, copied: LayoutSection | WidgetNode, target: TreeEntry): CompositionResult {
  const next = structuredClone(layout);
  const rowIndex = next.rows.findIndex(row => row.columns.some(column => column.id === target.columnId));
  const column = findColumn(next, target.columnId);
  if (rowIndex < 0 || !column) return {ok:false,layout,announcement:"Choose a destination first."};
  const clone = remapIds(copied);
  if (clone.type === "section") {
    next.rows.splice(rowIndex+1,0,clone);
  } else if (target.kind === "widget") {
    const source = locateWidget(next,target.id);
    if (!source) return {ok:false,layout,announcement:"Select a current widget."};
    siblings(source).splice(source.index+1,0,clone);
  } else {
    column.children.push(clone);
  }
  return commit(next,clone.id,"Pasted with new component IDs.");
}

export function resizeColumns(
  layout: VisualLayout,
  rowId: string,
  ratios: LayoutSection["ratios"],
): CompositionResult {
  const next = structuredClone(layout);
  const section = next.rows.find((row) => row.id === rowId);
  if (!section) return { ok: false, layout, announcement: "That section is no longer available." };
  if (ratios.length < section.columns.length) {
    const occupied = section.columns
      .slice(ratios.length)
      .map((column, offset) => ({
        id: column.id,
        label: `Column ${ratios.length + offset + 1}`,
        count: column.children.length,
      })).filter(column => column.count > 0);
    if (occupied.length) {
      return {
        ok: false,
        layout,
        announcement: `Clear ${occupied.map((column) => `${column.label} (${column.count})`).join(", ")} before reducing columns.`,
      };
    }
    section.columns = section.columns.slice(0, ratios.length);
  }
  while (section.columns.length < ratios.length) {
    section.columns.push({ id: uid(), type: "column", children: [] });
  }
  section.ratios = ratios;
  return commit(next, rowId, `Updated to ${ratios.length} column${ratios.length === 1 ? "" : "s"}.`);
}

export function starterLayout():VisualLayout {
  const first=newRow();
  first.ratios=[60,40];first.columns.push({id:uid(),type:"column",children:[]});
  first.columns[0]!.children=[{id:uid(),type:"headline",props:{text:"Welcome to your Site",level:2}},
    {id:uid(),type:"editor",props:{html:"<p>Tell your community what makes this place special.</p>"}}];
  first.columns[1]!.children=[{id:uid(),type:"button",props:{label:"Explore our Site",href:"/about"}}];
  const second=newRow();second.columns[0]!.children=[newWidget("layout_slider")];
  return {schema_version:1,rows:[first,second]};
}
