import schemaData from "./layout-v1.schema.json";
import type { VisualLayout } from "./generated";
export type {
  VisualLayout, WidgetNode, WidgetType, WidgetPropsMap, LayoutSection, LayoutColumn, LayoutStyle,
  GapToken, LayoutBreakpoint, LayoutOverrideBreakpoint, SectionResponsive, SectionResponsiveOverride,
  WidgetResponsive, WidgetResponsiveOverride,
} from "./generated";
export {
  LAYOUT_BREAKPOINT_WIDTHS, LAYOUT_BREAKPOINT_RANGES, LAYOUT_STACK_DEFAULT_MIN_WIDTH,
  LAYOUT_OVERRIDE_BREAKPOINTS, breakpointAtWidth, resolveSectionPresentation, resolveWidgetPresentation,
  resetResponsiveProperty, setResponsiveProperty, precedenceMatrix,
} from "./responsive";
export type { ResolvedSectionPresentation, ResolvedWidgetPresentation } from "./responsive";

type Schema = { type?: string; const?: unknown; enum?: unknown[]; oneOf?: Schema[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema; minItems?: number; maxItems?: number; minLength?: number; maxLength?: number; pattern?: string; minimum?: number; maximum?: number };

/** Partners/campuses focus designs must stay valid across hot reloads of the schema JSON. */
const FEATURES_DESIGN_TOKENS = ["icon", "image", "horizontal", "vertical", "minimal", "strip", "partners", "campuses"] as const;
function ensureFeaturesDesignTokens(node: unknown): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach(ensureFeaturesDesignTokens);
    return;
  }
  const record = node as Record<string, unknown>;
  const design = record.design;
  if (design && typeof design === "object" && !Array.isArray(design)) {
    const designSchema = design as { enum?: unknown[] };
    if (Array.isArray(designSchema.enum) && designSchema.enum.includes("strip")) {
      designSchema.enum = [...FEATURES_DESIGN_TOKENS];
    }
  }
  Object.values(record).forEach(ensureFeaturesDesignTokens);
}
ensureFeaturesDesignTokens(schemaData);

export const layoutSchema = schemaData;
export const widgetRegistry = schemaData["x-registry"];
/** Sidebar adapters reuse approved Menu, Loop Grid and Recent Posts sources. */
export const sidebarWidgetRegistry = [
  { type: "menu", registryType: "menu", label: widgetRegistry.find(row => row.type === "menu")!.label },
  { type: "related_pages", registryType: "loop_grid", label: "Related Pages" },
  { type: "recent_posts", registryType: "recent_posts", label: widgetRegistry.find(row => row.type === "recent_posts")!.label },
] as const;
export type LayoutValidation = { ok: true; value: VisualLayout } | { ok: false; errors: Record<string, string[]> };
export interface VisualDraftErrorLocation {
  path: string;
  node_id: string | null;
  item_id: string | null;
  item_index: number | null;
  messages: string[];
}
export interface VisualDraftValidationDetails {
  fields: Record<string, string[]>;
  nodes: VisualDraftErrorLocation[];
}

