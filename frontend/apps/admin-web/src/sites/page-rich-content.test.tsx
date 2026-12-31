import { describe, expect, it } from "vitest";
import { normalizeArticleDocument } from "@uog/ui";

import {
  editorHtmlFromLegacyPost,
  editorHtmlFromPageBlocks,
  editorHtmlFromVisualLayout,
  htmlFromPageBlocks,
  htmlFromVisualLayout,
  pageBlocksNeedBuilder,
  prepareEditorHtml,
  richTextBlocksFromHtml,
  richTextIsEmpty,
  splitPageBlocksForEditor,
} from "./page-rich-content";

const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("richTextBlocksFromHtml", () => {
  it("maps headings, paragraphs, lists and inline formatting to Page blocks", () => {
    const html = [
      "<h2>Welcome</h2>",
      "<p>Apply <strong>now</strong> at <a href=\"/apply\">our office</a>.</p>",
      "<ul><li>Transcripts</li><li>Fees</li></ul>",
      "<ol><li>Register</li></ol>",
      "<blockquote>Ask us anything.</blockquote>",
    ].join("");
    expect(richTextBlocksFromHtml(html, 11)).toEqual([
      { type: "heading", level: 2, text: "Welcome" },
      { type: "paragraph", html: "<p>Apply <strong>now</strong> at <a href=\"/apply\">our office</a>.</p>" },
      { type: "list", style: "unordered", items: ["Transcripts", "Fees"] },
      { type: "list", style: "ordered", items: ["Register"] },
      { type: "paragraph", html: "<blockquote>Ask us anything.</blockquote>" },
    ]);
  });

  it("turns inserted asset images into image blocks for this Site", () => {
    const html = `<p>Before</p><img data-asset-id="${UUID}" data-node-id="${UUID}" alt="Campus" style="width: 50%; float: left; margin: 0 1rem 1rem 0; display: block">`;
    expect(richTextBlocksFromHtml(html, 11)).toEqual([
      { type: "paragraph", html: "<p>Before</p>" },
      {
        type: "image",
        ref: `sites/11/assets/${UUID}`,
        alt: "Campus",
        style: "width: 50%; float: left; margin: 0 1rem 1rem 0; display: block",
      },
    ]);
  });

  it("keeps a centered image row as image blocks", () => {
    const html = `<p style="text-align: center"><img data-asset-id="${UUID}" data-node-id="${UUID}" alt="One" style="width: 32%; display: inline-block"><img data-asset-id="${UUID}" data-node-id="223e4567-e89b-12d3-a456-426614174000" alt="Two" style="width: 32%; display: inline-block"></p><p style="clear: both">After</p>`;
    expect(richTextBlocksFromHtml(html, 11)).toEqual([
      { type: "image", ref: `sites/11/assets/${UUID}`, alt: "One", style: "width: 32%; display: inline-block" },
      { type: "image", ref: `sites/11/assets/${UUID}`, alt: "Two", style: "width: 32%; display: inline-block" },
      { type: "paragraph", html: '<p style="clear: both">After</p>' },
    ]);
  });

  it("starts the paragraph after images below the image row", () => {
    const html = `<img data-asset-id="${UUID}" data-node-id="${UUID}" alt="Campus" style="width: 32%; display: inline-block"><p>After the row</p>`;
    expect(richTextBlocksFromHtml(html, 11)[1]).toEqual({
      type: "paragraph",
      html: '<p style="clear: both">After the row</p>',
    });
  });

  it("retains inline formatting in headings and list entries", () => {
    const heading = "<h2><u>Study</u></h2>";
    const list = "<ol><li><s>Old</s> New</li></ol>";
    expect(richTextBlocksFromHtml(heading + list, 11)).toEqual([
      { type: "paragraph", html: heading },
      { type: "paragraph", html: list },
    ]);
  });

  it("keeps aligned headings and lists as paragraph HTML", () => {
    expect(richTextBlocksFromHtml('<h2 style="text-align: center">Welcome</h2>', 11)).toEqual([
      { type: "paragraph", html: '<h2 style="text-align: center">Welcome</h2>' },
    ]);
    expect(richTextBlocksFromHtml('<ul><li style="text-align: right">Fees</li></ul>', 11)).toEqual([
      { type: "paragraph", html: '<ul><li style="text-align: right">Fees</li></ul>' },
    ]);
  });

  it("keeps tables as paragraph HTML for public rendering", () => {
    const html = "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>";
    expect(richTextBlocksFromHtml(html, 11)).toEqual([
      { type: "paragraph", html },
    ]);
  });

  it("keeps bare text, drops empty nodes and clamps heading depth", () => {
    expect(richTextBlocksFromHtml("<h1>Title</h1><p> </p><span>Loose</span>", 11)).toEqual([
      { type: "heading", level: 2, text: "Title" },
      { type: "paragraph", html: "<p><span>Loose</span></p>" },
    ]);
    expect(richTextBlocksFromHtml("", 11)).toEqual([]);
  });
});

