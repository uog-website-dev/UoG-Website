import type { VisualLayout, WidgetNode } from "./generated";

const RICH_TEXT_TYPES = new Set(["heading", "paragraph", "list"]);
const IMAGE_REF = /^sites\/[0-9]+\/assets\/([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function assetId(ref: unknown, path: string): string {
  const match = IMAGE_REF.exec(String(ref ?? ""));
  if (!match) throw new Error(`Legacy image at ${path} needs a canonical Media asset before visual-layout import.`);
  return match[1]!.replace(/^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/, "$1-$2-$3-$4-$5");
}

function paragraphHtml(block: Record<string, unknown>): string {
  if (typeof block.html === "string" && block.html.trim()) return block.html;
  const text = typeof block.text === "string" ? block.text.trim() : "";
  return text ? `<p>${escapeHtml(text)}</p>` : "<p><br></p>";
}

function listHtml(block: Record<string, unknown>): string {
  const items = Array.isArray(block.items) ? block.items : [];
  const tag = block.style === "ordered" ? "ol" : "ul";
  return `<${tag}>${items.map((item) => `<li>${escapeHtml(String(item))}</li>`).join("")}</${tag}>`;
}

function headingHtml(block: Record<string, unknown>): string {
  const level = block.level === 3 || block.level === 4 ? block.level : 2;
  return `<h${level}>${escapeHtml(String(block.text ?? ""))}</h${level}>`;
}

/** Explicit import adapter. Reading a legacy Page never rewrites its payload. */
export function adaptLegacyBlocks(blocks: readonly Record<string, unknown>[]): VisualLayout {
  const reserved = new Set<string>();
  const collect = (nodes: readonly Record<string, unknown>[]) => {
    for (const node of nodes) {
      if (typeof node.id === "string") reserved.add(node.id);
      if (Array.isArray(node.children)) collect(node.children);
    }
  };
  collect(blocks);
  const issued = new Set<string>();
  const id = (hint: string, original?: unknown) => {
    if (typeof original === "string" && !issued.has(original)) {
      issued.add(original);
      return original;
    }
    let result = `legacy:${hint}`;
    while (reserved.has(result) || issued.has(result)) result += ":copy";
    issued.add(result);
    return result;
  };
  const rows: VisualLayout["rows"] = [];
  const pushRow = (path: string, ratios: number[], columns: VisualLayout["rows"][number]["columns"]) => {
    rows.push({ id: id(`${path}.row`), type: "section", ratios, columns });
  };
  const pushWidget = (path: string, widget: WidgetNode) => {
    let row = rows[rows.length - 1];
    if (!row || row.columns.length !== 1 || row.columns[0]!.children.length >= 50) {
      row = { id: id(`${path}.row`), type: "section", ratios: [100], columns: [{ id: id(`${path}.column`), type: "column", children: [] }] };
      rows.push(row);
    }
    row.columns[0]!.children.push(widget);
  };

  const visit = (nodes: readonly Record<string, unknown>[], prefix: string) => {
    for (let index = 0; index < nodes.length; index += 1) {
      const block = nodes[index]!;
      const path = `${prefix}.${index}`;
      if (block.type === "section" && Array.isArray(block.children)) {
        if (typeof block.heading === "string") visit([{ type: "heading", text: block.heading, level: 2 }], `${path}.heading`);
        visit(block.children, `${path}.children`);
        continue;
      }
      if (block.type === "image") {
        const images: { path: string; block: Record<string, unknown> }[] = [];
        while (index < nodes.length && nodes[index]?.type === "image" && images.length < 6) {
          images.push({ path: `${prefix}.${index}`, block: nodes[index]! });
          index += 1;
        }
        index -= 1;
        if (images.length === 1) {
          const only = images[0]!;
          pushWidget(only.path, {
            id: id(`${only.path}.widget`, only.block.id),
            type: "image",
            props: { asset_id: assetId(only.block.ref, only.path), alt: String(only.block.alt ?? "") },
          });
          continue;
        }
        const ratios = images.map(() => Math.floor(100 / images.length));
        ratios[ratios.length - 1]! += 100 - ratios.reduce((sum, value) => sum + value, 0);
        pushRow(
          path,
          ratios,
          images.map((image) => ({
            id: id(`${image.path}.column`),
            type: "column" as const,
            children: [{
              id: id(`${image.path}.widget`, image.block.id),
              type: "image" as const,
              props: { asset_id: assetId(image.block.ref, image.path), alt: String(image.block.alt ?? "") },
            }],
          })),
        );
        continue;
      }
      if (RICH_TEXT_TYPES.has(String(block.type))) {
        const parts: string[] = [];
        const firstId = block.id;
        while (index < nodes.length && RICH_TEXT_TYPES.has(String(nodes[index]?.type))) {
          const current = nodes[index]!;
          if (current.type === "heading") parts.push(headingHtml(current));
          else if (current.type === "list") parts.push(listHtml(current));
          else parts.push(paragraphHtml(current));
          index += 1;
          if (parts.join("").length >= 18000) break;
        }
        index -= 1;
        let html = parts.join("") || "<p><br></p>";
        if (html.length > 20000) html = `${html.slice(0, 19990)}</p>`;
        pushWidget(path, {
          id: id(`${path}.widget`, firstId),
          type: "editor",
          props: { html },
        });
        continue;
      }
      const nodeId = id(`${path}.widget`, block.id);
      let widget: WidgetNode;
      if (block.type === "button") widget = { id: nodeId, type: "button", props: { label: String(block.label ?? ""), href: String(block.href ?? "") } };
      else if (block.type === "slider" || block.type === "gallery") {
        const values = block[block.type === "slider" ? "slides" : "images"];
        if (!Array.isArray(values)) throw new Error(`Invalid legacy media at ${path}.`);
        widget = { id: nodeId, type: block.type === "slider" ? "image_slider" : "image_grid", props: { items: values.map((item) => ({ id: item.id, asset_id: item.asset_id, alt: item.alt, caption: item.caption || item.alt || "Image" })) } };
      } else throw new Error(`Unsupported legacy block at ${path}.`);
      pushWidget(path, widget);
    }
  };
  visit(blocks, "blocks");
  return { schema_version: 1, rows };
}
