"""Generate backend/frontend contract artifacts. CI uses --check for drift."""
import argparse
import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HEX_COLOUR={"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}
ID = {"type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$"}
TEXT = {"type": "string", "minLength": 1, "maxLength": 400}
LONG = {"type": "string", "minLength": 1, "maxLength": 20000}
HREF = {"type": "string", "maxLength": 2000, "pattern": r"^(?:#[a-z][a-z0-9-]{0,63}|/(?!/)[^\s\\]*|https?://[^/\s\\?#]+[^\s\\]*|mailto:[^\s\\]+)$"}
EMAIL = {"type": "string", "maxLength": 320, "pattern": r"^(?:mailto:)?[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$"}
WEBSITE = {"type": "string", "maxLength": 2000, "pattern": r"^(?:/(?!/)[^\s\\]*|https?://[^/\s\\?#]+[^\s\\]*|(?:www\.)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?:/[^\s\\]*)?)$"}
SOCIAL = {"type": "string", "maxLength": 2000, "pattern": r"^(?:#[a-z][a-z0-9-]{0,63}|/(?!/)[^\s\\]*|https?://[^/\s\\?#]+[^\s\\]*|mailto:[^\s\\]+|\+?[0-9][0-9 ().-]{5,30})$"}
ASSET = {"type": "string", "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"}


def obj(properties, required=None):
    return {"type": "object", "additionalProperties": False, "properties": properties,
            "required": list(properties) if required is None else required}


def items(properties):
    return {"type": "array", "maxItems": 50, "items": obj({"id": ID, **properties})}


MEDIA = {"asset_id": ASSET, "alt": {"type": "string", "maxLength": 255}, "caption": TEXT}
PROFILES = {
    "heading": obj({"text": TEXT, "level": {"enum": [2, 3, 4]}}),
    "text": obj({"text": LONG}),
    "image": obj(MEDIA, ["asset_id", "alt"]),
    "link": obj({"label": TEXT, "href": HREF}),
    "spacer": obj({"size": {"enum": ["xs", "sm", "md", "lg", "xl"]}}),
    "divider": obj({"label": TEXT}, []),
    # Decorative underline / bar / rule / mark — resizable, theme or custom colour.
    "shape": obj({
        "kind": {"enum": ["line", "bar", "rule", "circle", "square", "spacer"]},
        "width": {"enum": ["xs", "sm", "md", "lg", "full"]},
        "thickness": {"enum": ["thin", "regular", "thick", "heavy"]},
        "color": {"oneOf": [{"enum": ["gold", "brand", "dark", "muted", "white"]}, HEX_COLOUR]},
    }),
    "icon": obj({"icon": {"enum": ["school", "book", "calendar", "location", "mail", "phone", "check", "info"]}, "label": TEXT}),
    "card": obj({"title": TEXT, "text": LONG, "label": TEXT, "href": HREF}, ["title", "text"]),
    "media": obj({"title": TEXT, "href": HREF}),
    "quote": obj({"text": LONG, "attribution": TEXT}),
    "list": obj({"items": items({"text": TEXT})}),
    "links": obj({"items": items({"label": TEXT, "href": HREF})}),
    "cards": obj({"items": items({"title": TEXT, "text": LONG})}),
    "questions": obj({"items": items({"title": TEXT, "text": LONG})}),
    "media_items": obj({"items": items(MEDIA)}),
    "stat": obj({"value": {"type": "number", "minimum": 0, "maximum": 1000000000}, "label": TEXT}),
    "progress": obj({"value": {"type": "number", "minimum": 0, "maximum": 100}, "label": TEXT}),
    "table": obj({"columns": {"type": "array", "minItems": 1, "maxItems": 8, "items": TEXT},
                  "items": items({"cells": {"type": "array", "minItems": 1, "maxItems": 8, "items": TEXT}})}),
    "contact": obj({"title": TEXT, "text": LONG, "href": HREF}),
    "feed": obj({"title": TEXT, "limit": {"type": "integer", "minimum": 1, "maximum": 20}}),
}
# Product-provided widget palette (people / profiles / collapsible / FAQ).
PROFILES.update({
 "rich_text": obj({"html":LONG}),
 "hero": obj({"asset_id":ASSET,"alt":{"type":"string","maxLength":255},"title":TEXT,"text":LONG},["asset_id","alt","title"]),
 "source": obj({"source":{"enum":["posts","pages","events","staff","leadership","jobs"]},"limit":{"type":"integer","minimum":1,"maximum":20},"category":ID,"featured":{"type":"boolean"},"status":{"enum":["OPEN","UPCOMING","ALL"]},"sort":{"enum":["NAME_ASC","NAME_DESC","TITLE_ASC","DEPARTMENT_ASC","CLOSING_SOONEST","PUBLISHED_DESC"]}},["source","limit"]),
 "identity": obj({}),
 "menu": obj({"menu_code":ID}),
 "form": obj({"form_code":ID,"submit_label":TEXT}),
 "taxonomy": obj({"taxonomy_code":ID,"limit":{"type":"integer","minimum":1,"maximum":50}}),
 "animation": obj({"animation_code":ID,"loop":{"type":"boolean"}}),
 "video": obj({"provider":{"enum":["youtube","vimeo"]},"video_id":{"type":"string","pattern":"^[A-Za-z0-9_-]{1,64}$"},"title":TEXT}),
 "map": obj({"latitude":{"type":"number","minimum":-90,"maximum":90},"longitude":{"type":"number","minimum":-180,"maximum":180},"zoom":{"type":"integer","minimum":1,"maximum":20},"title":TEXT}),
 "anchor": obj({"anchor":{"type":"string","pattern":"^[a-z][a-z0-9-]{0,63}$"}}),
 "countdown": obj({"ends_at":{"type":"string","pattern":r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$"},"label":TEXT}),
 "alert": obj({"text":LONG,"severity":{"enum":["info","warning","success","error"]}}),
 "toc": obj({"title":TEXT,"max_level":{"enum":[2,3,4]}}),
 "price": obj({"title":TEXT,"price":{"type":"string","maxLength":64},"items":items({"text":TEXT}),"label":TEXT,"href":HREF}),
 "document_list": obj({"categories":{"type":"array","maxItems":50,"items":{"type":"string","pattern":"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"}},"limit":{"type":"integer","minimum":1,"maximum":50},"display":{"enum":["grid","list"]},"sort":{"enum":["newest","oldest","title"]},"title":{"type":"string","maxLength":120}},["categories","limit","display","sort"]),
})
PROFILES["hero"]["properties"].update({
 "design":{"enum":["custom","classic","rounded_panel","oval_panel","circle_panel","diagonal_panel","circle_dark","rounded_dark","overlay_circle"]},
 "layout":{"enum":["stacked","split","split_reverse","overlay"]},
 "height":{"enum":["compact","medium","tall","screen"]},
 "mask":{"enum":["none","curve","rounded","soft","circle","oval","diagonal"]},
 "media_inset":{"enum":["none","sm","md","lg"]},
 "image_position":{"enum":["center","top","bottom","left","right"]},
 "image_animation":{
  "enum":["none","zoom_in","zoom_out","hover"],
  "description":"Motion for the hero image. Zoom in/out loops slowly; Hover zooms when the pointer moves over the image.",
 },
 "actions":items({"label":TEXT,"href":HREF}),
 "items":{"type":"array","maxItems":2,"items":obj({
  "id":ID,"asset_id":ASSET,"alt":{"type":"string","maxLength":255},"eyebrow":TEXT,"title":TEXT,
  "text":{"type":"string","maxLength":1200},"label":TEXT,"href":HREF,
  "chip_icon":{"enum":["plus","school","book","calendar","location","people","music","sports","arts","research","building","globe","info"]},
  "chip_style":{"enum":["icon","icon_title"]},
 },["id","asset_id","alt","title","text","label","href"])},
 "cards_label":TEXT,
 "pattern":{"enum":["none","heritage","grid","dots","diagonal","waves","diamonds"]},
 "panel_tone":{"enum":["inherit","light","brand","dark","mist","gold","brand_gradient","dark_gradient"]},
 "media_ratio":{"enum":[40,50,60]},
 "curve_border":{"enum":["none","white","gold","brand"]},
 "curve_border_width":{"enum":[4,8,12]},
 "heading_level":{"enum":[1,2,3,4]},
 "heading_size":{"enum":["sm","md","lg","xl","display"]},
 "heading_color":{"enum":["auto","brand","white","gold","dark"]},
 "heading_weight":{"enum":["regular","medium","bold","heavy"]},
 "heading_case":{"enum":["normal","uppercase"]},
 "text_align":{"enum":["left","center","right"]},
 "body_size":{"enum":["sm","md","lg"]},
})
PROFILES["link"]["properties"].update({"variant":{"enum":["text","solid","outline"]}})
PROFILES["source"]["properties"].update({"display":{"enum":["grid","slider"]},"columns":{"enum":[1,2,3,4]},"image_hover":{"enum":["none","zoom"]}})
PROFILES["source"]["properties"]["presentation"] = {"enum": ["grid", "list", "featured"]}
PROFILES["source"]["properties"].update({
    "organization": {"type": "integer", "minimum": 1},
    "role": {"enum": ["DEAN", "VICE_DEAN", "DIRECTOR", "DEPARTMENT_HEAD", "CHAIR", "COORDINATOR", "OTHER"]},
    # Staff orders plus the Job Notice Board orders; the renderer sends each source only its own.
    "sort": {"enum": ["NAME_ASC", "NAME_DESC", "TITLE_ASC", "DEPARTMENT_ASC", "CLOSING_SOONEST", "PUBLISHED_DESC"]},
    "profile_ids": {
        "type": "array",
        "maxItems": 20,
        "items": {"type": "string", "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"},
    },
})
CATALOG = {
 "hero_image":"hero", "image_slider":"media_items", "image_grid":"media_items",
 "layout_slider":"layout_items", "simple_masonry":"layout_items", "anything_carousel":"layout_items",
 "lottie_player":"animation", "video_player":"video", "image":"image",
 "button":"link", "button_grid":"links", "contact_form":"form", "tabs":"questions",
 "accordion":"questions", "call_to_action":"card", "headline":"heading", "editor":"rich_text",
 "blog":"source", "recent_posts":"source", "post_carousel":"source", "testimonials":"quote",
 "author_box":"card", "features":"cards", "taxonomy":"taxonomy", "icon":"icon",
 "price_table":"price", "google_maps":"map", "social_media_buttons":"links",
 "site_logo":"identity", "site_title":"identity", "page_title":"identity", "menu":"menu",
 "breadcrumbs":"identity", "loop_grid":"source", "loop_carousel":"source",
 "taxonomy_filter":"taxonomy", "post_title":"identity", "post_excerpt":"identity",
 "featured_image":"identity", "alert":"alert", "table_of_contents":"toc",
 "menu_anchor":"anchor", "countdown":"countdown",
 "document_list":"document_list",
 "shape":"shape",
 "people":"people",
 "collapsible":"collapsible",
 "faq":"faq",
 "video_showcase":"video_showcase",
}
def presentation_schema():
    return obj({"width_percent":{"type":"integer","minimum":10,"maximum":100},
                 "overlap":{"type":"integer","minimum":0,"maximum":200},
                 "hidden": {"type":"boolean"},
                 "margin_top":{"enum":["none","sm","md","lg","xl"]},
                 "margin_bottom":{"enum":["none","sm","md","lg","xl"]},
                 "min_height":{"type":"integer","minimum":0,"maximum":1600},
                 "height":{"type":"integer","minimum":48,"maximum":1600},
                 "vertical_align":{"enum":["start","center","end"]},
                 "align": {"enum": ["start", "center", "end"]},
                 # reading is retired but kept so existing drafts still validate.
                 "content_width": {"enum": ["compact", "standard", "wide", "extra_wide", "full", "reading"]},
                 "tone": {"enum": ["default", "muted", "brand"]},
                 "gap": { "enum": ["none","sm","md","lg"] },
                 "padding":{"enum":["none","sm","md","lg","xl"]},
                 "text_size":{"enum":["sm","md","lg","xl","display"]},
                 "text_color":{"oneOf":[{"enum":["default","brand","inverse","muted"]},HEX_COLOUR]},
                 "background":{"oneOf":[{"enum":["none","paper","mist","navy","blue","gold","blue_gradient","navy_gradient"]},HEX_COLOUR]},
                 "radius":{"enum":["none","sm","md","lg","pill"]},
                 "border":{"enum":["none","subtle","brand"]},
                 "shadow":{"enum":["none","sm","md","lg"]},
                 "image_fit":{"enum":["natural","cover","contain"]},
                 "image_position":{"enum":["center","top","bottom","left","right"]},
                 "image_height":{"enum":["natural","compact","medium","tall"]}}, [])


# Content slides contain a bounded leaf-only sublayout, never another Section.
PROFILES["layout_items"] = obj({"items":items({"children":{"type":"array","maxItems":20,"items":{"oneOf":[obj({"id":ID,"type":{"const":name},"props":PROFILES[CATALOG[name]],"style":presentation_schema()},["id","type","props"]) for name in ["hero_image","headline","editor","image","button","shape"]]}}})})
PROFILES["layout_items"]["properties"].update({
    "navigation":{"enum":["standard","overlay","thumbnails"]},
    "height":{"enum":["compact","medium","tall","screen"]},
    "autoplay_seconds":{"enum":[0,5,8,10]},
})
# Feature / Content Showcase (type features) — also Statistics / Numbers presentation.
# Preserve legacy feature cards and statistics whose title holds a formatted number.
stat_item = PROFILES["cards"]["properties"]["items"]["items"]
stat_item["properties"].update({
    "media_mode":{"enum":["auto","icon","image","both","none"]},
    "text": {"type":"string","maxLength":20000},
    "value": {"type":"string","maxLength":24,"pattern":r"^-?(?:[0-9]{1,15}|[0-9]{1,3}(?:,[0-9]{3}){1,4})(?:[.][0-9]{1,4})?$"},
    "prefix": {"type":"string","maxLength":24}, "suffix": {"type":"string","maxLength":24},
    "icon": {"enum":["school","book","calendar","location","mail","phone","check","info","people","research","building","globe","music","sports","arts"]},
    "href": HREF,
    "label": TEXT,
    "asset_id": ASSET,
    "alt": {"type":"string","maxLength":255},
    "category": TEXT,
    "enabled": {"type":"boolean"},
    "new_tab": {"type":"boolean"},
})
stat_item["required"] = ["id","title"]
PROFILES["cards"]["properties"].update({
    "presentation":{"enum":["plain","statistics","showcase"]},
    "design":{"enum":["icon","image","horizontal","vertical","minimal","strip","partners","campuses"]},
    "display":{"enum":["grid","list","carousel"]},
    "heading": TEXT,
    "subtitle": {"type":"string","maxLength":1200},
    "intro": TEXT,
    "heading_align":{"enum":["left","center","right"]},
    "heading_size":{"enum":["sm","md","lg","xl"]},
    "heading_weight":{"enum":[400,500,600,700,800]},
    "heading_color":HEX_COLOUR,
    "subtitle_size":{"enum":["sm","md","lg"]},
    "subtitle_weight":{"enum":[400,500,600,700]},
    "subtitle_color":HEX_COLOUR,
    "underline":{"type":"boolean"},
    "underline_color":{"oneOf":[{"enum":["gold","brand","dark","white"]},HEX_COLOUR]},
    "underline_width":{"enum":["xs","sm","md","lg"]},
    "underline_thickness":{"enum":["thin","regular","thick"]},
    "header_gap":{"enum":[8,12,16,24,32]},
    "section_label": TEXT,
    "section_href": HREF,
    "preset":{"enum":["light","mist","forest","navy","gold","dark"]},
    "columns":{"enum":[1,2,3,4,5,6]}, "tablet_columns":{"enum":[1,2,3,4]}, "mobile_columns":{"enum":[1,2]},
    "carousel_desktop":{"enum":[2,3,4,5,6]}, "carousel_tablet":{"enum":[1,2,3]}, "carousel_mobile":{"enum":[1,2]},
    "autoplay_seconds":{"enum":[0,3,5,8,10]}, "loop":{"type":"boolean"},
    "show_arrows":{"type":"boolean"}, "show_dots":{"type":"boolean"},
    "alignment":{"enum":["vertical","horizontal"]}, "dividers":{"type":"boolean"},
    "spacing":{"enum":[0,8,16,24,32,48]}, "padding":{"enum":[0,8,16,24,32,48,64]},
    "radius":{"enum":[0,4,8,16,24,32]},
    "background_color":HEX_COLOUR, "gradient_end":HEX_COLOUR, "asset_id":ASSET,
    "pattern":{"enum":["none","dots","diagonal","grid"]},
    "overlay_color":HEX_COLOUR, "overlay_opacity":{"type":"integer","minimum":0,"maximum":100},
    "label_color":HEX_COLOUR, "number_color":HEX_COLOUR,
    "number_size":{"enum":[28,36,44,52,64,72,88]}, "number_weight":{"enum":[400,500,600,700,800,900]},
    "animate":{"type":"boolean"}, "duration_ms":{"type":"integer","minimum":200,"maximum":5000},
    "easing":{"enum":["ease-out","linear","ease-in-out"]}, "replay":{"type":"boolean"},
    "icon_size":{"enum":["sm","md","lg","xl"]},
    "icon_color":HEX_COLOUR,
    "icon_background":HEX_COLOUR,
    "icon_shape":{"enum":["none","circle","rounded"]},
    "icon_background_size":{"enum":["sm","md","lg","xl"]},
    "icon_border":{"type":"boolean"},
    "image_ratio":{"enum":["1:1","4:3","3:4","16:9","original"]},
    "image_shape":{"enum":["rectangle","rounded","circle"]},
    "image_fit":{"enum":["cover","contain"]},
    "image_size":{"enum":["sm","md","lg","xl"]},
    "image_hover":{"enum":["none","zoom"]},
    "reverse":{"type":"boolean"},
    "card_background":HEX_COLOUR,
    "card_radius":{"enum":[0,4,8,12,16,24]},
    "card_shadow":{"enum":["none","sm","md"]},
    "card_padding":{"enum":[0,8,12,16,24,32]},
    "cta_style":{"enum":["text","outline","solid"]},
    "show_cta":{"type":"boolean"},
    "title_size":{"enum":["sm","md","lg"]},
    "title_weight":{"enum":[500,600,700,800]},
    "body_size":{"enum":["sm","md","lg"]},
    "search":{"type":"boolean"},
    "category_filter":{"type":"boolean"},
    "initial_count":{"type":"integer","minimum":0,"maximum":48},
})
# Authored Profile / People cards — static layout content (not Staff Directory sources).
_people_link = obj({
    "id": ID,
    "platform": {"enum": ["linkedin", "facebook", "x", "youtube", "instagram", "telegram", "whatsapp", "researchgate", "scholar", "orcid", "website", "custom"]},
    "url": SOCIAL,
    "label": TEXT,
}, ["id", "platform", "url"])
_people_action = obj({
    "id": ID,
    "label": TEXT,
    "href": HREF,
    "style": {"enum": ["primary", "secondary", "outline", "text"]},
    "new_tab": {"type": "boolean"},
    "visible": {"type": "boolean"},
}, ["id", "label", "href"])
_people_item = obj({
    "id": ID,
    "enabled": {"type": "boolean"},
    "asset_id": ASSET,
    "alt": {"type": "string", "maxLength": 255},
    "name": TEXT,
    "title": TEXT,
    "rank": TEXT,
    "department": TEXT,
    "bio": {"type": "string", "maxLength": 1200},
    "bio_detail": {"type": "string", "maxLength": 8000},
    "qualification": TEXT,
    "email": EMAIL,
    "email_alt": EMAIL,
    "phone": {"type": "string", "maxLength": 64},
    "mobile": {"type": "string", "maxLength": 64},
    "office": {"type": "string", "maxLength": 120},
    "building": {"type": "string", "maxLength": 200},
    "address": {"type": "string", "maxLength": 400},
    "website": WEBSITE,
    "links": {"type": "array", "maxItems": 12, "items": _people_link},
    "actions": {"type": "array", "maxItems": 4, "items": _people_action},
    "detail_href": HREF,
}, ["id", "name"])
PROFILES["people"] = obj({
    "heading": TEXT,
    "subtitle": {"type": "string", "maxLength": 1200},
    "layout": {"enum": ["horizontal", "vertical", "circular", "compact", "featured"]},
    "display": {"enum": ["grid", "list", "carousel"]},
    "align": {"enum": ["start", "center", "end"]},
    "width": {"enum": ["full", "content"]},
    "columns": {"enum": [1, 2, 3, 4, 5]},
    "tablet_columns": {"enum": [1, 2, 3]},
    "mobile_columns": {"enum": [1, 2]},
    "carousel_desktop": {"enum": [2, 3, 4, 5, 6]},
    "carousel_tablet": {"enum": [1, 2, 3]},
    "carousel_mobile": {"enum": [1, 2]},
    "autoplay_seconds": {"enum": [0, 3, 5, 8, 10]},
    "loop": {"type": "boolean"},
    "show_dots": {"type": "boolean"},
    "show_arrows": {"type": "boolean"},
    "gap": {"enum": [8, 12, 16, 24, 32]},
    "photo_gap": {"enum": [0, 8, 12, 16, 24, 32, 48]},
    "image_shape": {"enum": ["square", "rounded", "circle"]},
    "image_ratio": {"enum": ["1:1", "3:4", "4:3", "16:9", "original"]},
    "image_fit": {"enum": ["cover", "contain"]},
    "image_size": {"enum": ["sm", "md", "lg", "xl"]},
    "image_frame": {"enum": ["none", "line", "classic", "double", "shadow", "gold", "offset"]},
    "reverse": {"type": "boolean"},
    "preset": {"enum": ["light", "mist", "navy", "forest", "gold", "dark", "none"]},
    "background_color": {"oneOf": [{"enum": ["transparent"]}, HEX_COLOUR]},
    "gradient_end": HEX_COLOUR,
    "card_radius": {"enum": [0, 4, 8, 12, 16, 24]},
    "card_shadow": {"enum": ["none", "sm", "md"]},
    "show_images": {"type": "boolean"},
    "show_bio": {"type": "boolean"},
    "show_contact": {"type": "boolean"},
    "show_social": {"type": "boolean"},
    "show_actions": {"type": "boolean"},
    "social_labels": {"type": "boolean"},
    "detail_mode": {"enum": ["none", "link", "modal"]},
    "search": {"type": "boolean"},
    "initial_count": {"type": "integer", "minimum": 0, "maximum": 48},
    "items": {"type": "array", "maxItems": 24, "items": _people_item},
}, ["items"])
# Collapsible content — Elementor-style toggles with professional presentation controls.
_collapse_item = obj({
    "item_icon": {"enum": ["none", "medal", "globe", "handshake", "group", "school", "library", "calendar", "support"]},
    "id": ID,
    "title": TEXT,
    "text": LONG,
    "default_open": {"type": "boolean"},
}, ["id", "title", "text"])
_collapse_props = {
    "heading": TEXT,
    "subtitle": {"type": "string", "maxLength": 1200},
    "expand_mode": {"enum": ["single", "multiple"]},
    "open_first": {"type": "boolean"},
    "icon_position": {"enum": ["left", "right"]},
    "icon_style": {"enum": ["chevron", "plus", "caret"]},
    "title_size": {"enum": ["sm", "md", "lg"]},
    "title_weight": {"enum": [500, 600, 700, 800]},
    "body_size": {"enum": ["sm", "md", "lg"]},
    "border_style": {"enum": ["none", "divider", "boxed", "card"]},
    "gap": {"enum": [0, 4, 8, 12, 16, 24]},
    "padding": {"enum": [8, 12, 16, 20, 24, 32]},
    "radius": {"enum": [0, 4, 8, 12, 16]},
    "preset": {"enum": ["light", "mist", "navy", "forest", "gold", "dark"]},
    "background_color": HEX_COLOUR,
    "title_color": HEX_COLOUR,
    "body_color": HEX_COLOUR,
    "border_color": HEX_COLOUR,
    "icon_color": HEX_COLOUR,
    "items": {"type": "array", "maxItems": 50, "items": _collapse_item},
}
PROFILES["collapsible"] = obj(_collapse_props, ["items"])
# FAQ — question/answer list with optional search and two-column layout.
_faq_item = obj({
    "id": ID,
    "title": TEXT,
    "text": LONG,
    "default_open": {"type": "boolean"},
    "category": TEXT,
}, ["id", "title", "text"])
PROFILES["faq"] = obj({
    **_collapse_props,
    "columns": {"enum": [1, 2]},
    "search": {"type": "boolean"},
    "category_filter": {"type": "boolean"},
    "items": {"type": "array", "maxItems": 50, "items": _faq_item},
}, ["items"])
# Stanford-style campus footage / cinematic video showcase.
# video_id accepts a host id OR a full YouTube/Vimeo watch/embed URL.
_VIDEO_ID = {"type": "string", "pattern": "^[A-Za-z0-9_-]{1,64}$"}
_VIDEO_URL = {
    "type": "string",
    "maxLength": 2000,
    "pattern": (
        r"^https?://(?:"
        r"(?:(?:www\.|m\.)?(?:youtube\.com|youtube-nocookie\.com)/(?:watch\?[^\s\\]*|embed/[A-Za-z0-9_-]+[^\s\\]*|shorts/[A-Za-z0-9_-]+[^\s\\]*|live/[A-Za-z0-9_-]+[^\s\\]*))"
        r"|youtu\.be/[A-Za-z0-9_-]+[^\s\\]*"
        r"|(?:www\.)?vimeo\.com/[0-9]+[^\s\\]*"
        r"|player\.vimeo\.com/video/[0-9]+[^\s\\]*"
        r")$"
    ),
}
_POSTER_URL = {"type": "string", "maxLength": 2000, "pattern": r"^https?://[^/\s\\?#]+[^\s\\]*$"}
PROFILES["video_showcase"] = obj({
    "provider": {"enum": ["youtube", "vimeo"]},
    "video_id": {"oneOf": [_VIDEO_ID, _VIDEO_URL]},
    "title": TEXT,
    "subtitle": {"type": "string", "maxLength": 1200},
    "href": HREF,
    "asset_id": ASSET,
    "poster_url": _POSTER_URL,
    "alt": {"type": "string", "maxLength": 255},
    "autoplay": {"type": "boolean"},
    "muted": {"type": "boolean"},
    "loop": {"type": "boolean"},
    "show_controls": {"type": "boolean"},
    "show_captions": {"type": "boolean"},
    "overlay_opacity": {"type": "integer", "minimum": 0, "maximum": 90},
    "overlay_color": HEX_COLOUR,
    "text_position": {"enum": ["bottom_left", "bottom_center", "center", "bottom_right"]},
    "height": {"enum": ["compact", "medium", "tall", "cinematic", "screen"]},
    "title_size": {"enum": ["sm", "md", "lg", "xl", "display"]},
    "title_weight": {"enum": [500, 600, 700, 800]},
    "radius": {"enum": ["none", "sm", "md", "lg"]},
    "play_label": TEXT,
}, ["provider", "video_id", "title"])
RATIOS = [[100], [50, 50], [60, 40], [40, 60], [70, 30], [30, 70], [75, 25], [25, 75], [1, 1, 1]]


def build_schema():
    gap = {"enum": ["none", "sm", "md", "lg"]}
    style = presentation_schema()
    # Desktop is the base surface. Only tablet/mobile may carry explicit overrides;
    # omitting a key inherits the next wider resolved value. Reset removes the key.
    section_override = obj({"stack": {"type": "boolean"}, "gap": gap}, [])
    widget_override = obj({"gap": gap}, [])
    section_responsive = obj({"tablet": section_override, "mobile": section_override}, [])
    widget_responsive = obj({"tablet": widget_override, "mobile": widget_override}, [])
    leaves = [obj({"id": ID, "type": {"const": name}, "props": PROFILES[profile], "style": style,
                   "responsive": widget_responsive},
                  ["id", "type", "props"]) for name, profile in CATALOG.items()]
    column = obj({"id": ID, "type": {"const": "column"}, "style":style,
                  "children": {"type": "array", "maxItems": 50, "items": {"oneOf": leaves}}}, ["id","type","children"])
    row = obj({"id": ID, "type": {"const": "section"}, "ratios": {"type":"array","minItems":1,"maxItems":6,"items":{"type":"integer","minimum":1,"maximum":100}},
               "columns": {"type": "array", "minItems": 1, "maxItems": 6, "items": column},
               "style": style, "responsive": section_responsive},
              ["id", "type", "ratios", "columns"])
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": "UoG visual layout v1",
            **obj({"schema_version": {"const": 1}, "rows": {"type": "array", "maxItems": 50, "items": row},
                   "settings":obj({"show_title":{"type":"boolean"},"content_width":{"enum":["compact","standard","wide","extra_wide","full","reading"]},"bleed":{"type":"boolean"},"chrome":{"enum":["global","none"]}},[])},["schema_version","rows"]),
            "x-limits": {"max_nodes": 200, "max_depth": 4, "max_bytes": 262144},
            "x-breakpoints": {
                "tokens": ["desktop", "tablet", "mobile"],
                "widths": {"desktop": 1280, "tablet": 768, "mobile": 390},
                "ranges": {"mobile": {"max": 767}, "tablet": {"min": 768, "max": 1279}, "desktop": {"min": 1280}},
                "stack_default_min_width": 900,
                "override_tokens": ["tablet", "mobile"],
                "section_properties": ["stack", "gap"],
                "widget_properties": ["gap"],
            },
            "x-registry": [{"type": name, "label": (
                "Feature / Content Showcase" if name == "features"
                else "Profile / People" if name == "people"
                else "Collapsible Content" if name == "collapsible"
                else "FAQ" if name == "faq"
                else "Video Showcase" if name == "video_showcase"
                else name.replace("_", " ").title()
            ), "profile": profile} for name, profile in CATALOG.items()]}


def fixture():
    return {"schema_version": 1, "rows": [{"id": "section-1", "type": "section", "ratios": [1, 1, 1], "columns": [
        {"id": "column-1", "type": "column", "children": [{"id": "heading-1", "type": "headline", "props": {"text": "Our university", "level": 2}}]},
        {"id": "column-2", "type": "column", "children": [{"id": "slider-1", "type": "image_slider", "props": {"items": [{"id": "slide-1", "asset_id": "00000000-0000-4000-8000-000000000001", "alt": "Campus", "caption": "Campus life"}]}}]},
        {"id": "column-3", "type": "column", "children": [{"id": "text-1", "type": "editor", "props": {"html": "<p>Study and research</p>"}}]},
    ]}]}


# Preserve existing token documents while allowing arbitrary safe RGB colours.
for field in ("panel_tone","heading_color","curve_border"):
    PROFILES["hero"]["properties"][field]={"oneOf":[PROFILES["hero"]["properties"][field],HEX_COLOUR]}

def ts_type(schema):
    if "oneOf" in schema: return " | ".join(ts_type(item) for item in schema["oneOf"])
    if "const" in schema: return json.dumps(schema["const"])
    if "enum" in schema: return " | ".join(json.dumps(v) for v in schema["enum"])
    kind=schema.get("type")
    if kind=="object":
        return "{ " + "; ".join(key + ("" if key in schema.get("required",[]) else "?") + ": " + ts_type(value) for key,value in schema["properties"].items()) + " }"
    if kind=="array": return "Array<" + ts_type(schema["items"]) + ">"
    return {"string":"string","integer":"number","number":"number","boolean":"boolean"}[kind]


def types_source():
    lines=["// Generated by scripts/generate_layout_contract.py; do not edit.", "export interface WidgetPropsMap {"]
    lines += ["  " + name + ": " + ts_type(PROFILES[profile]) + ";" for name,profile in CATALOG.items()]
    lines += ["}", "export type WidgetType = keyof WidgetPropsMap;",
      'export type GapToken = "none" | "sm" | "md" | "lg";',
      'export type LayoutBreakpoint = "desktop" | "tablet" | "mobile";',
      'export type LayoutOverrideBreakpoint = "tablet" | "mobile";',
      'export type LayoutStyle = ' + ts_type(build_schema()["properties"]["rows"]["items"]["properties"]["style"]) + ';',
      'export interface SectionResponsiveOverride { stack?: boolean; gap?: GapToken }',
      'export interface WidgetResponsiveOverride { gap?: GapToken }',
      'export type SectionResponsive = Partial<Record<LayoutOverrideBreakpoint, SectionResponsiveOverride>>;',
      'export type WidgetResponsive = Partial<Record<LayoutOverrideBreakpoint, WidgetResponsiveOverride>>;',
      'export type WidgetNode = { [K in WidgetType]: { id: string; type: K; props: WidgetPropsMap[K]; style?: LayoutStyle; responsive?: WidgetResponsive } }[WidgetType];',
      'export interface LayoutColumn { id: string; type: "column"; style?: LayoutStyle; children: WidgetNode[] }',
      'export type ColumnRatios = number[];',
      'export interface LayoutSection { id: string; type: "section"; ratios: ColumnRatios; columns: LayoutColumn[]; style?: LayoutStyle; responsive?: SectionResponsive }',
      'export interface VisualLayout { schema_version: 1; rows: LayoutSection[]; settings?: ' + ts_type(build_schema()["properties"]["settings"]) + ' }']
    return "\n".join(lines)+"\n"


def example(schema):
    if "const" in schema: return schema["const"]
    if "enum" in schema: return schema["enum"][0]
    if "oneOf" in schema: return example(schema["oneOf"][0])
    kind=schema.get("type")
    if kind=="object": return {key:example(value) for key,value in schema["properties"].items() if key in schema["required"]}
    if kind=="array": return [example(schema["items"]) for _ in range(max(1,schema.get("minItems",1)))]
    if kind in ("integer","number"): return schema.get("minimum",1)
    if kind=="boolean": return False
    if schema == ID: return "item-example"
    if schema == ASSET: return MEDIA_SAMPLE["asset_id"]
    if schema == HREF: return "/about"
    if schema == EMAIL: return "name@example.edu"
    if schema == WEBSITE: return "/about"
    if schema == SOCIAL: return "https://example.edu"
    if "pattern" in schema and "T" in schema["pattern"]: return "2030-01-01T00:00:00Z"
    return "example"


def main():
    parser = argparse.ArgumentParser(); parser.add_argument("--check", action="store_true"); args = parser.parse_args()
    valid = fixture(); cases = [{"name": "three-column-slider", "valid": True, "layout": valid}]
    for name, change in [("unknown-widget", lambda d: d["rows"][0]["columns"][0]["children"][0].update(type="unknown")),
                         ("duplicate-id", lambda d: d["rows"][0]["columns"][1].update(id="column-1")),
                         ("nested-section", lambda d: d["rows"][0]["columns"][0]["children"].append(copy.deepcopy(d["rows"][0]))),
                         ("excessive-items", lambda d: d["rows"][0]["columns"][1]["children"][0]["props"].update(items=[{"id": f"slide-{i}", **MEDIA_SAMPLE} for i in range(51)])),
                         ("unsupported-version", lambda d: d.update(schema_version=99)),
                         ("ratio-column-mismatch", lambda d: d["rows"][0].update(ratios=[60, 40])),
                         ("unsafe-link", lambda d: d["rows"][0]["columns"][0]["children"].append({"id":"bad-link","type":"button","props":{"label":"Bad","href":"javascript:alert(1)"}})),
                         ("unsafe-style", lambda d: d["rows"][0].update(style={"background":"url(evil)"})),
                         ("unknown-breakpoint", lambda d: d["rows"][0].update(responsive={"desktop":{"gap":"sm"}})),
                         ("unknown-responsive-property", lambda d: d["rows"][0].update(responsive={"mobile":{"padding":"lg"}})),
                         ("widget-stack-forbidden", lambda d: d["rows"][0]["columns"][0]["children"][0].update(responsive={"mobile":{"stack":True}}))]:
        sample = copy.deepcopy(valid); change(sample); cases.append({"name": name, "valid": False, "layout": sample})
    # Valid mobile spacing override on a section; tablet stacking override on multi-column row.
    spaced = copy.deepcopy(valid)
    spaced["rows"][0]["style"] = {"gap": "md"}
    spaced["rows"][0]["responsive"] = {"mobile": {"gap": "lg"}, "tablet": {"stack": True}}
    for count in (4, 5, 6, 7):
        wide = copy.deepcopy(spaced)
        row = wide["rows"][0]
        row["ratios"] = [2] + [1] * (count - 1)
        row["columns"].extend({"id":f"extra-{i}", "type":"column", "style":{"vertical_align":"center","min_height":120}, "children":[]} for i in range(count-3))
        cases.append({"name":f"weighted-{count}-columns","valid":count<=6,"layout":wide})
    spaced["rows"][0]["columns"][0]["children"][0]["style"] = {"gap": "sm"}
    spaced["rows"][0]["columns"][0]["children"][0]["responsive"] = {"mobile": {"gap": "none"}}
    cases.append({"name": "responsive-spacing-stack", "valid": True, "layout": spaced})
    # A Page may deliberately opt out of the global header and footer.
    chrome_free = copy.deepcopy(valid)
    chrome_free["settings"] = {"chrome": "none", "content_width": "standard"}
    cases.append({"name": "page-chrome-none", "valid": True, "layout": chrome_free})
    unknown_chrome = copy.deepcopy(valid)
    unknown_chrome["settings"] = {"chrome": "page"}
    cases.append({"name": "unknown-chrome-setting", "valid": False, "layout": unknown_chrome})
    for widget_type, profile in CATALOG.items():
        doc={"schema_version":1,"rows":[{"id":"row-1","type":"section","ratios":[100],"columns":[{"id":"column-1","type":"column","children":[{"id":"widget-1","type":widget_type,"props":example(PROFILES[profile])}]}]}]}
        cases.append({"name":"catalog-"+widget_type,"valid":True,"layout":doc})
    stats = copy.deepcopy(next(case["layout"] for case in cases if case["name"] == "catalog-features"))
    props = stats["rows"][0]["columns"][0]["children"][0]["props"]
    props.update(presentation="statistics", columns=6, animate=True, preset="navy", items=[
        {"id":"ratio","title":"Retention","value":"97.50","suffix":"%","icon":"school","href":"/about"},
        {"id":"legacy","title":"45,000","text":"Students"},
    ])
    mixed=copy.deepcopy(stats)
    card=mixed["rows"][0]["columns"][0]["children"][0]
    card["style"]={"width_percent":85,"overlap":72}
    card["props"]={"presentation":"showcase","design":"strip","items":[
        {"id":"students","title":"Students","icon":"people","media_mode":"icon"},
        {"id":"library","title":"Library","asset_id":MEDIA_SAMPLE["asset_id"],"icon":"book","media_mode":"both"}]}
    cases.append({"name":"mixed-card-strip","valid":True,"layout":mixed})
    for field,number in (("overlap",201),("width_percent",0)):
        bad=copy.deepcopy(mixed)
        bad["rows"][0]["columns"][0]["children"][0]["style"][field]=number
        cases.append({"name":"invalid-"+field,"valid":False,"layout":bad})
    cases.append({"name":"statistics", "valid":True,"layout":copy.deepcopy(stats)})
    for key, bad in [("columns",7),("duration_ms",10000),("number_color","url(x)"),("asset_id","foreign")]:
        cases.append({"name":"statistics-invalid-"+key,"valid":False,"layout":copy.deepcopy(stats)})
        cases[-1]["layout"]["rows"][0]["columns"][0]["children"][0]["props"][key] = bad
    for key, bad in [("value","1e30"),("href","javascript:alert(1)")]:
        cases.append({"name":"statistics-invalid-"+key,"valid":False,"layout":copy.deepcopy(stats)})
        cases[-1]["layout"]["rows"][0]["columns"][0]["children"][0]["props"]["items"][0][key] = bad
    for filename, value in [("layout-v1.schema.json", build_schema()), ("fixtures.json", cases)]:
        content = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
        for folder in ["backend/apps/cms/schemas/layout", "frontend/packages/types/src/layout"]:
            path = ROOT / folder / filename
            if args.check:
                if not path.exists() or path.read_text(encoding="utf-8") != content: raise SystemExit(f"Contract artifact drift: {path}")
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")

    if args.check:
        frozen = ROOT / "backend/apps/cms/migrations/0137_layout_schema.json"
        if json.loads(frozen.read_text(encoding="utf-8")) != build_schema(): raise SystemExit("Frozen migration schema drift")
    types_path=ROOT / "frontend/packages/types/src/layout/generated.ts"
    content=types_source()
    if args.check:
        if types_path.read_text(encoding="utf-8") != content: raise SystemExit("Generated layout types drift")
    else: types_path.write_text(content,encoding="utf-8")


MEDIA_SAMPLE = {"asset_id": "00000000-0000-4000-8000-000000000001", "alt": "Campus", "caption": "Campus life"}
if __name__ == "__main__": main()