describe("richTextIsEmpty", () => {
  it("treats markup-only content as empty", () => {
    expect(richTextIsEmpty("")).toBe(true);
    expect(richTextIsEmpty("<p><br></p>")).toBe(true);
    expect(richTextIsEmpty("<img alt='Campus'>")).toBe(false);
    expect(richTextIsEmpty("<p>Hello</p>")).toBe(false);
  });
});

describe("htmlFromPageBlocks and splitPageBlocksForEditor", () => {
  it("rebuilds editor HTML from leading rich-text blocks", () => {
    const html = htmlFromPageBlocks(
      [
        { type: "heading", level: 2, text: "Welcome" },
        { type: "paragraph", html: "<p>Hello <strong>world</strong></p>" },
        { type: "list", style: "unordered", items: ["One", "Two"] },
        { type: "image", ref: `sites/11/assets/${UUID}`, alt: "Campus" },
      ],
      11,
    );
    expect(html).toContain("<h2>Welcome</h2>");
    expect(html).toContain("<p>Hello <strong>world</strong></p>");
    expect(html).toContain("<ul><li>One</li><li>Two</li></ul>");
    expect(html).toContain(`data-asset-id="${UUID}"`);
    expect(html).toContain('alt="Campus"');
    expect(htmlFromPageBlocks([
      { type: "image", ref: `sites/11/assets/${UUID}`, alt: "One", style: "width: 32%; display: inline-block" },
      { type: "image", ref: `sites/11/assets/${UUID}`, alt: "Two", style: "width: 32%; display: inline-block" },
    ], 11)).toContain('text-align: center');
    expect(htmlFromPageBlocks([
      { type: "paragraph", html: "<p>Body</p>" },
      { type: "button", label: "Learn more", href: "/apply" },
      { type: "section", heading: "Details", children: [{ type: "paragraph", html: "<p>After button</p>" }] },
    ], 11)).toContain("Learn more");
    expect(pageBlocksNeedBuilder([{ type: "slider", slides: [] }])).toBe(true);
    expect(pageBlocksNeedBuilder([{ type: "paragraph", html: "<p>Body</p>" }])).toBe(false);
    expect(editorHtmlFromPageBlocks([{ type: "heading", level: 2, text: "Welcome" }], 11)).toContain("Welcome");
    expect(editorHtmlFromLegacyPost({ editor_document: null, content: "Old client edit", blocks: [] }, 11)).toContain("Old client edit");
  });

  it("splits leading rich-text from structured extras", () => {
    const { html, structured } = splitPageBlocksForEditor(
      [
        { type: "heading", level: 2, text: "About" },
        { type: "paragraph", html: "<p>Body</p>" },
        { type: "button", label: "Learn more", href: "/apply" },
        { type: "paragraph", html: "<p>After button stays structured</p>" },
      ],
      11,
    );
    expect(html).toBe("<h2>About</h2><p>Body</p>");
    expect(structured).toEqual([
      { type: "button", label: "Learn more", href: "/apply" },
      { type: "paragraph", html: "<p>After button stays structured</p>" },
    ]);
  });

  it("shows Visual Builder text and portraits in the normal Page editor", () => {
    const html = htmlFromVisualLayout({
      schema_version: 1,
      rows: [{
        id: "row-1",
        type: "section",
        columns: [{
          id: "col-1",
          type: "column",
          children: [
            {
              id: "people-1",
              type: "people",
              props: {
                items: [{ id: "p1", name: "Yechale Kebede, PhD", title: "President", asset_id: UUID, alt: "Portrait", links: [{ platform: "linkedin", url: "https://et.linkedin.com/in/yechale-kebede" }] }],
              },
            },
            { id: "editor-1", type: "editor", props: { html: "<p>Welcome to the University of Gondar.</p>" } },
          ],
        }],
      }],
    });
    expect(html).toContain("Yechale Kebede, PhD");
    expect(html).toContain("President");
    expect(html).toContain("linkedin");
    expect(html).toContain(`data-asset-id="${UUID}"`);
    expect(html).toContain("data-node-id=");
    expect(html).toContain("Welcome to the University of Gondar.");
    const prepared = editorHtmlFromVisualLayout({
      schema_version: 1,
      rows: [{
        id: "row-1",
        type: "section",
        columns: [{
          id: "col-1",
          type: "column",
          children: [
            {
              id: "people-1",
              type: "people",
              props: {
                items: [{ id: "p1", name: "Yechale Kebede, PhD", title: "President", asset_id: UUID }],
              },
            },
            { id: "editor-1", type: "editor", props: { html: "<blockquote>Welcome to the University of Gondar.</blockquote>" } },
          ],
        }],
      }],
    });
    expect(normalizeArticleDocument({ schema_version: 1, html: prepared }).html).toContain("Yechale Kebede, PhD");
    expect(prepared).toContain("Welcome to the University of Gondar.");
    expect(prepareEditorHtml(`<img data-asset-id="${UUID}" alt="">`)).toContain("data-node-id=");
  });
});