/** Both frontends use the same generated JSON schema as the backend. */
export function validateVisualLayout(value: unknown): LayoutValidation {
  const errors: Record<string, string[]> = {};
  const reject = (path: string, message: string) => { (errors[path] ??= []).push(message); };
  try {
    const json = JSON.stringify(value);
    if (!json || new TextEncoder().encode(json).length > schemaData["x-limits"].max_bytes) return {ok:false, errors:{visual_layout:["Layout exceeds its JSON byte limit."]}};
  } catch { return {ok:false, errors:{visual_layout:["Use a bounded JSON document."]}}; }
  /** Bool-only check for scalar alternatives such as a token or a hex colour. */
  function conforms(data: unknown, schema: Schema): boolean {
    if (schema.oneOf) return schema.oneOf.some(item => conforms(data, item));
    if ("const" in schema) return data === schema.const;
    if (schema.enum) return schema.enum.some(item => JSON.stringify(item) === JSON.stringify(data));
    if (schema.type === "string") {
      if (typeof data !== "string") return false;
      return !schema.pattern || new RegExp(schema.pattern, "u").exec(data)?.[0] === data;
    }
    if (schema.type === "boolean") return typeof data === "boolean";
    if (schema.type === "integer") return typeof data === "number" && Number.isInteger(data);
    if (schema.type === "number") return typeof data === "number" && Number.isFinite(data);
    if (schema.type === "object") return data !== null && typeof data === "object" && !Array.isArray(data);
    if (schema.type === "array") return Array.isArray(data);
    return true;
  }

  function check(data: unknown, schema: Schema, path: string): void {
    const object = data !== null && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
    if (schema.oneOf) {
      const nodeSchemas = schema.oneOf.filter(item => item.properties?.type?.const !== undefined);
      if (nodeSchemas.length === schema.oneOf.length) {
        const candidate = nodeSchemas.find(item => object && item.properties?.type?.const === object.type);
        if (!candidate) reject(`${path}.type`, "Unknown widget or nested Section. Use a registered leaf widget.");
        else check(data, candidate, path);
      } else if (!schema.oneOf.some(item => conforms(data, item))) {
        reject(path, schema.oneOf.some(branch => branch.pattern === "^#[0-9A-Fa-f]{6}$")
          ? "Choose a preset or a six-digit colour (#RRGGBB)." : "Use an approved token or value.");
      }
      return;
    }
    if ("const" in schema && data !== schema.const) reject(path, "Unsupported value or schema version.");
    if (schema.enum && !schema.enum.some(item => JSON.stringify(item) === JSON.stringify(data))) reject(path, "Use an approved token or column ratio.");
    const valid: Record<string, boolean> = {object:!!object, array:Array.isArray(data), string:typeof data === "string", boolean:typeof data === "boolean", integer:typeof data === "number" && Number.isInteger(data), number:typeof data === "number" && Number.isFinite(data)};
    if (schema.type && !valid[schema.type]) {reject(path, `Expected ${schema.type}.`); return;}
    if (schema.type === "object" && object) {
      for (const key of schema.required ?? []) if (!Object.hasOwn(object,key)) reject(`${path}.${key}`,"This field is required.");
      for (const [key, child] of Object.entries(object)) {
        if (!Object.hasOwn(schema.properties ?? {},key)) reject(`${path}.${key}`,"Unsupported field.");
        else check(child,schema.properties![key]!,`${path}.${key}`);
      }
    } else if (schema.type === "array" && Array.isArray(data)) {
      if(data.length < (schema.minItems ?? 0) || data.length > (schema.maxItems ?? 200)) {reject(path,"Item count exceeds the allowed bounds.");return;}
      data.forEach((child,index)=>check(child,schema.items!,`${path}[${index}]`));
    } else if (schema.type === "string" && typeof data === "string") {
      const length = [...data].length;
      if(length < (schema.minLength ?? 0) || length > (schema.maxLength ?? 20000)) reject(path,"Text length exceeds the allowed bounds.");
      if(schema.pattern) {const match = new RegExp(schema.pattern,"u").exec(data);if(!match || match[0] !== data) reject(path, schema.pattern === "^#[0-9A-Fa-f]{6}$" ? "Use a six-digit colour (#RRGGBB)." :
        path.endsWith(".value") ? "Enter a number such as 45,000 or 97.50." :
        path.endsWith(".email") || path.endsWith(".email_alt") ? "Enter an email address such as name@uog.edu.et." :
        path.endsWith(".website") ? "Use a site path (/about), an http(s) URL, or a domain such as uog.edu.et." :
        path.includes(".links[") && path.endsWith(".url") ? "Use an https profile link. WhatsApp also accepts a phone number such as +251911234567." :
        "Invalid identifier, date or safe link.");}
      if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(data)) reject(path,"Control characters are not allowed.");
    } else if((schema.type === "number" || schema.type === "integer") && typeof data === "number") {
      if(data < (schema.minimum ?? -Infinity) || data > (schema.maximum ?? Infinity)) reject(path, data < (schema.minimum ?? -Infinity) ? `Enter at least ${schema.minimum}.` : `Enter at most ${schema.maximum}.`);
    }
  }
  check(value,schemaData as unknown as Schema,"metadata.visual_layout");
  if(Object.keys(errors).length) return {ok:false,errors};
  const layout = value as VisualLayout;
  let count=0; const seen=new Set<string>();
  layout.rows.forEach((row,i)=>{
    const path=`metadata.visual_layout.rows[${i}]`;
    if(row.ratios.length !== row.columns.length) reject(`${path}.ratios`,"Ratios must match the ordered column count.");
    const nodes=[{node:row,path},...row.columns.flatMap((column,j)=>[{node:column,path:`${path}.columns[${j}]`},...column.children.map((node,k)=>({node,path:`${path}.columns[${j}].children[${k}]`}))])];
    const visit = ({node,path:nodePath}: {node:{id:string;props?:unknown};path:string}):void=>{
      count++; if(seen.has(node.id)) reject(`${nodePath}.id`,"Node IDs must be unique across the document.");seen.add(node.id);
      const props=node.props as {actions?:Array<{id:string}>;items?:Array<{id:string;children?:Array<{id:string;props?:unknown}>}>}|undefined;
      if(props?.actions){const ids=new Set<string>();props.actions.forEach((action,index)=>{if(ids.has(action.id))reject(`${nodePath}.props.actions[${index}].id`,"Action IDs must be unique within a widget.");ids.add(action.id);});}
      if(props?.items){const items=new Set<string>();props.items.forEach((item,index)=>{if(items.has(item.id))reject(`${nodePath}.props.items[${index}].id`,"Repeated item IDs must be unique within a widget.");items.add(item.id);item.children?.forEach((child,j)=>visit({node:child,path:`${nodePath}.props.items[${index}].children[${j}]`}));});}
      if((node as {type?:string}).type==="people") checkPeopleContacts(props as {items?:Array<Record<string,unknown>>}|undefined, nodePath, reject);
    };
    nodes.forEach(visit);
  });
  if(count > schemaData["x-limits"].max_nodes) reject("metadata.visual_layout.rows","Layout exceeds 200 nodes.");
  return Object.keys(errors).length ? {ok:false,errors} : {ok:true,value:structuredClone(layout)};
}

