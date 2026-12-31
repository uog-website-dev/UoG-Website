/**
 * Convert between the shared WYSIWYG HTML body and CMS Page blocks.
 *
 * Page and Post create/edit forms share one RichTextEditor. Posts persist the
 * HTML as `editor_document`; Pages convert to/from the existing block list so
 * public rendering stays unchanged. Complex Page layouts remain in the Visual
 * Builder — this path only covers the simple content column.
 */
import { normalizeArticleDocument } from "@uog/ui";
import type { SitePageBlock } from "@/app/sites/page-actions";
import { assetIdFromImageRef, imageRefForAsset } from "@/sites/site-image-field";

const MAX_HEADING = 400;
const MAX_LIST_ITEMS = 50;
const MAX_LIST_ITEM = 1_200;
const MAX_ALT = 255;

/** Block types the shared Rich Text Editor owns (leading run on a Page). */
const RICH_TEXT_BLOCK_TYPES = new Set(["paragraph", "heading", "list", "image"]);

function textOf(node: Node): string {
  return (node.textContent ?? "").replace(/\s+/g, " ").trim();
}

function paragraphFor(element: Element): SitePageBlock | null {
  if (!textOf(element)) return null;
  return { type: "paragraph", html: element.outerHTML };
}

function headingFor(element: Element): SitePageBlock | null {
  const text = textOf(element).slice(0, MAX_HEADING);
  if (!text) return null;
  const raw = Number(element.tagName.slice(1));
  const level = raw === 3 || raw === 4 ? raw : 2;
  const style = element.getAttribute("style")?.trim() ?? "";
  if (element.childElementCount || /text-align\s*:/i.test(style)) {
    const alignment = style ? ` style="${escapeAttr(style)}"` : "";
    return { type: "paragraph", html: `<h${level}${alignment}>${element.innerHTML}</h${level}>` };
  }
  return { type: "heading", level, text };
}

function listFor(element: Element): SitePageBlock | null {
  const items = Array.from(element.querySelectorAll(":scope > li"))
    .map((item) => textOf(item).slice(0, MAX_LIST_ITEM))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS);
  if (items.length === 0) return null;
  return {
    type: "list",
    style: element.tagName.toLowerCase() === "ol" ? "ordered" : "unordered",
    items,
  };
}

function imageFor(element: Element, siteId: number): SitePageBlock | null {
  const assetId = element.getAttribute("data-asset-id")?.trim() ?? "";
  if (!assetId) return null;
  const alt = (element.getAttribute("alt") ?? "").trim().slice(0, MAX_ALT) || "Image";
  const style = (element.getAttribute("style") ?? "").trim();
  return {
    type: "image",
    ref: imageRefForAsset(siteId, assetId),
    alt,
    ...(style ? { style } : {}),
  };
}

export function isRichTextPageBlock(block: SitePageBlock): boolean {
  return RICH_TEXT_BLOCK_TYPES.has(block.type);
}

/**
 * Top-level nodes become blocks in reading order. A leading inline run (for
 * example bare text or a lone link) is wrapped in a paragraph so it is not
 * dropped.
 */
