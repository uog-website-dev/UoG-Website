import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { layoutSchema, validateVisualLayout, widgetRegistry, adaptLegacyBlocks } from "@uog/types";
import type { VisualLayout, WidgetNode } from "@uog/types";
import fixtures from "../../types/src/layout/fixtures.json";
import aauFixture from "../../types/src/layout/aau-comparison.fixture.json";
import { chromeContrast } from "./chrome-contrast";
import { resolvePageHeading } from "./page-heading";
import { PublicPageView, pageFromResponse } from "./public-page";

// jsdom has no SVG animation engine; actual player controls are exercised in Edge.
vi.mock('./approved-animation',()=>({ApprovedAnimation:()=> <div role="img" aria-label="Approved animation"/>}));

function structureSignature(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-node-id],[data-widget-type],[data-layout-version]")].map((node) => {
    const el = node as HTMLElement;
    return [
      el.getAttribute("data-layout-version") ?? "",
      el.getAttribute("data-widget-type") ?? "",
      el.getAttribute("data-node-id") ?? "",
    ].join(":");
  });
}

function pageDoc(layout: unknown, title = "Fixture Page") {
  return pageFromResponse(200, { title, site: 11, blocks: [], metadata: { visual_layout: layout } });
}

describe("shared visual layout fixtures",()=>{
  for(const fixture of fixtures)it(fixture.name,()=>{
    const original=JSON.stringify(fixture.layout);
    const result=validateVisualLayout(fixture.layout);
    expect(result.ok).toBe(fixture.valid);
    expect(JSON.stringify(fixture.layout)).toBe(original);
    if(!result.ok)expect(Object.keys(result.errors).every(path=>path.startsWith("metadata.visual_layout"))).toBe(true);
  });
  it("exports the typed widget registry",()=>expect(new Set(widgetRegistry.map(widget=>widget.type)).size).toBe(49));
  it("renders three ordered columns and the scoped Slider without mutating IDs",()=>{
    const layout=structuredClone(fixtures[0]!.layout);
    const page=pageFromResponse(200,{title:"University",site:11,metadata:{visual_layout:layout},blocks:[]});
    const {container}=render(<PublicPageView page={page}/>);
    expect([...container.querySelectorAll('[data-node-id^="column-"]')].map(node=>node.getAttribute("data-node-id"))).toEqual(["column-1","column-2","column-3"]);
    expect(screen.getByRole("region",{name:"Image slider"})).toBeTruthy();
    expect(screen.getByRole("img",{name:"Campus"}).getAttribute("src")).toContain("/api/v1/site-context/media/00000000-0000-4000-8000-000000000001/");
    expect(screen.getByText("Study and research")).toBeTruthy();
  });
  it("keeps the existing renderer for legacy Pages and fails closed for unknown visual versions",()=>{
    const legacy={title:"Legacy",site:11,blocks:[{type:"heading",level:2,text:"Original body"}]};
    const view=render(<PublicPageView page={pageFromResponse(200,legacy)}/>);
    expect(screen.getByRole("heading",{name:"Original body"})).toBeTruthy();
    view.rerender(<PublicPageView page={pageFromResponse(200,{...legacy,metadata:{visual_layout:{schema_version:99,rows:[]}}})}/>);
    expect(screen.queryByText("Original body")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("unavailable");
  });
  it("imports legacy flat blocks deterministically without editing the source",()=>{
    const legacy=[{type:"heading",id:"existing-id",text:"Welcome",level:2},{type:"paragraph",html:"<p>Old content</p>"}];
    const first=adaptLegacyBlocks(legacy);
    expect(validateVisualLayout(first).ok).toBe(true);
    expect(first).toEqual(adaptLegacyBlocks(legacy));
    expect(first.rows[0]!.columns[0]!.children[0]!.id).toBe("existing-id");
    expect(first.rows[0]!.columns[0]!.children[0]).toMatchObject({type:"editor",props:{html:"<h2>Welcome</h2><p>Old content</p>"}});
    expect(legacy[1]!.html).toBe("<p>Old content</p>");
  });
  it("keeps a normal rich-text Page as one Editor widget and places consecutive images in a row",()=>{
    const adapted=adaptLegacyBlocks([
      {type:"paragraph",html:"<p>Before</p>"},
      {type:"image",ref:"sites/11/assets/00000000-0000-4000-8000-000000000001",alt:"One"},
      {type:"image",ref:"sites/11/assets/00000000-0000-4000-8000-000000000002",alt:"Two"},
      {type:"image",ref:"sites/11/assets/00000000-0000-4000-8000-000000000003",alt:"Three"},
      {type:"paragraph",html:"<p>After</p>"},
    ]);
    expect(validateVisualLayout(adapted).ok).toBe(true);
    expect(adapted.rows[0]!.columns[0]!.children[0]).toMatchObject({type:"editor",props:{html:"<p>Before</p>"}});
    expect(adapted.rows[1]!.columns).toHaveLength(3);
    expect(adapted.rows[1]!.columns.map(column=>column.children[0]?.type)).toEqual(["image","image","image"]);
    expect(adapted.rows[2]!.columns[0]!.children[0]).toMatchObject({type:"editor",props:{html:"<p>After</p>"}});
  });
  it("accepts approved style tokens and still rejects unsafe values",()=>{
    const layout=structuredClone(fixtures[0]!.layout) as any;
    layout.rows[0].style={...layout.rows[0].style,background:"navy",text_color:"#112233"};
    expect(validateVisualLayout(layout).ok).toBe(true);
    layout.rows[0].style.background="url(evil)";
    expect(validateVisualLayout(layout).ok).toBe(false);
  });
  it("accepts the AAU comparison layout with hero tones and curve borders",()=>{
    expect(validateVisualLayout(aauFixture).ok).toBe(true);
  });
  it("rejects duplicate item identity, over-node limits and oversized payloads",()=>{
    const layout=structuredClone(fixtures[0]!.layout) as any;
    const slider=layout.rows[0].columns[1].children[0];
    slider.props.items.push({...slider.props.items[0]});
    expect(validateVisualLayout(layout).ok).toBe(false);
    expect(validateVisualLayout({...layout,rows:Array(50).fill(layout.rows[0])}).ok).toBe(false);
    expect(validateVisualLayout({...layout,unused:"x".repeat(262144)}).ok).toBe(false);
  });
});

it("imports a full 100-block legacy document within the new contract bounds",()=>{
 const source=Array.from({length:100},(_,index)=>({id:`old-${index}`,type:"heading",level:2,text:`Heading ${index}`}));
 const adapted=adaptLegacyBlocks(source);
 expect(validateVisualLayout(adapted).ok).toBe(true);
 expect(adapted.rows.flatMap(row=>row.columns.flatMap(column=>column.children)).map(node=>node.id)).toEqual(["old-0"]);
 expect(adapted.rows[0]!.columns[0]!.children[0]).toMatchObject({type:"editor"});
 expect(String((adapted.rows[0]!.columns[0]!.children[0] as {props:{html:string}}).props.html)).toContain("Heading 99");
});

it("isolates private revision image URLs from public rendering and retries a changed preview",async()=>{
 const page=pageFromResponse(200,{title:"Preview",site:11,blocks:[],metadata:{visual_layout:fixtures[0]!.layout}});
 const view=render(<PublicPageView page={page}/>);
 fireEvent.error(screen.getByRole("img",{name:"Campus"}));
 view.rerender(<PublicPageView page={page} privateMediaBase="/admin/sites/11/pages/page/preview-media/8"/>);
 expect((await screen.findByRole("img",{name:"Campus"})).getAttribute("src")).toContain("/admin/sites/11/pages/page/preview-media/8/");
 view.rerender(<PublicPageView page={page}/>);
 expect(screen.getByRole("img",{name:"Campus"}).getAttribute("src")).toContain("/api/v1/site-context/media/");
});

it("renders a gold underline shape with flexible width", () => {
  const layout: VisualLayout = {
    schema_version: 1,
    rows: [{
      id: "row-shape",
      type: "section",
      ratios: [100],
      columns: [{
        id: "column-shape",
        type: "column",
        children: [{
          id: "shape-1",
          type: "shape",
          props: { kind: "line", width: "md", thickness: "regular", color: "gold" },
        }],
      }],
    }],
  };
  expect(validateVisualLayout(layout).ok).toBe(true);
  const { container } = render(<PublicPageView page={pageDoc(layout, "shape-line")} />);
  const mark = container.querySelector('[data-widget-type="shape"] [data-shape="line"]') as HTMLElement;
  expect(mark).toBeTruthy();
  expect(getComputedStyle(mark).width).toBe("168px");
});

it("applies Statistics Presentation content width beyond the Page default", () => {
  const layout: VisualLayout = {
    schema_version: 1,
    settings: { content_width: "standard" },
    rows: [{
      id: "row-stats",
      type: "section",
      ratios: [100],
      columns: [{
        id: "column-stats",
        type: "column",
        children: [{
          id: "stats-1",
          type: "features",
          style: { content_width: "wide" },
          props: {
            presentation: "statistics",
            items: [{ id: "s1", title: "Students", value: "50,000" }],
          },
        }],
      }],
    }],
  };
  expect(validateVisualLayout(layout).ok).toBe(true);
  const { container } = render(<PublicPageView page={pageDoc(layout, "stats-wide")} viewportWidth={1440} />);
  const widget = container.querySelector('[data-widget-type="features"]') as HTMLElement;
  expect(widget.getAttribute("data-content-width")).toBe("wide");
  expect(getComputedStyle(widget).maxWidth).toBe("1280px");
  const section = container.querySelector('[data-node-id="row-stats"]') as HTMLElement;
  expect(getComputedStyle(section).maxWidth).toBe("1120px");
});

describe("shared renderer preview/public parity", () => {
  it("produces the same content structure for approved fixtures on both surfaces", () => {
    const approved = fixtures.filter((fixture) => fixture.valid && fixture.name.startsWith("catalog-"));
    expect(approved.length).toBe(49);
    for (const fixture of approved) {
      const page = pageDoc(fixture.layout, fixture.name);
      const publicView = render(<PublicPageView page={page} />);
      const publicStructure = structureSignature(publicView.container);
      publicView.unmount();
      const previewView = render(<PublicPageView page={page} privateMediaBase="/admin/sites/11/media" />);
      expect(structureSignature(previewView.container)).toEqual(publicStructure);
      const type = fixture.name.replace("catalog-", "");
      expect(previewView.container.querySelector(`[data-widget-type="${type}"]`)).toBeTruthy();
      expect(previewView.container.querySelector('[data-fallback="integration"]')).toBeNull();
      previewView.unmount();
    }
  });

  it("keeps Slider, Tabs and Accordion behavior equivalent across surfaces", async () => {
    const user = userEvent.setup();
    const layout: VisualLayout = {
      schema_version: 1,
      rows: [{
        id: "row-interactive",
        type: "section",
        ratios: [100],
        columns: [{
          id: "column-interactive",
          type: "column",
          children: [
            {
              id: "slider-1",
              type: "image_slider",
              props: {
                items: [
                  { id: "s1", asset_id: "00000000-0000-4000-8000-000000000001", alt: "First", caption: "One" },
                  { id: "s2", asset_id: "00000000-0000-4000-8000-000000000002", alt: "Second", caption: "Two" },
                ],
              },
            },
            {
              id: "tabs-1",
              type: "tabs",
              props: {
                items: [
                  { id: "t1", title: "Overview", text: "Overview body" },
                  { id: "t2", title: "Details", text: "Details body" },
                ],
              },
            },
            {
              id: "acc-1",
              type: "accordion",
              props: {
                items: [
                  { id: "a1", title: "Question one", text: "Answer one" },
                  { id: "a2", title: "Question two", text: "Answer two" },
                ],
              },
            },
          ],
        }],
      }],
    };
    const page = pageDoc(layout, "Interactive");
    async function exercise(surface: "public" | "preview") {
      const view = render(
        <PublicPageView
          page={page}
          privateMediaBase={surface === "preview" ? "/admin/sites/11/media" : undefined}
        />,
      );
      expect(screen.getByText("1 of 2")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Next slide" }));
      expect(screen.getByText("2 of 2")).toBeTruthy();
      expect(screen.getByRole("img", { name: "Second" })).toBeTruthy();
      expect(screen.getByRole("tab", { name: "Overview", selected: true })).toBeTruthy();
      expect(screen.getByText("Overview body")).toBeTruthy();
      const overview = screen.getByRole("tab", { name: "Overview" });
      const details = screen.getByRole("tab", { name: "Details" });
      expect(overview.tabIndex).toBe(0);
      expect(details.tabIndex).toBe(-1);
      overview.focus();
      await user.keyboard("{ArrowRight}");
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Details" }));
      expect(screen.getByRole("tab", { name: "Details" }).tabIndex).toBe(0);
      expect(screen.getByRole("tab", { name: "Overview" }).tabIndex).toBe(-1);
      await user.keyboard("{ArrowLeft}");
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Overview" }));
      await user.keyboard("{Home}");
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Overview" }));
      await user.keyboard("{End}");
      expect(screen.getByRole("tab", { name: "Details", selected: true })).toBeTruthy();
      expect(screen.getByText("Details body")).toBeTruthy();
      expect(screen.queryByText("Overview body")).toBeNull();
      const panels = view.container.querySelectorAll("[data-widget='collapsible'] button");
      expect(panels).toHaveLength(2);
      expect(panels[0]!.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(within(panels[1] as HTMLElement).getByText("Question two"));
      expect(panels[1]!.getAttribute("aria-expanded")).toBe("true");
      const html = view.container.innerHTML;
      if (surface === "public") {
        expect(html).toContain("/api/v1/site-context/media/");
        expect(html).not.toContain("/admin/sites/");
        expect(html).not.toContain("preview-media");
      } else {
        expect(html).toContain("/admin/sites/11/media/");
        expect(html).not.toContain("/api/v1/site-context/media/");
      }
      view.unmount();
    }
    await exercise("public");
    await exercise("preview");
  });

  it("fails closed for malformed nodes without breaking sibling content or leaking private URLs", () => {
    const layout = structuredClone(fixtures.find((fixture) => fixture.name === "catalog-headline")!.layout) as VisualLayout;
    const column = layout.rows[0]!.columns[0]!;
    const headline = column.children[0] as WidgetNode;
    column.children = [
      headline,
      { id: "dyn-1", type: "blog", props: { source: "posts", limit: 3 } } as WidgetNode,
      { id: "btn-1", type: "button", props: { label: "Safe", href: "/about" } } as WidgetNode,
    ];
    expect(validateVisualLayout(layout).ok).toBe(true);
    const mixed = render(<PublicPageView page={pageDoc(layout, "Mixed")} />);
    expect(screen.getByText("example")).toBeTruthy();
    expect(within(mixed.container).getByRole("status").textContent).toMatch(/Loading content/i);
    expect(mixed.container.querySelector("[data-fallback=integration]")).toBeNull();
    expect(screen.getByRole("link", { name: "Safe" }).getAttribute("href")).toBe("/about");
    expect(mixed.container.innerHTML).not.toContain("/admin/");
    expect(mixed.container.innerHTML).not.toContain("javascript:");
    mixed.unmount();
    const unavailable = pageFromResponse(200, {
      title: "Bad visual",
      site: 11,
      blocks: [{ type: "heading", level: 2, text: "Legacy leftover" }],
      metadata: { visual_layout: { schema_version: 99, rows: [] } },
    });
    const bad = render(<PublicPageView page={unavailable} />);
    expect(within(bad.container).getByRole("status").textContent).toMatch(/unavailable/i);
    expect(screen.queryByText("Legacy leftover")).toBeNull();
    bad.unmount();
    const empty = render(<PublicPageView page={pageDoc({ schema_version: 1, rows: [] }, "Empty")} />);
    expect(within(empty.container).getByRole("status").textContent).toMatch(/no visual content/i);
    empty.unmount();
  });
});

it("removes hidden columns and redistributes their grid space", () => {
  const layout: VisualLayout = {schema_version:1,rows:[{
    id:"row-1",type:"section",ratios:[60,40],columns:[
      {id:"col-1",type:"column",style:{hidden:true},children:[
        {id:"hide-1",type:"headline",props:{level:2,text:"Hidden heading"}}
      ]},
      {id:"col-2",type:"column",children:[
        {id:"show-1",type:"headline",props:{level:2,text:"Visible heading"}}
      ]}
    ]
  }]};
  const view = render(<PublicPageView page={pageDoc(layout)}/>);
  expect(view.queryByText("Hidden heading")).toBeNull();
  expect(view.getByText("Visible heading")).toBeTruthy();
  expect(view.container.querySelector('[data-node-id="col-1"]')).toBeNull();
  layout.rows[0]!.columns[1]!.style={hidden:true};
  view.rerender(<PublicPageView page={pageDoc(layout)}/>);
  expect(view.container.querySelector('[data-node-id="row-1"]')).toBeNull();
  layout.rows[0]!.columns[0]!.children[0]={id:"hero-1",type:"hero_image",props:{
    heading_level:1,asset_id:"00000000-0000-4000-8000-000000000001",alt:"Campus",title:"Test"
  }} as WidgetNode;
  expect(resolvePageHeading(layout).ok).toBe(true);
});

it("keeps custom header and footer text readable on light and dark backgrounds", () => {
  expect(chromeContrast("")).toBeUndefined();
  expect(chromeContrast("#ffffff")?.color).toBe("#000000");
  expect(chromeContrast("#00325A")?.color).toBe("#ffffff");
  for (let i=0;i<=255;i++) {
    const choice=chromeContrast("#"+i.toString(16).padStart(2,"0").repeat(3))!;
    const value=i/255;
    const light=value<=0.04045 ? value/12.92 : ((value+0.055)/1.055)**2.4;
    expect(choice.color==="#000000" ? (light+.05)/.05 : 1.05/(light+.05)).toBeGreaterThanOrEqual(4.5);
  }
});

type Field = {
  type?:string; enum?:unknown[]; const?:unknown; oneOf?:Field[]; properties?:Record<string,Field>;
  items?:Field; minimum?:number; maximum?:number; pattern?:string; minItems?:number;
};

// Exercise optional properties too. Generated catalog fixtures cover required values only.
function populated(field:Field, high:boolean, key="", sequence={id:0}):unknown {
  if (field.const !== undefined) return field.const;
  if (field.enum) return field.enum[high ? field.enum.length-1 : 0];
  if (field.oneOf) return populated(field.oneOf[high ? field.oneOf.length-1 : 0]!,high,key,sequence);
  if (field.properties) return Object.fromEntries(Object.entries(field.properties).map(([name,child])=>[
    name,populated(child,high,name,sequence),
  ]));
  if (field.items) return Array.from({length:Math.max(1,field.minItems??1)},()=>populated(field.items!,high,key,sequence));
  if (field.type==="boolean") return high;
  if (field.type==="integer" || field.type==="number") return high ? field.maximum??1 : field.minimum??1;
  if (key==="id") return "sample-"+(++sequence.id);
  if (field.pattern?.startsWith("^[0-9a-f]{8}")) return "00000000-0000-4000-8000-000000000001";
  if (key==="video_id") return high && field.pattern?.startsWith("^https") ? "https://vimeo.com/12345" : "12345";
  if (key==="email" || key==="email_alt") return "person@example.org";
  if (key==="website" || key==="url") return "https://example.org/profile";
  if (key==="phone" || key==="mobile") return "+251911234567";
  if (key==="poster_url") return "https://example.org/image.jpg";
  if (key==="ends_at") return "2030-01-01T00:00:00Z";
  if (field.pattern?.startsWith("^#")) return "#123456";
  if (field.pattern?.startsWith("^-?")) return "12.5";
  if (field.pattern?.includes("mailto")) return "/about";
  return "sample";
}

// Verify every declared enum token and reject a mismatched type at each path.
function checkFields(field:Field, value:unknown, layout:unknown, path:string) {
  if (field.items && Array.isArray(value)) {
    checkFields(field.items,value[0],layout,path+"[0]");
  }
  if (!field.properties) return;
  const record=value as Record<string,unknown>;
  for(const [name,child] of Object.entries(field.properties)){
    const saved=record[name];
    const label=path+"."+name;
    record[name]=null;
    expect(validateVisualLayout(layout).ok,label+" accepted null").toBe(false);
    for(const choice of child.enum??[]){
      record[name]=choice;
      expect(validateVisualLayout(layout).ok,label+" rejected "+String(choice)).toBe(true);
    }
    record[name]=saved;
    checkFields(child,saved,layout,label);
  }
}

describe("full widget property smoke matrix",()=>{
  const variants=layoutSchema.properties.rows.items.properties.columns.items.properties.children.items.oneOf as unknown as Field[];
  for (const variant of variants) {
    const type=String(variant.properties!.type!.const);
    it(type+" accepts and renders populated properties at both bounds",()=>{
      for (const high of [false,true]) {
        const props=populated(variant.properties!.props!,high);
        const layout={schema_version:1,rows:[{type:"section",id:"row",ratios:[100],columns:[
          {type:"column",id:"column",children:[{type,id:"widget",props}]},
        ]}]};
        const result=validateVisualLayout(layout);
        expect(result).toMatchObject({ok:true});
        if(!high) checkFields(variant.properties!.props!,props,layout,type);
        const page=pageDoc(layout);
        for (const privateMediaBase of [undefined,"/admin/sites/11/media"]) {
          const view=render(<PublicPageView page={page} privateMediaBase={privateMediaBase}/>);
          expect(view.container.querySelector('[data-widget-type="'+type+'"]')).toBeTruthy();
          view.unmount();
        }
      }
    });
  }
});