const PEOPLE_PHONE = /^\+?[0-9][0-9 ().-]{5,30}$/u;
const PEOPLE_HREF = /^(?:#[a-z][a-z0-9-]{0,63}|\/(?!\/)[^\s\\]*|https?:\/\/[^/\s\\?#]+[^\s\\]*|mailto:[^\s\\]+)$/u;

function checkPeopleContacts(
  props: { items?: Array<Record<string, unknown>> } | undefined,
  nodePath: string,
  reject: (path: string, message: string) => void,
) {
  (props?.items ?? []).forEach((person, index) => {
    const base = `${nodePath}.props.items[${index}]`;
    for (const field of ["phone", "mobile"] as const) {
      const value = person[field];
      if (typeof value === "string" && value.trim() && !/\d/u.test(value)) reject(`${base}.${field}`, "Enter a phone number.");
    }
    const links = Array.isArray(person.links) ? person.links as Array<Record<string, unknown>> : [];
    links.forEach((link, linkIndex) => {
      const url = link.url;
      if (typeof url !== "string") return;
      const path = `${base}.links[${linkIndex}].url`;
      const whatsapp = link.platform === "whatsapp";
      const phone = PEOPLE_PHONE.test(url);
      if (whatsapp && !(phone || url.startsWith("http://") || url.startsWith("https://") || PEOPLE_HREF.test(url))) {
        reject(path, "Enter a WhatsApp phone number or an https WhatsApp link.");
      } else if (phone && !whatsapp) {
        reject(path, "Use an https profile link for this network.");
      } else if (whatsapp && phone) {
        const digits = url.replace(/\D/g, "");
        if (digits.length < 8 || digits.length > 15) reject(path, "Enter a WhatsApp phone number with 8 to 15 digits, including the country code.");
      }
    });
  });
}

export { adaptLegacyBlocks } from "./legacy";