export function richTextBlocksFromHtml(html: string, siteId: number): SitePageBlock[] {
  if (!html.trim() || typeof DOMParser === "undefined") return [];
  const document = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const blocks: SitePageBlock[] = [];
  for (const node of Array.from(document.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = textOf(node);
      if (value) blocks.push({ type: "paragraph", html: `<p>${escapeHtml(value)}</p>` });
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      const heading = headingFor(element);
      if (heading) blocks.push(heading);
    } else if (tag === "ul" || tag === "ol") {
      const aligned = /text-align\s*:/i.test(element.getAttribute("style") ?? "")
        || Array.from(element.querySelectorAll(":scope > li")).some((item) => /text-align\s*:/i.test(item.getAttribute("style") ?? ""));
      if (aligned || element.querySelector("li > *")) {
        blocks.push({ type: "paragraph", html: element.outerHTML });
      } else {
        const list = listFor(element);
        if (list) blocks.push(list);
      }
    } else if (tag === "img") {
      const image = imageFor(element, siteId);
      if (image) blocks.push(image);
    } else if (tag === "table") {
      blocks.push({ type: "paragraph", html: element.outerHTML });
    } else if (tag === "p" || tag === "div" || tag === "blockquote") {
      const images = Array.from(element.querySelectorAll(":scope > img"));
      if (images.length && !textOf(element)) {
        for (const image of images) {
          const block = imageFor(image, siteId);
          if (block) blocks.push(block);
        }
        continue;
      }
      const paragraph = paragraphFor(element);
      if (paragraph) blocks.push(paragraph);
    } else {
      const label = textOf(element);
      if (label) blocks.push({ type: "paragraph", html: `<p>${element.outerHTML}</p>` });
    }
  }
  return blocks.map((block, index) => {
    if (block.type !== "paragraph" || !block.html || blocks[index - 1]?.type !== "image") return block;
    if (/clear\s*:/i.test(block.html)) return block;
    if (/^<p\b[^>]*style="/i.test(block.html)) {
      return { ...block, html: block.html.replace(/style="/i, 'style="clear: both; ') };
    }
    if (/^<p\b/i.test(block.html)) {
      return { ...block, html: block.html.replace(/^<p\b/i, '<p style="clear: both"') };
    }
    return block;
  });
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const EDITOR_BLOCK_TYPES = new Set(["heading", "paragraph", "list", "image", "button", "section"]);

function htmlFromPageBlock(block: SitePageBlock, siteId: number): string {
  if (block.type === "heading" && block.text) {
    const level = block.level === 3 || block.level === 4 ? block.level : 2;
    return `<h${level}>${escapeHtml(block.text)}</h${level}>`;
  }
  if (block.type === "paragraph" && block.html) return block.html;
  if (block.type === "paragraph" && block.text) return `<p>${escapeHtml(block.text)}</p>`;
  if (block.type === "list" && block.items?.length) {
    const tag = block.style === "ordered" ? "ol" : "ul";
    const items = block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
    return `<${tag}>${items}</${tag}>`;
  }
  if (block.type === "image" && block.ref) {
    const assetId = assetIdFromImageRef(block.ref, siteId);
    if (!assetId) return "";
    const alt = (block.alt ?? "Image").slice(0, MAX_ALT);
    const style = block.style?.trim() ? ` style="${escapeAttr(block.style.trim())}"` : "";
    return `<img data-asset-id="${escapeAttr(assetId)}" data-node-id="${crypto.randomUUID()}" alt="${escapeAttr(alt)}"${style}>`;
  }
  if (block.type === "button" && block.label) {
    const href = (block.href ?? "/").trim() || "/";
    return `<p><a href="${escapeAttr(href)}">${escapeHtml(block.label)}</a></p>`;
  }
  if (block.type === "section") {
    const heading = block.heading?.trim() ? `<h2>${escapeHtml(block.heading.trim())}</h2>` : "";
    return `${heading}${htmlFromPageBlocks(block.children ?? [], siteId)}`;
  }
  return "";
}

function isRowImage(block: SitePageBlock): boolean {
  return block.type === "image" && /display:\s*inline-block/i.test(block.style ?? "");
}

/** Rebuild editor HTML from Page or Post blocks the rich-text editor can show. */
export function htmlFromPageBlocks(blocks: SitePageBlock[], siteId: number): string {
  const parts: string[] = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (isRowImage(block) && isRowImage(blocks[index + 1] ?? { type: "paragraph" })) {
      const images: string[] = [];
      while (index < blocks.length && isRowImage(blocks[index]!)) {
        images.push(htmlFromPageBlock(blocks[index]!, siteId));
        index += 1;
      }
      index -= 1;
      parts.push(`<p style="text-align: center">${images.join("")}</p>`);
      continue;
    }
    parts.push(htmlFromPageBlock(block, siteId));
  }
  return parts.join("");
}

/** True when a Page still has sliders, galleries or other layout blocks. */
export function pageBlocksNeedBuilder(blocks: SitePageBlock[] | undefined): boolean {
  for (const block of blocks ?? []) {
    if (!EDITOR_BLOCK_TYPES.has(block.type)) return true;
    if (block.children && pageBlocksNeedBuilder(block.children)) return true;
  }
  return false;
}

/**
 * Split a Page's blocks into the shared editor body (leading rich-text run)
 * and remaining structured blocks (buttons, sections, sliders, galleries).
 * Matches the create-form save order: rich HTML first, extras after.
 */
export function splitPageBlocksForEditor(
  blocks: SitePageBlock[],
  siteId: number,
): { html: string; structured: SitePageBlock[] } {
  let cut = 0;
  while (cut < blocks.length && isRichTextPageBlock(blocks[cut]!)) cut += 1;
  return {
    html: htmlFromPageBlocks(blocks.slice(0, cut), siteId),
    structured: blocks.slice(cut),
  };
}

type VisualNode = {
  type?: string;
  props?: Record<string, unknown>;
  columns?: VisualNode[];
  children?: VisualNode[];
  rows?: VisualNode[];
  items?: unknown[];
};

function paragraph(text: string): string {
  const value = text.replace(/\s+/g, " ").trim();
  return value ? `<p>${escapeHtml(value)}</p>` : "";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function imageTag(assetId: unknown, alt: unknown): string {
  if (typeof assetId !== "string" || !UUID.test(assetId.trim())) return "";
  const label = typeof alt === "string" && alt.trim() ? alt.trim().slice(0, MAX_ALT) : "Image";
  return `<img data-asset-id="${escapeAttr(assetId.trim())}" data-node-id="${crypto.randomUUID()}" alt="${escapeAttr(label)}">`;
}

/**
 * Make converted HTML acceptable to the shared Page editor. Visual Builder
 * portraits and older images often lack the placement id the editor requires,
 * and a rejected document leaves the content box blank.
 */
export function prepareEditorHtml(html: string): string {
  if (!html.trim()) return "";
  let next = html;
  if (typeof DOMParser !== "undefined") {
    const document = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    const seen = new Set<string>();
    for (const image of Array.from(document.body.querySelectorAll("img"))) {
      const assetId = image.getAttribute("data-asset-id")?.trim() ?? "";
      if (!UUID.test(assetId)) {
        image.remove();
        continue;
      }
      let nodeId = image.getAttribute("data-node-id")?.trim() ?? "";
      if (!UUID.test(nodeId) || seen.has(nodeId.toLowerCase())) {
        nodeId = crypto.randomUUID();
        image.setAttribute("data-node-id", nodeId);
      }
      seen.add(nodeId.toLowerCase());
      if (!(image.getAttribute("alt") ?? "").trim()) image.setAttribute("alt", "Image");
    }
    next = document.body.innerHTML;
  }
  try {
    return normalizeArticleDocument({ schema_version: 1, html: next }).html;
  } catch {
    const text = next.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return text ? `<p>${escapeHtml(text)}</p>` : "";
  }
}

function textField(props: Record<string, unknown>, key: string): string {
  return typeof props[key] === "string" ? props[key] : "";
}

function widgetHtml(node: VisualNode): string {
  const props = node.props ?? {};
  const type = node.type ?? "";
  if (type === "editor" && typeof props.html === "string") return props.html;
  if (type === "headline") {
    const level = props.level === 3 || props.level === 4 ? props.level : 2;
    const text = textField(props, "text");
    return text ? `<h${level}>${escapeHtml(text)}</h${level}>` : "";
  }
  if (type === "image" || type === "hero_image") {
    return [
      imageTag(props.asset_id, props.alt),
      textField(props, "title") ? `<h2>${escapeHtml(textField(props, "title"))}</h2>` : "",
      paragraph(textField(props, "text")),
      paragraph(textField(props, "caption")),
    ].join("");
  }
  if (type === "button") {
    const label = textField(props, "label");
    const href = textField(props, "href");
    return label ? `<p><a href="${escapeAttr(href || "/")}">${escapeHtml(label)}</a></p>` : "";
  }
  if (type === "people") {
    const parts = [textField(props, "heading") ? `<h2>${escapeHtml(textField(props, "heading"))}</h2>` : "", paragraph(textField(props, "subtitle"))];
    for (const item of Array.isArray(props.items) ? props.items : []) {
      if (!item || typeof item !== "object") continue;
      const person = item as Record<string, unknown>;
      if (person.enabled === false) continue;
      parts.push(imageTag(person.asset_id, person.alt || person.name));
      if (typeof person.name === "string") parts.push(`<h3>${escapeHtml(person.name)}</h3>`);
      for (const key of ["title", "rank", "department", "qualification", "bio", "email", "phone", "mobile", "office", "building", "address", "website"]) {
        parts.push(paragraph(typeof person[key] === "string" ? person[key] : ""));
      }
      for (const link of Array.isArray(person.links) ? person.links : []) {
        if (!link || typeof link !== "object") continue;
        const social = link as Record<string, unknown>;
        const label = typeof social.platform === "string" ? social.platform : "Link";
        const href = typeof social.url === "string" ? social.url : "";
        if (href) parts.push(`<p><a href="${escapeAttr(href)}">${escapeHtml(label)}</a></p>`);
      }
    }
    return parts.join("");
  }
  const parts: string[] = [];
  for (const key of ["heading", "title", "subtitle", "text", "caption"]) {
    const value = textField(props, key);
    if (!value) continue;
    parts.push(key === "heading" || key === "title" ? `<h2>${escapeHtml(value)}</h2>` : paragraph(value));
  }
  if (typeof props.html === "string") parts.push(props.html);
  parts.push(imageTag(props.asset_id, props.alt));
  for (const item of Array.isArray(props.items) ? props.items : []) {
    if (!item || typeof item !== "object") continue;
    const row = item as VisualNode & Record<string, unknown>;
    if (row.type && (row.props || row.children)) {
      parts.push(widgetHtml(row));
      for (const child of row.children ?? []) parts.push(widgetHtml(child));
      continue;
    }
    parts.push(imageTag(row.asset_id, row.alt));
    for (const key of ["title", "name", "label", "caption", "text"]) {
      parts.push(paragraph(typeof row[key] === "string" ? row[key] : ""));
    }
    for (const child of row.children ?? []) parts.push(widgetHtml(child));
  }
  return parts.join("");
}

function walkVisual(node: VisualNode | undefined, parts: string[]) {
  if (!node) return;
  if (node.props || (node.type && node.type !== "section" && node.type !== "column")) parts.push(widgetHtml(node));
  for (const child of node.rows ?? []) walkVisual(child, parts);
  for (const child of node.columns ?? []) walkVisual(child, parts);
  for (const child of node.children ?? []) walkVisual(child, parts);
}

/** Readable Page-editor HTML extracted from a Visual Builder document. */
export function htmlFromVisualLayout(layout: unknown): string {
  if (!layout || typeof layout !== "object") return "";
  const parts: string[] = [];
  walkVisual(layout as VisualNode, parts);
  return parts.filter(Boolean).join("");
}

/** Visual Builder content prepared for the normal Page editor. */
export function editorHtmlFromVisualLayout(layout: unknown): string {
  return prepareEditorHtml(htmlFromVisualLayout(layout));
}

/** Page blocks prepared for the shared rich-text editor. */
export function editorHtmlFromPageBlocks(blocks: SitePageBlock[] | undefined, siteId: number): string {
  return prepareEditorHtml(htmlFromPageBlocks(blocks ?? [], siteId));
}

/**
 * Load an older Post into the shared editor. Existing records stay unchanged
 * until the editor saves an article document.
 */
export function editorHtmlFromLegacyPost(post: {
  editor_document?: { html?: string } | null;
  content?: string;
  blocks?: SitePageBlock[];
}, siteId: number): string {
  if (post.editor_document?.html) return prepareEditorHtml(post.editor_document.html);
  if (post.blocks?.length) return editorHtmlFromPageBlocks(post.blocks, siteId);
  const content = (post.content ?? "").trim();
  if (!content) return "";
  if (/<[a-z][\s\S]*>/i.test(content)) return prepareEditorHtml(content);
  return prepareEditorHtml(`<p>${escapeHtml(content).replace(/\n/g, "<br>")}</p>`);
}

/** True when the body has no visible text and no image. */
export function richTextIsEmpty(html: string): boolean {
  if (/<(?:img|table)\b/i.test(html)) return false;
  return !html || !html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
