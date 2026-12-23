import { Fragment, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";

function safeHref(href: string) {
  const value = href.trim();
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (/^https:\/\/[^\s]+$/i.test(value) || /^http:\/\/[^\s]+$/i.test(value)) return value;
  return "";
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<Box key={key} component="code" sx={{ fontFamily: "ui-monospace, monospace", fontSize: "0.85em" }}>{token.slice(1, -1)}</Box>);
    } else if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link ? safeHref(link[2]) : "";
      nodes.push(href ? <Link key={key} href={href} target={href.startsWith("http") ? "_blank" : undefined} rel={href.startsWith("http") ? "noopener noreferrer" : undefined}>{link?.[1]}</Link> : token);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = start + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function AssistantMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  function flushList(key: string) {
    if (!list) return;
    const items = list.items;
    const ordered = list.ordered;
    blocks.push(
      <Box key={key} component={ordered ? "ol" : "ul"} sx={{ m: 0, pl: 2.2 }}>
        {items.map((item, index) => (
          <Typography key={`${key}-${index}`} component="li" variant="body2" sx={{ mb: 0.4 }}>
            {inline(item, `${key}-${index}`)}
          </Typography>
        ))}
      </Box>,
    );
    list = null;
  }

  lines.forEach((line, index) => {
    const unordered = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
    if (unordered || ordered) {
      const nextOrdered = Boolean(ordered);
      if (!list || list.ordered !== nextOrdered) {
        flushList(`list-${index}`);
        list = { ordered: nextOrdered, items: [] };
      }
      list.items.push((unordered?.[1] || ordered?.[1] || "").trim());
      return;
    }
    flushList(`list-${index}`);
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push(
        <Typography key={`h-${index}`} variant="body2" sx={{ fontWeight: 700, mt: blocks.length ? 0.6 : 0 }}>
          {inline(heading[2], `h-${index}`)}
        </Typography>,
      );
      return;
    }
    if (!line.trim()) return;
    blocks.push(
      <Typography key={`p-${index}`} variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
        {inline(line, `p-${index}`)}
      </Typography>,
    );
  });
  flushList("list-end");
  if (!blocks.length) return <Typography variant="body2">{text}</Typography>;
  return <Box sx={{ display: "grid", gap: 0.6 }}>{blocks.map((block, index) => <Fragment key={index}>{block}</Fragment>)}</Box>;
}
