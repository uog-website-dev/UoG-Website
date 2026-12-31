import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { imageLayoutStyle, normalizeArticleDocument } from "@uog/ui";
import { RichTextEditor } from "./rich-text-editor";

const ASSET = "11111111-1111-4111-8111-111111111111";
const NODE = "22222222-2222-4222-8222-222222222222";

it("exposes professional formatting controls for color, highlight, shadow and tables", () => {
  render(<RichTextEditor value="<p>Body</p>" onChange={() => {}} onSave={() => {}} />);
  expect(screen.getByRole("combobox", { name: /Text color/i })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: /Highlight/i })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: /Shadow/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Insert table" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Align left" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Align center" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Align right" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Justify" })).toBeTruthy();
  for (const name of ["Undo", "Redo", "Underline", "Strikethrough", "Clear format"]) {
    expect(screen.getByRole("button", { name })).toBeTruthy();
  }
  expect(normalizeArticleDocument({schema_version: 1, html: "<p><strike>Old</strike> <u>New</u></p>"}).html)
    .toBe("<p><s>Old</s> <u>New</u></p>");
});

it("clears inline formatting and alignment from the current paragraph", async () => {
  const saved: string[] = [];
  render(<RichTextEditor value='<p style="text-align: center"><strong>Bold</strong> <span style="color: #b71c1c">Red</span></p>' onChange={(html) => saved.push(html)} onSave={() => {}} />);
  const editor = screen.getByRole("textbox", { name: "Content" });
  editor.focus();
  const paragraph = editor.querySelector("p")!;
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent.click(screen.getByRole("button", { name: "Clear format" }));
  await waitFor(() => expect(saved.at(-1)).toBeTruthy());
  expect(editor.querySelector("strong")).toBeNull();
  expect(editor.querySelector("span")).toBeNull();
  expect(editor.querySelector("p")?.getAttribute("style") ?? "").not.toContain("text-align");
  expect(editor.textContent).toContain("Bold");
  expect(editor.textContent).toContain("Red");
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

it("aligns the current paragraph when nothing is selected", async () => {
  const saved: string[] = [];
  render(<RichTextEditor value="<p>First line</p><p>Second line</p>" onChange={(html) => saved.push(html)} onSave={() => {}} />);
  const editor = screen.getByRole("textbox", { name: "Content" });
  editor.focus();
  const second = editor.querySelectorAll("p")[1]!;
  const range = document.createRange();
  range.selectNodeContents(second);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
  fireEvent.mouseDown(screen.getByRole("button", { name: "Align center" }));
  fireEvent.click(screen.getByRole("button", { name: "Align center" }));
  await waitFor(() => expect(saved.at(-1)).toContain("text-align: center"));
  expect(editor.querySelectorAll("p")[0]?.getAttribute("style") ?? "").not.toContain("center");
  expect(editor.querySelectorAll("p")[1]?.getAttribute("style") ?? "").toContain("center");
});

it("starts the next line below a row of images", async () => {
  const saved: string[] = [];
  render(
    <RichTextEditor
      value={`<p style="text-align: center"><img data-asset-id="${ASSET}" data-node-id="${NODE}" alt="Campus" style="width: 32%; display: inline-block"></p><p>Beside</p>`}
      onChange={(html) => saved.push(html)}
      onSave={() => {}}
    />,
  );
  const editor = screen.getByRole("textbox", { name: "Content" });
  const line = editor.querySelectorAll("p")[1]!;
  const range = document.createRange();
  range.selectNodeContents(line);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editor.focus();
  fireEvent.keyDown(editor, { key: "Enter" });
  await waitFor(() => expect(editor.querySelectorAll("p")[1]?.getAttribute("style") ?? "").toContain("clear: both"));
});

it("opens a new line below the image row itself", async () => {
  render(
    <RichTextEditor
      value={`<p style="text-align: center"><img data-asset-id="${ASSET}" data-node-id="${NODE}" alt="Campus" style="width: 32%; display: inline-block"></p>`}
      onChange={() => {}}
      onSave={() => {}}
    />,
  );
  const editor = screen.getByRole("textbox", { name: "Content" });
  const line = editor.querySelector("p")!;
  const range = document.createRange();
  range.selectNodeContents(line);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editor.focus();
  fireEvent.keyDown(editor, { key: "Enter" });
  await waitFor(() => expect(editor.querySelectorAll("p").length).toBeGreaterThan(1));
  expect(editor.querySelectorAll("p")[1]?.getAttribute("style") ?? "").toContain("clear: both");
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
