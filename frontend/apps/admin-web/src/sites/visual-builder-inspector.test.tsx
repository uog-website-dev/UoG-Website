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
      const view=render(<Harness schema={schemaFor(type)} initial={widget.props}/>);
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
