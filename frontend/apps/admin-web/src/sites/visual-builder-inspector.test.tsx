import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { validateVisualLayout } from "@uog/types";
import { InspectorFields } from "./visual-builder-inspector";
import {
  SAFE_LINK_MESSAGE,
  isSafeLink,
  newWidget,
  schemaFor,
  paletteRegistry,
  shiftWidget,
  starterLayout,
  uid,
  widgetPropsPath,
  layoutNodePath,
} from "./visual-builder-model";

function Harness({
  schema,
  initial,
  chooseImage,
  path,
  errors,
}: {
  schema: ReturnType<typeof schemaFor>;
  initial: unknown;
  chooseImage?: Parameters<typeof InspectorFields>[0]["chooseImage"];
  path?: string;
  errors?: Record<string, string[]>;
}) {
  const [value, setValue] = useState(initial);
  return (
    <InspectorFields
      schema={schema}
      value={value}
      onChange={setValue}
      chooseImage={chooseImage}
      path={path}
      errors={errors}
    />
  );
}

describe("Visual Builder inspector", () => {
  it("edits text, binds media by asset ID, and keeps fields on the same node after reorder", () => {
    const layout = starterLayout();
    const column = layout.rows[0]!.columns[0]!;
    column.children = [
      newWidget("image", { assetId: "11111111-1111-4111-8111-111111111111", altText: "Campus" }),
      newWidget("headline"),
    ];
    const image = column.children[0]!;
    render(
      <Harness
        schema={schemaFor("image")}
        initial={image.props}
        chooseImage={(apply) => apply({
          assetId: "22222222-2222-4222-8222-222222222222",
          altText: "Hall",
          originalFilename: "hall.png",
          contentType: "image/png",
          byteCount: 10,
        })}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "Campus green" } });
    expect((screen.getByRole("textbox", { name: "Alt" }) as HTMLInputElement).value).toBe("Campus green");
    fireEvent.click(screen.getByRole("button", { name: "Choose ready image" }));
    expect(screen.getByText(/Image selected \(#22222222-2222-4222-8222-222222222222\)/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Alt" }) as HTMLInputElement).value).toBe("Campus green");

    const moved = shiftWidget(layout, image.id, 1);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.layout.rows[0]!.columns[0]!.children[1]!.id).toBe(image.id);
  });

  it("maps unsafe Button destinations to an actionable field error and keeps draft input", () => {
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
    const button = newWidget("button");
    (button.props as { href: string }).href = "javascript:alert(1)";
    const row = starterLayout().rows[0]!;
    row.columns[0]!.children = [button];
    const layout = { schema_version: 1 as const, rows: [row] };
    const checked = validateVisualLayout(layout);
    expect(checked.ok).toBe(false);
    const path = widgetPropsPath(layout, button.id)!;
    render(
      <Harness
        schema={schemaFor("button")}
        initial={button.props}
        path={path}
        errors={!checked.ok ? checked.errors : {}}
      />,
    );
    const href = screen.getByRole("textbox", { name: "Href" }) as HTMLInputElement;
    expect(href.value).toBe("javascript:alert(1)");
    expect(screen.getByText(SAFE_LINK_MESSAGE)).toBeTruthy();
    fireEvent.change(href, { target: { value: "javascript:alert(2)" } });
    expect((screen.getByRole("textbox", { name: "Href" }) as HTMLInputElement).value).toBe("javascript:alert(2)");
    expect(screen.getByText(SAFE_LINK_MESSAGE)).toBeTruthy();
  });

  it("supports slider item add/reorder while preserving item IDs and attached media fields", () => {
    const first = { id: uid(), asset_id: "11111111-1111-4111-8111-111111111111", alt: "One", caption: "First" };
    const second = { id: uid(), asset_id: "22222222-2222-4222-8222-222222222222", alt: "Two", caption: "Second" };
    render(<Harness schema={schemaFor("image_slider")} initial={{ items: [first, second] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Move Items 2 up" }));
    expect(screen.getByDisplayValue("Two")).toBeTruthy();
    expect(screen.getByDisplayValue("One")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Add item/i }));
    expect(screen.getAllByText(/Items \d+/).length).toBeGreaterThanOrEqual(3);
  });

  it("blocks save when a Button href is unsafe after slider media edits", () => {
    const layout = starterLayout();
    const column = layout.rows[0]!.columns[0]!;
    const slideA = { id: uid(), asset_id: "11111111-1111-4111-8111-111111111111", alt: "A", caption: "Alpha" };
    const slideB = { id: uid(), asset_id: "22222222-2222-4222-8222-222222222222", alt: "B", caption: "Beta" };
    const slider = newWidget("image_slider");
    (slider.props as { items: typeof slideA[] }).items = [slideA, slideB];
    const button = newWidget("button");
    (button.props as { href: string }).href = "javascript:alert(1)";
    column.children = [slider, button];

    const { unmount } = render(
      <Harness
        schema={schemaFor("image_slider")}
        initial={slider.props}
        chooseImage={(apply) => apply({
          assetId: "33333333-3333-4333-8333-333333333333",
          altText: "Gamma",
          originalFilename: "g.png",
          contentType: "image/png",
          byteCount: 4,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move Items 2 up" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Choose ready image" })[0]!);
    expect(screen.getByText(/Image selected \(#33333333-3333-4333-8333-333333333333\)/)).toBeTruthy();
    expect(screen.getByDisplayValue("B")).toBeTruthy();
    unmount();

    const checked = validateVisualLayout(layout);
    expect(checked.ok).toBe(false);
    const path = widgetPropsPath(layout, button.id)!;
    render(
      <Harness
        schema={schemaFor("button")}
        initial={button.props}
        path={path}
        errors={!checked.ok ? checked.errors : {}}
      />,
    );
    expect((screen.getByRole("textbox", { name: "Href" }) as HTMLInputElement).value).toBe("javascript:alert(1)");
    expect(screen.getByText(SAFE_LINK_MESSAGE)).toBeTruthy();
    expect(isSafeLink((button.props as { href: string }).href)).toBe(false);
  });
});

it("selects theme colours using labelled swatches and restores the default",()=>{
 const onChange=vi.fn();const schema={type:"object",properties:{panel_tone:{enum:["light","brand","gold"]}}};
 const view=render(<InspectorFields schema={schema} value={{panel_tone:"brand"}} onChange={onChange}/>);
 expect(view.getByRole("button",{name:"Panel tone: Brand"}).getAttribute("aria-pressed")).toBe("true");
 fireEvent.click(view.getByRole("button",{name:"Panel tone: Gold"}));expect(onChange).toHaveBeenLastCalledWith({panel_tone:"gold"});
 fireEvent.click(view.getByRole("button",{name:"Panel tone: Default"}));expect(onChange).toHaveBeenLastCalledWith({});view.unmount();
});

it("offers swatches plus a native colour picker for token-or-hex style unions",()=>{
 const onChange=vi.fn();
 const schema={type:"object",properties:{
   background:{oneOf:[{enum:["none","navy","gold"]},{type:"string",pattern:"^#[0-9A-Fa-f]{6}$"}]},
   text_color:{oneOf:[{enum:["default","inverse"]},{type:"string",pattern:"^#[0-9A-Fa-f]{6}$"}]},
 }};
 const view=render(<InspectorFields schema={schema} value={{background:"navy",text_color:"#112233"}} onChange={onChange}/>);
 expect(view.getByRole("button",{name:"Background: Navy"}).getAttribute("aria-pressed")).toBe("true");
 const textPicker=view.getByLabelText("Text color custom colour") as HTMLInputElement;
 expect(textPicker.type).toBe("color");
 expect(textPicker.value).toBe("#112233");
 fireEvent.click(view.getByRole("button",{name:"Background: Gold"}));
 expect(onChange).toHaveBeenLastCalledWith({background:"gold",text_color:"#112233"});
 const picker=view.getByLabelText("Background custom colour") as HTMLInputElement;
 expect(picker.type).toBe("color");
 fireEvent.change(picker,{target:{value:"#abc123"}});
 expect(onChange).toHaveBeenLastCalledWith({background:"#abc123",text_color:"#112233"});
 fireEvent.click(view.getByRole("button",{name:"Background: Default"}));
 expect(onChange).toHaveBeenLastCalledWith({text_color:"#112233"});
 view.unmount();
});

it("does not call onChange while mounting Profile / People controls", () => {
  const widget = newWidget("people");
  const onChange = vi.fn();
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() =>
    render(<InspectorFields schema={schemaFor("people")} value={widget.props} onChange={onChange} />),
  ).not.toThrow();
  expect(onChange).not.toHaveBeenCalled();
  expect(spy.mock.calls.some((call) => String(call[0]).includes("Maximum update depth"))).toBe(false);
  spy.mockRestore();
});

it("keeps Showcase underline presets separate from native hex values", () => {
  const onChange = vi.fn();
  const value = { presentation: "showcase", underline: true, underline_color: "gold", heading_color: "#123456" };
  const view = render(<InspectorFields schema={schemaFor("features")} value={value} onChange={onChange} />);
  const picker = view.getByLabelText("Underline colour custom colour") as HTMLInputElement;
  expect(picker.value).toBe("#fbd632");
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(picker, { target: { value: "#abc123" } });
  expect(onChange).toHaveBeenLastCalledWith({ ...value, underline_color: "#abc123" });
  fireEvent.click(view.getByRole("button", { name: "Underline colour: Default" }));
  expect(onChange).toHaveBeenLastCalledWith({ presentation: "showcase", underline: true, heading_color: "#123456" });
});

it("does not pass invalid saved colours to native inputs or silently rewrite them", () => {
  const onChange = vi.fn();
  const view = render(<InspectorFields schema={schemaFor("features")} value={{presentation:"showcase", heading_color:"gold"}} onChange={onChange} />);
  expect(view.getByText("Choose a valid colour or reset this field.")).toBeTruthy();
  for (const input of view.container.querySelectorAll('input[type="color"]')) {
    expect(input.getAttribute("value")).toMatch(/^#[a-f0-9]{6}$/i);
  }
  expect(onChange).not.toHaveBeenCalled();
});

it("binds invalid placement values to their row, column and widget fields", () => {
  const layout = starterLayout();
  const row = layout.rows[0]!;
  const column = row.columns[0]!;
  const widget = column.children[0]!;
  row.style = { width_percent: 101 };
  column.style = { width_percent: 9 };
  widget.style = { overlap: 201 };
  const result = validateVisualLayout(layout);
  if (result.ok) throw new Error("Invalid placement accepted");
  for (const node of [row, column, widget]) {
    const field = node === widget ? "overlap" : "width_percent";
    expect(result.errors[`${layoutNodePath(layout,node.id)}.style.${field}`]).toBeDefined();
  }
});

it("shows repeater validation next to the controls", () => {
  const view = render(<InspectorFields schema={schemaFor("image_slider")} value={{items:[]}} path="props"
    errors={{"props.items":["Add a slide."]}} onChange={vi.fn()} />);
  expect(view.getByRole("alert").textContent).toContain("Add a slide.");
});

describe("palette property inspector smoke matrix",()=>{
  for(const {type} of paletteRegistry){
    it("opens the "+type+" inspector",()=>{
      const widget = newWidget(type,{assetId:"00000000-0000-4000-8000-000000000001",altText:"Campus"});
      const view=render(<InspectorFields widgetType={type} schema={schemaFor(type)} value={widget.props} onChange={vi.fn()}/>);
      const ids = Array.from(view.container.querySelectorAll("input[id], textarea[id], select[id]"), el => el.id);
      expect(new Set(ids).size).toBe(ids.length);
      if(Object.keys(schemaFor(type).properties??{}).length){
        expect(view.container.querySelector("input,button,textarea,[role=combobox]")).toBeTruthy();
      }
      view.unmount();
    });
  }
  it("allows switching a video poster from library to URL",()=>{
    const widget=newWidget("video_showcase",{assetId:"00000000-0000-4000-8000-000000000001",altText:"Campus"});
    render(<Harness schema={schemaFor(widget.type)} initial={widget.props}/>);
    fireEvent.click(screen.getByRole("button",{name:"Remove poster image"}));
    expect(screen.getByText("No image selected.")).toBeTruthy();
  });
});

describe("inspector field controls", () => {
  it("edits the countdown end in local time and stores UTC", () => {
    const onChange = vi.fn();
    render(<InspectorFields schema={schemaFor("countdown")} value={{ ends_at: "2030-05-01T09:30:00Z", label: "Open day" }} onChange={onChange} />);
    const field = screen.getByLabelText("Ends at") as HTMLInputElement;
    expect(field.type).toBe("datetime-local");
    expect(screen.getByText(/Saved as 2030-05-01 09:30 UTC/)).toBeTruthy();
    fireEvent.change(field, { target: { value: "2031-01-02T03:04" } });
    const saved = onChange.mock.calls.at(-1)?.[0] as { ends_at: string };
    expect(saved.ends_at).toBe(`${new Date("2031-01-02T03:04").toISOString().slice(0, 19)}Z`);
    expect(saved.ends_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it("uses switches for on/off settings", () => {
    const onChange = vi.fn();
    render(<InspectorFields schema={schemaFor("lottie_player")} value={{ animation_code: "campus", loop: false }} onChange={onChange} />);
    const loop = screen.getByRole("checkbox", { name: /Loop/ }) as HTMLInputElement;
    expect(loop.checked).toBe(false);
    fireEvent.click(loop);
    expect((onChange.mock.calls.at(-1)?.[0] as { loop: boolean }).loop).toBe(true);
  });

  it("explains restricted formats before validation fails", () => {
    render(<Harness schema={schemaFor("menu_anchor")} initial={{ anchor: "" }} />);
    expect(screen.getByText(/Lowercase letters, numbers and hyphens/)).toBeTruthy();
  });
});

describe("widget field relevance", () => {
  const loopKeys = ["source","limit","category","featured","status","sort","display","columns","image_hover","presentation","organization","role","profile_ids"];
  it("shows only the filters a loop source supports", async () => {
    const { relevantWidgetKeys } = await import("./visual-builder-inspector");
    const jobs = relevantWidgetKeys("loop_grid", { source: "jobs" }, loopKeys);
    expect(jobs).toEqual(expect.arrayContaining(["status","featured","sort","category"]));
    expect(jobs).not.toEqual(expect.arrayContaining(["role"]));
    expect(jobs).not.toContain("profile_ids");
    expect(jobs).not.toContain("image_hover");
    const pages = relevantWidgetKeys("blog", { source: "pages" }, loopKeys);
    expect(pages).not.toContain("category");
    expect(pages).not.toContain("sort");
    expect(relevantWidgetKeys("loop_grid", { source: "leadership" }, loopKeys)).toEqual(expect.arrayContaining(["role","organization","profile_ids"]));
    expect(relevantWidgetKeys("loop_grid", { source: "posts", presentation: "list" }, loopKeys)).not.toContain("columns");
  });
  it("hides hero controls that a design preset or layout overrides", async () => {
    const { relevantWidgetKeys } = await import("./visual-builder-inspector");
    const keys = ["layout","mask","media_inset","panel_tone","media_ratio","curve_border","curve_border_width","cards_label","items"];
    expect(relevantWidgetKeys("hero_image", { design: "circle_panel" }, keys)).not.toContain("mask");
    expect(relevantWidgetKeys("hero_image", { design: "custom", layout: "stacked" }, keys)).not.toContain("media_ratio");
    const curve = relevantWidgetKeys("hero_image", { design: "custom", layout: "split", mask: "curve", curve_border: "gold" }, keys);
    expect(curve).toEqual(expect.arrayContaining(["media_ratio","curve_border","curve_border_width"]));
    expect(relevantWidgetKeys("hero_image", { layout: "split", mask: "none" }, keys)).not.toContain("curve_border");
  });
  it("offers Transparent for a Profile / People background", () => {
    const onChange = vi.fn();
    const widget = newWidget("people");
    render(<InspectorFields schema={schemaFor("people")} value={{ ...widget.props, preset: "navy", background_color: "#102a43" }} onChange={onChange} widgetType="people" />);
    fireEvent.click(screen.getByRole("button", { name: "Background color: Transparent" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ preset: "navy", background_color: "transparent" }));
  });

  it("offers photo spacing on the Profile / People inspector", () => {
    const widget = newWidget("people");
    render(<InspectorFields schema={schemaFor("people")} value={widget.props} onChange={vi.fn()} widgetType="people" />);
    expect(screen.getByRole("combobox", { name: "Photo gap" })).toBeTruthy();
  });

  it("hides people carousel and column controls that the display mode ignores", async () => {
    const { relevantWidgetKeys } = await import("./visual-builder-inspector");
    const keys = ["display","columns","carousel_desktop","autoplay_seconds","reverse","layout"];
    expect(relevantWidgetKeys("people", { display: "grid", layout: "vertical" }, keys)).toEqual(["display","columns","layout"]);
    expect(relevantWidgetKeys("people", { display: "carousel", layout: "horizontal" }, keys)).toEqual(["display","carousel_desktop","autoplay_seconds","reverse","layout"]);
  });
  it("edits Editor widget HTML with the rich-text editor", () => {
    render(
      <InspectorFields
        schema={schemaFor("editor")}
        value={{ html: "<p>Welcome to the college</p>" }}
        onChange={vi.fn()}
        widgetType="editor"
      />,
    );
    expect(screen.getByRole("textbox", { name: "Editor content" }).textContent).toContain("Welcome to the college");
    expect(screen.queryByRole("textbox", { name: "Html" })).toBeNull();
  });

  it("takes the video ID from a pasted YouTube or Vimeo link", async () => {
    const { videoFromInput } = await import("./visual-builder-inspector");
    expect(videoFromInput("https://www.youtube.com/watch?v=g6_titbqeFg&t=10")).toEqual({ id: "g6_titbqeFg", provider: "youtube" });
    expect(videoFromInput("https://youtu.be/g6_titbqeFg")).toEqual({ id: "g6_titbqeFg", provider: "youtube" });
    expect(videoFromInput("https://vimeo.com/76979871")).toEqual({ id: "76979871", provider: "vimeo" });
    expect(videoFromInput(" abc_123 ")).toEqual({ id: "abc_123" });
  });
});

describe("Hero and layout slider properties", () => {
  it("shows one height control at slider level and hides inactive hero settings", () => {
    const props = { ...newWidget("hero_image").props, layout: "split", text: "", mask: "curve", curve_border: "gold" };
    const view = render(<InspectorFields widgetType="hero_image" schema={schemaFor("hero_image")}
      value={props} sliderChild onChange={() => {}} />);
    expect(screen.queryByRole("combobox", { name: "Height" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Description size" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Curve border width" })).toBeTruthy();
    view.rerender(<InspectorFields widgetType="hero_image" schema={schemaFor("hero_image")}
      value={{ ...props, text: "Details", items: [{id:"card"}] }} onChange={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Height" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Description size" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Text alignment" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Image width" })).toBeNull();
  });

  it("creates valid image slides from site media and opens the new hero for editing", () => {
    const slider = newWidget("layout_slider");
    const changed = vi.fn();
    const edit = vi.fn();
    const asset = {assetId:"00000000-0000-4000-8000-000000000001",altText:"Main campus",originalFilename:"campus.jpg",contentType:"image/jpeg",byteCount:100};
    const props = {widgetType:"layout_slider",schema:schemaFor("layout_slider"),onChange:changed,
      chooseImage:(apply:(image:typeof asset)=>void) => apply(asset),editSlideContent:edit};
    const view = render(<InspectorFields {...props} value={slider.props}/>);
    expect(screen.queryByRole("combobox", {name:"Automatic rotation"})).toBeNull();
    expect(screen.getByRole("button", {name:"Remove slide 1"})).toHaveProperty("disabled",true);
    fireEvent.click(screen.getByRole("button", {name:"Use a hero image"}));
    const first = changed.mock.calls[0]![0];
    expect(first.items[0].children[0].props).toMatchObject({asset_id:asset.assetId,alt:"Main campus"});
    view.rerender(<InspectorFields {...props} value={first}/>);
    fireEvent.click(screen.getByRole("button", {name:"Add image slide"}));
    const next = changed.mock.calls[1]![0];
    expect(edit).toHaveBeenLastCalledWith(next.items[1].children[0].id);
    expect(next.items[1].id).not.toBe(next.items[0].id);
    view.rerender(<InspectorFields {...props} value={next}/>);
    expect(screen.getByRole("combobox", {name:"Automatic rotation"})).toBeTruthy();
    const layout = starterLayout();
    layout.rows[0]!.columns[0]!.children = [{...slider,props:next}];
    expect(validateVisualLayout(layout).ok).toBe(true);
  });
});

describe("palette property audit", () => {
  it("preserves separators while entering a second profile", () => {
    render(<Harness schema={schemaFor("loop_grid")} initial={{source:"staff",limit:4}}/>);
    const input = screen.getByRole("textbox", {name:/profile/i}) as HTMLTextAreaElement;
    fireEvent.change(input,{target:{value:"first,"}});
    expect(input.value).toBe("first,");
    fireEvent.change(input,{target:{value:"first,second"}});
    fireEvent.blur(input);
    expect(input.value).toBe("first, second");
  });

  it("saves all selected document categories and allows clearing them", () => {
    const change = vi.fn();
    render(<InspectorFields widgetType="document_list" schema={schemaFor("document_list")}
      value={newWidget("document_list").props} onChange={change}
      documentCategories={[{id:"a",name:"Forms"},{id:"b",name:"Policies"}]}/>);
    const list = screen.getByRole("listbox") as HTMLSelectElement;
    for (const option of Array.from(list.options)) option.selected = true;
    fireEvent.change(list);
    expect(change.mock.calls.at(-1)?.[0].categories).toEqual(["a","b"]);
    list.selectedIndex = -1;
    fireEvent.change(list);
    expect(change.mock.calls.at(-1)?.[0].categories).toEqual([]);
  });

  it("keeps card and metric settings separate and respects omitted enabled flags", () => {
    const props = {widgetType:"features",schema:schemaFor("features"),onChange:vi.fn()};
    const items = [{id:"one",title:"Admissions",value:"23"}];
    const view = render(<InspectorFields {...props} value={{items,presentation:"statistics"}}/>);
    expect(screen.getByLabelText(/Statistic 1 Statistic value/i)).toBeTruthy();
    expect(screen.queryByText(/Card media/)).toBeNull();
    expect((screen.getByLabelText(/Statistic 1 Enabled/i) as HTMLInputElement).checked).toBe(true);
    view.rerender(<InspectorFields {...props} value={{items,presentation:"showcase"}}/>);
    expect(screen.queryByLabelText(/Statistic value/i)).toBeNull();
    expect(screen.getByLabelText(/Card 1 Title/i)).toBeTruthy();
  });

  it("limits shape, slider and recent post settings to supported combinations", async () => {
    const {relevantWidgetKeys: fields} = await import("./visual-builder-inspector");
    expect(fields("shape",{kind:"spacer"},["width","color","thickness"])).toEqual(["width"]);
    expect(fields("anything_carousel",{items:[{children:[]}]},["height","navigation","autoplay_seconds","items"])).toEqual(["items"]);
    expect(fields("recent_posts",{source:"posts"},["source","columns","profile_ids","presentation"])).toEqual(["source"]);
  });
});
