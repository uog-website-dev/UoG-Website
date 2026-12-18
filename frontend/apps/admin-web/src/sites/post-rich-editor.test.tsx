import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { imageLayoutStyle } from "@uog/ui";
import { RichTextEditor } from "./rich-text-editor";

const ASSET = "11111111-1111-4111-8111-111111111111";
const NODE = "22222222-2222-4222-8222-222222222222";

it("exposes professional formatting controls for color, highlight, shadow and tables", () => {
  render(<RichTextEditor value="<p>Body</p>" onChange={() => {}} onSave={() => {}} />);
  expect(screen.getByRole("combobox", { name: /Text color/i })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: /Highlight/i })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: /Shadow/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Insert table" })).toBeTruthy();
});

it("applies Paragraph even when the menu already displays Paragraph for an existing heading", async () => {
  const previous = Object.getOwnPropertyDescriptor(document, "execCommand");
  const saved: string[] = [];
  Object.defineProperty(document, "execCommand", {configurable: true, value: (name: string, _ui: boolean, tag: string) => {
    if (name === "formatBlock" && tag === "p") {
      document.querySelector<HTMLElement>('[aria-label="Content"]')!.innerHTML = "<p>Existing heading</p>";
    }
    return true;
  }});
  try {
    render(<RichTextEditor value="<h2>Existing heading</h2>" onChange={html=>saved.push(html)} onSave={()=>{}}/>);
    fireEvent.mouseDown(screen.getByRole("combobox", {name: /Text style/}));
    fireEvent.click(await screen.findByRole("option", {name: "Paragraph"}));
    await waitFor(()=>expect(saved).toContain("<p>Existing heading</p>"));
    expect(screen.getByRole("textbox", {name: "Content"}).querySelector("h2")).toBeNull();
  } finally {
    if (previous) Object.defineProperty(document, "execCommand", previous);
    else Reflect.deleteProperty(document, "execCommand");
  }
});

it("edits size and alignment of an existing body image", async () => {
  const changed = vi.fn();
  const style = imageLayoutStyle("center", 100);
  const html = `<p>Intro</p><img data-asset-id="${ASSET}" data-node-id="${NODE}" alt="Campus gardens" style="${style}"><p>More</p>`;
  render(
    <RichTextEditor
      siteId={11}
      canUseMedia
      value={html}
      onChange={changed}
      onSave={() => {}}
    />,
  );
  const image = screen.getByRole("img", { name: "Campus gardens" });
  fireEvent.click(image);
  expect(await screen.findByRole("heading", { name: "Edit image layout" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Align left" }));
  fireEvent.click(screen.getByRole("button", { name: "Medium" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply layout" }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  const next = changed.mock.calls.at(-1)![0] as string;
  expect(next).toContain("float: left");
  expect(next).toContain("width: 50%");
  expect(next).toContain(`data-asset-id="${ASSET}"`);
});
