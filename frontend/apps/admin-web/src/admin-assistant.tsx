"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";

import { APP_BASE_PATH } from "@/base-path";
import { AssistantMarkdown } from "@/admin-assistant-markdown";
import {
  activeConversation,
  adminSources,
  clearStore,
  conversationTitle,
  emptyConversation,
  emptyStore,
  newId,
  type AssistantStore,
  type ChatMessage,
  type ChatSource,
  type Feedback,
} from "@/admin-assistant-store";
import { useCurrentWorkspace } from "@/workspace";

function quickActions(site: { permissions: string[]; enabledModuleCodes: string[] } | null) {
  const permissions = site?.permissions ?? [];
  const modules = site?.enabledModuleCodes ?? [];
  const actions = [
    { label: "View Site statistics", question: "How many published pages and posts does this Site have?" },
    { label: "Explain my permissions", question: "What can my role do on this Site?" },
  ];
  if (!site || modules.includes("EVENTS")) actions.push({ label: "Find an event", question: "Any upcoming events?" });
  if (!site || permissions.includes("content.pages.view") || permissions.includes("content.posts.view")) {
    actions.push({ label: "Check unpublished content", question: "What unpublished pages and posts can I see?" });
  }
  if (!site || permissions.includes("content.pages.create")) {
    actions.push({ label: "How do I create a page?", question: "How can I create a page?" });
  }
  return actions;
}

const SITE_KEY = "uog-admin-assistant-site";
const TITLE_ID = "admin-assistant-title";
const DIALOG_ID = "admin-assistant-dialog";

function assistantErrorMessage(body: unknown, fallback: string) {
  if (!body || typeof body !== "object") return fallback;
  const record = body as {
    detail?: unknown;
    error?: { message?: unknown; details?: unknown };
  };
  if (typeof record.detail === "string" && record.detail.trim()) return record.detail;
  const details = record.error?.details;
  if (details && typeof details === "object" && "detail" in details) {
    const detail = (details as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail) && typeof detail[0] === "string") return detail[0];
  }
  if (typeof record.error?.message === "string" && record.error.message.trim()) {
    return record.error.message;
  }
  return fallback;
}

const iconTarget = { minWidth: 40, minHeight: 40 } as const;

function historyWhen(updatedAt: number) {
  const delta = Math.max(0, Date.now() - updatedAt);
  if (delta < 60_000) return "Just now";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} min ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} hr ago`;
  if (delta < 604_800_000) return `${Math.floor(delta / 86_400_000)} d ago`;
  return new Date(updatedAt).toLocaleDateString();
}

function DeleteIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 7h14M10 7V5h4v2M8 7l.7 12h6.6L16 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface SiteChoice {
  id: number;
  name: string;
}

function AssistantMark({ size = 28 }: { size?: number }) {
  return (
    <Box component="svg" aria-hidden viewBox="0 0 32 32" sx={{ width: size, height: size, display: "block" }}>
      <path d="M6.5 15.5a9.5 9.5 0 0 1 19 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="4" y="14.2" width="4.2" height="7.2" rx="2.1" fill="currentColor" />
      <rect x="23.8" y="14.2" width="4.2" height="7.2" rx="2.1" fill="currentColor" />
      <path d="M26 21.4v1.3a3.2 3.2 0 0 1-3.2 3.2h-2.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="20.2" cy="25.9" r="1.15" fill="currentColor" />
      <path d="M12.4 13.1c0-2 1.5-3.4 3.6-3.4s3.6 1.4 3.6 3.3c0 1.5-.8 2.3-2.1 3-.9.5-1.3 1.1-1.3 2.1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="16" cy="21.4" r="1.15" fill="currentColor" />
    </Box>
  );
}

function contrastOn(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  const luma = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  return luma > 0.62 ? "#102033" : "#ffffff";
}

function historyFor(messages: ChatMessage[]) {
  return messages
    .filter((item) => item.content.trim())
    .slice(-12)
    .map((item) => ({ role: item.role, content: item.content }));
}

async function readStream(
  response: Response,
  onDelta: (text: string) => void,
  onSources: (sources: ChatSource[]) => void,
  signal: AbortSignal,
) {
  if (!response.body) throw new Error("empty");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  let sources: ChatSource[] = [];
  let detail = "";
  let conversationId = "";
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const event = part.match(/^event: (.+)$/m)?.[1] ?? "message";
      const dataLine = part.split("\n").find((line) => line.startsWith("data:"));
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine.slice(5).trim()) as { text?: string; answer?: string; detail?: string; sources?: unknown; conversation_id?: string };
      if (event === "sources" || event === "done") {
        const next = adminSources(payload.sources);
        // "done" carries the final citations, which may be fewer than the
        // retrieved candidates announced earlier (or none at all).
        if (next.length || (event === "done" && Array.isArray(payload.sources))) {
          sources = next;
          onSources(next);
        }
      }
      if (event === "delta" && payload.text) {
        answer += payload.text;
        onDelta(answer);
      } else if (event === "done" && typeof payload.answer === "string") {
        answer = payload.answer;
        onDelta(answer);
        if (typeof payload.conversation_id === "string") conversationId = payload.conversation_id;
      } else if (event === "error") {
        detail = payload.detail || "The assistant could not answer just now.";
      }
    }
  }
  if (detail) throw new Error(detail);
  return { answer, sources, conversationId };
}

function sourceLabel(kind: string) {
  if (kind === "post") return "Post";
  if (kind === "document") return "Document";
  if (kind === "event") return "Event";
  if (kind === "staff") return "Staff";
  if (kind === "job") return "Job";
  if (kind === "knowledge") return "Knowledge";
  if (kind === "inventory") return "Site";
  return "Page";
}

function RelatedLinks({ sources, color }: { sources: ChatSource[]; color: string }) {
  if (!sources.length) return null;
  return (
    <Stack spacing={0.4} sx={{ mt: 0.8 }}>
      <Typography variant="caption" color="text.secondary">Sources</Typography>
      {sources.map((source, index) => (
        <Typography key={`${source.kind}-${source.href}`} variant="body2">
          <Box
            component="a"
            href={source.href}
            target={source.href.startsWith("http") ? "_blank" : undefined}
            rel={source.href.startsWith("http") ? "noopener noreferrer" : undefined}
            sx={{ color, fontWeight: 600, textDecoration: "none", "&:hover": { textDecoration: "underline" } }}
          >
            Source {index + 1}. {sourceLabel(source.kind)}: {source.title}
          </Box>
        </Typography>
      ))}
    </Stack>
  );
}

function rememberedSite(): number | null {
  try {
    const raw = sessionStorage.getItem(SITE_KEY);
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

export function AdminAssistant() {
  const workspace = useCurrentWorkspace();
  const routeSite = workspace.state.status === "ready" ? workspace.state.data.site : null;
  const siteReady = workspace.state.status === "ready";
  const assistantEnabled = Boolean(routeSite?.enabledModuleCodes.includes("ASSISTANT"));
  const [platformSiteId, setPlatformSiteId] = useState<number | null>(null);
  const [sites, setSites] = useState<SiteChoice[]>([]);
  const siteId = routeSite?.id ?? platformSiteId;
  const siteName = routeSite?.name || sites.find((row) => row.id === siteId)?.name || "Site";
  const [open, setOpen] = useState(false);
  const platformMode = siteReady && !routeSite;
  useEffect(() => {
    if (!platformMode) return;
    setPlatformSiteId(rememberedSite());
    void (async () => {
      const rows: SiteChoice[] = [];
      let page = 1;
      let count = Number.POSITIVE_INFINITY;
      while (rows.length < count && page <= 20) {
        const response = await fetch(`${APP_BASE_PATH}/api/workspace/sites/?page_size=50&page=${page}`, { cache: "no-store" });
        if (!response.ok) break;
        const body = await response.json().catch(() => null);
        const batch = Array.isArray(body?.results) ? body.results : [];
        count = Number(body?.count) || batch.length;
        for (const row of batch) {
          if (Number.isSafeInteger(row?.id) && typeof row?.name === "string") rows.push({ id: row.id, name: row.name });
        }
        if (!batch.length) break;
        page += 1;
      }
      setSites(rows);
    })().catch(() => undefined);
  }, [platformMode]);

  if (!siteReady || (routeSite && !assistantEnabled)) return null;
  // Remount only when the Site or the signed-in account changes. Background
  // refetches (window focus, visibility) must not discard an open chat.
  const identity = workspace.state.status === "ready" ? workspace.state.data.cacheIdentity ?? "" : "";
  return <AdminChat key={JSON.stringify([siteId, identity])}
    {...{ siteId, siteName, sites, open, setOpen, platformMode, setPlatformSiteId, routeSite }} />;
}

function AdminChat({ siteId, siteName, sites, open, setOpen, platformMode, setPlatformSiteId, routeSite }: {
  siteId: number | null;
  siteName: string;
  sites: SiteChoice[];
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  platformMode: boolean;
  setPlatformSiteId: (id: number) => void;
  routeSite: Parameters<typeof quickActions>[0];
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const theme = useTheme();
  const listRef = useRef<AbortController | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [question, setQuestion] = useState("");
  const [store, setStore] = useState<AssistantStore>(() => emptyStore());
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [appearance, setAppearance] = useState({ display_name: "", color: "", panel_width: 360 });
  const [viewerName, setViewerName] = useState("");
  const [available, setAvailable] = useState(true);
  const scroller = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const detailRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    abortRef.current?.abort();
    detailRef.current?.abort();
  }, []);
  const [streamSources, setStreamSources] = useState<ChatSource[]>([]);
  const storeRef = useRef(store);
  storeRef.current = store;

  const conversation = activeConversation(store);
  const historyRows = store.conversations.filter((row) => `${row.title} ${row.messages.map((item) => item.content).join(" ")}`.toLowerCase().includes(historyQuery.trim().toLowerCase()));
  const title = appearance.display_name.trim() || `${siteName} Assistant`;
  const primary = /^#[0-9A-Fa-f]{6}$/.test(appearance.color) ? appearance.color : theme.palette.primary.main;
  const onPrimary = contrastOn(primary.startsWith("#") ? primary : "#004B87");
  const accent = theme.palette.secondary.main;
  const width = Math.min(520, Math.max(300, appearance.panel_width || 360));


  useEffect(() => {
    void fetch(`${APP_BASE_PATH}/api/assistant/viewer`, { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!body || typeof body !== "object") return;
        setViewerName(typeof body.name === "string" ? body.name.trim() : "");
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!siteId) {
      setStore(emptyStore());
      setAvailable(true);
      return;
    }
    clearStore(siteId);
    setAvailable(true);
    void fetch(`${APP_BASE_PATH}/api/assistant/sites/${siteId}/appearance`, { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 404) {
          setAvailable(false);
          return null;
        }
        return response.ok ? response.json() : null;
      })
      .then((body) => {
        if (!body || typeof body !== "object") return;
        setAppearance({
          display_name: typeof body.display_name === "string" ? body.display_name : "",
          color: typeof body.color === "string" ? body.color : "",
          panel_width: Number(body.panel_width) || 360,
        });
      })
      .catch(() => undefined);
  }, [siteId]);



  useEffect(() => {
    if (!historyOpen || !siteId) return;
    const controller = new AbortController();
    listRef.current = controller;
    void fetch(`${APP_BASE_PATH}/api/assistant/sites/${siteId}/conversations/?q=${encodeURIComponent(historyQuery)}`, { signal: controller.signal, cache: "no-store", credentials: "same-origin" })
      .then(async response => {
        if (controller.signal.aborted) return null;
        if (response.status === 401 || response.status === 403) {
          stop();
          setStore(emptyStore());
          setError("History is unavailable. Check your sign-in and permissions.");
          return null;
        }
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((rows) => {
        if (controller.signal.aborted || !Array.isArray(rows) || !rows.length) return;
        setStore((current) => {
          const known = new Set(current.conversations.map((row) => row.id));
          const extra = rows
            .filter((row: { id?: string; title?: string }) => typeof row.id === "string" && !known.has(row.id))
            .map((row: { id: string; title?: string; updated_at?: string }) => ({
              id: row.id,
              title: typeof row.title === "string" && row.title.trim() ? row.title : "Conversation",
              updatedAt: Date.parse(row.updated_at || "") || Date.now(),
              messages: [],
            }));
          return extra.length ? { ...current, conversations: [...extra, ...current.conversations].slice(0, 20) } : current;
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load history. Reopen history to retry.");
      });
    return () => controller.abort();
  }, [historyOpen, siteId, historyQuery]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [conversation?.messages, streamText, busy, open, historyOpen]);

  useEffect(() => {
    if (!open || historyOpen) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open, historyOpen, siteId]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      setHistoryOpen(false);
      launcherRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const lastAssistantId = useMemo(() => {
    const messages = conversation?.messages ?? [];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "assistant") return messages[index].id;
    }
    return "";
  }, [conversation]);



  function chooseSite(nextId: number) {
    setPlatformSiteId(nextId);
    try {
      sessionStorage.setItem(SITE_KEY, String(nextId));
    } catch {
      undefined;
    }
    setError("");
    setQuestion("");
  }

  function updateConversation(updater: (current: AssistantStore) => AssistantStore) {
    setStore((current) => updater(current));
  }

  function replaceActive(messages: ChatMessage[], titleText?: string) {
    updateConversation((current) => ({
      ...current,
      conversations: current.conversations.map((row) => (
        row.id === current.activeId
          ? { ...row, messages, title: titleText ?? row.title, updatedAt: Date.now() }
          : row
      )),
    }));
  }

  async function ask(raw?: string, options?: { regenerate?: boolean; resume?: boolean }) {
    if (!siteId || !available) return;
    const current = activeConversation(storeRef.current);
    const message = (raw ?? question).trim();
    if ((!options?.regenerate && !options?.resume && message.length < 2) || busy) return;
    const prior = options?.regenerate
      ? current.messages.filter((item, index, rows) => !(index === rows.length - 1 && item.role === "assistant"))
      : current.messages;
    const userMessage = options?.regenerate || options?.resume
      ? [...prior].reverse().find((item) => item.role === "user")
      : null;
    const prompt = options?.regenerate || options?.resume ? userMessage?.content ?? "" : message;
    if (prompt.length < 2) return;
    const reuseUser = Boolean(options?.regenerate || options?.resume);
    const history = historyFor(reuseUser ? prior.slice(0, -1) : prior);
    const nextMessages = reuseUser
      ? prior
      : [...prior, { id: newId(), role: "user" as const, content: prompt }];
    const nextTitle = current.messages.length === 0 || current.title === "New conversation"
      ? conversationTitle(prompt)
      : current.title;
    replaceActive(nextMessages, nextTitle);
    setQuestion("");
    setBusy(true);
    setError("");
    setStreamText("");
    setStreamSources([]);
    setHistoryOpen(false);
    const controller = new AbortController();
    detailRef.current?.abort();
    abortRef.current = controller;
    try {
      const response = await fetch(`${APP_BASE_PATH}/api/assistant/sites/${siteId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        credentials: "same-origin",
        body: JSON.stringify({ message: prompt, history, stream: true, conversation_id: current.id }),
        signal: controller.signal,
      });
      const contentType = response.headers.get("content-type") || "";
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) setStore(emptyStore());
      if (!response.ok || !contentType.includes("text/event-stream")) {
        const body = await response.json().catch(() => null);
        setError(assistantErrorMessage(body, "The assistant could not answer just now."));
        return;
      }
      const result = await readStream(response, (text) => {
        setStreamText(text);
      }, (sources) => {
        setStreamSources(sources);
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.answer.trim()) {
        setError("The assistant could not answer just now.");
        return;
      }
      replaceActive([...nextMessages, { id: newId(), role: "assistant", content: result.answer, feedback: "", sources: result.sources }], nextTitle);
      if (result.conversationId && result.conversationId !== current.id) {
        setStore((value) => ({
          activeId: result.conversationId,
          conversations: value.conversations.map((row) => (row.id === current.id ? { ...row, id: result.conversationId } : row)),
        }));
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error && cause.message !== "empty" ? cause.message : "The assistant could not answer just now.");
    } finally {
      abortRef.current = null;
      setBusy(false);
      setStreamText("");
      setStreamSources([]);
    }
  }

  function stop() {
    abortRef.current?.abort();
    detailRef.current?.abort();
  }

  function startNew() {
    stop();
    const conversationRow = emptyConversation();
    setStore((current) => ({
      activeId: conversationRow.id,
      conversations: [conversationRow, ...current.conversations.filter((row) => row.messages.length)].slice(0, 20),
    }));
    setHistoryOpen(false);
    setError("");
    setQuestion("");
  }

  async function removeHistory(id?: string) {
    if (deleting) return;
    stop();
    listRef.current?.abort();
    setError("");
    setDeleting(true);
    try {
      if (siteId) {
        const base = `${APP_BASE_PATH}/api/assistant/sites/${siteId}/conversations`;
        const response = await fetch(id ? base + "/" + encodeURIComponent(id) : base + "/", {
          method: "DELETE", credentials: "same-origin",
        });
        if (response.status === 401 || response.status === 403) {
          setStore(emptyStore());
          setError("Deletion was denied. Check your sign-in and permissions.");
          return;
        }
        // A conversation the server never saved (or already removed) answers
        // 404; for a single row that is the outcome the user asked for.
        if (response.status !== 204 && !(id && response.status === 404)) throw new Error();
      }
      if (id) {
        setStore(current => {
          const remaining = current.conversations.filter(row => row.id !== id);
          if (current.activeId !== id) return { ...current, conversations: remaining };
          const next = emptyStore();
          return { ...next, conversations: [...next.conversations, ...remaining] };
        });
      } else {
        setStore(emptyStore());
        setHistoryOpen(false);
        setHistoryQuery("");
        setQuestion("");
      }
    } catch {
      setError("Could not confirm deletion. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  function openConversation(id: string) {
    stop();
    setHistoryOpen(false);
    setError("");
    if (!siteId) {
      setStore((current) => ({ ...current, activeId: id }));
      return;
    }
    const controller = new AbortController();
    detailRef.current = controller;
    void fetch(`${APP_BASE_PATH}/api/assistant/sites/${siteId}/conversations/${id}`, { signal: controller.signal, cache: "no-store", credentials: "same-origin" })
      .then(async (response) => {
        if (controller.signal.aborted) return null;
        if (response.status === 401 || response.status === 403) {
          setStore(emptyStore());
          setError("History is unavailable. Check your sign-in and permissions.");
          return null;
        }
        if (response.status === 404) {
          setStore((current) => {
            const remaining = current.conversations.filter((row) => row.id !== id);
            if (current.activeId !== id && remaining.length) return { ...current, conversations: remaining };
            const next = emptyStore();
            return { ...next, conversations: [...next.conversations, ...remaining] };
          });
          setError("That conversation is no longer available.");
          return null;
        }
        if (!response.ok) throw new Error("Unavailable");
        return response.json();
      })
      .then((body) => {
        if (controller.signal.aborted || body === null) return;
        if (!body || !Array.isArray(body.messages)) {
          throw new Error("Unavailable");
        }
        setStore((current) => ({
          activeId: id,
          conversations: current.conversations.map((row) => (
            row.id === id
              ? {
                  ...row,
                  title: typeof body.title === "string" ? body.title : row.title,
                  messages: body.messages.map((item: { id?: string; role?: string; content?: string; sources?: unknown }) => ({
                    id: typeof item.id === "string" ? item.id : newId(),
                    role: item.role === "assistant" ? "assistant" : "user",
                    content: typeof item.content === "string" ? item.content : "",
                    sources: adminSources(item.sources),
                  })),
                }
              : row
          )),
        }));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // A transient failure must not discard the list or the open chat.
        setError("Could not load this conversation. Reopen history to retry.");
      });
  }

  async function rate(message: ChatMessage, rating: Feedback) {
    if (!siteId) return;
    const next = message.feedback === rating ? "" : rating;
    const questionText = [...conversation.messages].reverse().find((item) => item.role === "user")?.content ?? "";
    replaceActive(conversation.messages.map((item) => (item.id === message.id ? { ...item, feedback: next } : item)));
    await fetch(`${APP_BASE_PATH}/api/assistant/sites/${siteId}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        conversation_id: conversation.id,
        message_id: message.id,
        rating: next,
        question: questionText,
        answer: message.content,
      }),
    }).catch(() => undefined);
  }

  async function copyAnswer(message: ChatMessage) {
    try {
      const links = (message.sources ?? []).map((source) => `${source.title}: ${source.href}`).join("\n");
      await navigator.clipboard.writeText(links ? `${message.content}\n\n${links}` : message.content);
      setCopied(message.id);
      window.setTimeout(() => setCopied((current) => (current === message.id ? "" : current)), 1500);
    } catch {
      setError("The answer could not be copied.");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask();
  }

  const visibleMessages = conversation?.messages ?? [];

  return (
    <Box sx={{
      position: "fixed",
      right: open
        ? { xs: "calc(12px + env(safe-area-inset-right))", sm: "calc(80px + env(safe-area-inset-right))" }
        : "calc(80px + env(safe-area-inset-right))",
      bottom: "calc(24px + env(safe-area-inset-bottom))",
      zIndex: 1200,
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-end",
    }}>
      {open ? (
        <Paper
          id={DIALOG_ID}
          role="dialog"
          aria-labelledby={TITLE_ID}
          elevation={8}
          sx={{
            width: { xs: `min(calc(100vw - 24px), ${width}px)`, sm: width },
            maxWidth: { xs: "calc(100vw - 24px)", sm: width },
            height: { xs: "min(78vh, 620px)", sm: 560 },
            mb: 1.5,
            borderRadius: "22px",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            bgcolor: "background.default",
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center" sx={{ px: 1.5, py: 1.25, bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider" }}>
            <Box sx={{ width: 36, height: 36, borderRadius: "50%", bgcolor: primary, color: onPrimary, display: "grid", placeItems: "center", flex: "0 0 auto" }}>
              <AssistantMark size={22} />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography id={TITLE_ID} sx={{ fontWeight: 700, lineHeight: 1.2 }} noWrap>{title}</Typography>
              <Typography variant="caption" sx={{ color: "success.main", display: "flex", alignItems: "center", gap: 0.6 }}>
                <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "success.main", display: "inline-block" }} />
                Administrative AI Agent
              </Typography>
            </Box>
            <IconButton aria-label="Conversation history" size="small" onClick={() => setHistoryOpen((value) => !value)} sx={iconTarget}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M5 6h14M5 12h14M5 18h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </IconButton>
            <IconButton aria-label="New conversation" size="small" onClick={startNew} sx={iconTarget}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </IconButton>
            <IconButton aria-label="Minimize chat" size="small" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} sx={iconTarget}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 12h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </IconButton>
          </Stack>

          {platformMode ? (
            <Box sx={{ px: 1.5, py: 1, bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider" }}>
              <TextField
                select
                size="small"
                fullWidth
                label="Site"
                value={siteId ?? ""}
                onChange={(event) => chooseSite(Number(event.target.value))}
              >
                {sites.map((site) => (
                  <MenuItem key={site.id} value={site.id}>{site.name}</MenuItem>
                ))}
              </TextField>
            </Box>
          ) : null}

          {historyOpen ? (
            <Box sx={{ flex: 1, overflow: "auto", px: 1.5, py: 1.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography sx={{ fontWeight: 700 }}>Conversations</Typography>
                <Button size="small" disabled={deleting} onClick={() => void removeHistory()} sx={{ textTransform: "none" }}>Clear history</Button>
              </Stack>
              {error && <Typography role="alert" color="error" variant="body2">{error}</Typography>}
              <Box
                component="input"
                value={historyQuery}
                onChange={(event) => setHistoryQuery(event.target.value)}
                placeholder="Search conversations"
                aria-label="Search conversations"
                sx={{ width: "100%", mb: 1, minHeight: 40, border: "1px solid", borderColor: "divider", borderRadius: 1, px: 1.25, font: "inherit", "&:focus-visible": { outline: "3px solid", outlineColor: primary, outlineOffset: 2 } }}
              />
              <Stack spacing={0.25} component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                {historyRows.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">No saved conversations match this search.</Typography>
                ) : null}
                {historyRows.map((row) => {
                  const active = row.id === store.activeId;
                  return (
                    <Stack
                      key={row.id}
                      component="li"
                      direction="row"
                      alignItems="center"
                      sx={{
                        borderRadius: 1.5,
                        bgcolor: active ? "action.selected" : "transparent",
                        "&:hover": { bgcolor: active ? "action.selected" : "action.hover" },
                      }}
                    >
                      <Button
                        disabled={deleting} onClick={() => openConversation(row.id)}
                        aria-current={active ? "true" : undefined}
                        sx={{ flex: 1, minWidth: 0, justifyContent: "flex-start", textAlign: "left", textTransform: "none", color: "text.primary", px: 1.25, py: 1, borderRadius: 1.5 }}
                      >
                        <Box sx={{ minWidth: 0, width: "100%" }}>
                          <Typography sx={{ fontWeight: active ? 700 : 600 }} noWrap>{row.title}</Typography>
                          <Typography variant="caption" color="text.secondary">{historyWhen(row.updatedAt)}</Typography>
                        </Box>
                      </Button>
                      <IconButton
                        aria-label={`Delete ${row.title}`}
                        disabled={deleting} onClick={() => void removeHistory(row.id)}
                        sx={{ ...iconTarget, color: "text.secondary", mr: 0.25, "&:hover": { color: "error.main" } }}
                      >
                        <DeleteIcon />
                      </IconButton>
                    </Stack>
                  );
                })}
              </Stack>
            </Box>
          ) : (
            <Box ref={scroller} role="log" aria-relevant="additions text" aria-live="off" sx={{ flex: 1, overflow: "auto", px: 1.5, py: 1.5 }}>
              <Typography
                role="status"
                aria-live="polite"
                sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}
              >
                {busy ? (streamText ? "The assistant is answering." : "Looking through this site.") : ""}
              </Typography>
              {!siteId ? (
                <Typography variant="body2" color="text.secondary">Choose a Site to ask about its content.</Typography>
              ) : !available ? (
                <Typography variant="body2" color="text.secondary">The assistant is not enabled for this Site.</Typography>
              ) : (
                <>
                  {visibleMessages.length === 0 ? (
                    <Typography variant="body2" sx={{ mb: 1.5 }}>
                      {viewerName
                        ? `Welcome, ${viewerName}. I am the Administrative AI Agent. I can answer from the Site content your role can see, and I can explain administration steps your role can do.`
                        : "Welcome. I am the Administrative AI Agent. I can answer from the Site content your role can see, and I can explain administration steps your role can do."}
                    </Typography>
                  ) : null}
                  <Stack spacing={1}>
                    {visibleMessages.map((item) => (
                      <Box key={item.id} sx={{ alignSelf: item.role === "user" ? "flex-end" : "flex-start", maxWidth: "92%" }}>
                        <Box
                          sx={{
                            px: 1.4,
                            py: 1,
                            borderRadius: item.role === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                            bgcolor: item.role === "user" ? primary : "background.paper",
                            color: item.role === "user" ? onPrimary : "text.primary",
                            boxShadow: item.role === "user" ? "none" : "0 1px 2px rgba(16, 24, 40, 0.06)",
                          }}
                        >
                          {item.role === "assistant" ? (
                            <>
                              <AssistantMarkdown text={item.content} />
                              <RelatedLinks sources={item.sources ?? []} color={primary} />
                            </>
                          ) : (
                            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{item.content}</Typography>
                          )}
                        </Box>
                        {item.role === "assistant" ? (
                          <Stack direction="row" spacing={0.25} sx={{ mt: 0.25 }}>
                            <IconButton aria-label={copied === item.id ? "Copied" : "Copy response"} size="small" onClick={() => void copyAnswer(item)} sx={iconTarget}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.7" /><path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" stroke="currentColor" strokeWidth="1.7" /></svg>
                            </IconButton>
                            <IconButton aria-label="Like response" size="small" color={item.feedback === "like" ? "primary" : "default"} onClick={() => void rate(item, "like")} sx={iconTarget}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill={item.feedback === "like" ? "currentColor" : "none"}><path d="M7 11v9H4v-9h3Zm3 9h7.2a2 2 0 0 0 2-1.6l1.2-6A2 2 0 0 0 18.4 10H14l.6-3.2A2 2 0 0 0 12.7 4L10 11v9Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
                            </IconButton>
                            <IconButton aria-label="Dislike response" size="small" color={item.feedback === "dislike" ? "primary" : "default"} onClick={() => void rate(item, "dislike")} sx={iconTarget}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill={item.feedback === "dislike" ? "currentColor" : "none"}><path d="M7 13V4H4v9h3Zm3-9h7.2a2 2 0 0 1 2 1.6l1.2 6A2 2 0 0 1 18.4 14H14l.6 3.2A2 2 0 0 1 12.7 20L10 13V4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
                            </IconButton>
                            {item.id === lastAssistantId && !busy ? (
                              <IconButton aria-label="Regenerate response" size="small" onClick={() => void ask(undefined, { regenerate: true })} sx={iconTarget}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 12a8 8 0 1 1-2.3-5.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /><path d="M20 5v5h-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                              </IconButton>
                            ) : null}
                          </Stack>
                        ) : null}
                      </Box>
                    ))}
                    {busy ? (
                      <Box sx={{ alignSelf: "flex-start", maxWidth: "92%", px: 1.4, py: 1, borderRadius: "16px 16px 16px 4px", bgcolor: "background.paper" }}>
                        {streamText ? (
                          <>
                            <AssistantMarkdown text={streamText} />
                            <RelatedLinks sources={streamSources} color={primary} />
                          </>
                        ) : (
                          <Typography variant="body2" color="text.secondary">Looking through this site…</Typography>
                        )}
                      </Box>
                    ) : null}
                  </Stack>
                  {visibleMessages.length === 0 && !busy ? (
                    <Stack spacing={1} sx={{ mt: 2 }}>
                      {quickActions(routeSite).map((action) => (
                        <Button
                          key={action.label}
                          variant="outlined"
                          onClick={() => void ask(action.question)}
                          sx={{ alignSelf: "flex-start", borderRadius: 999, textTransform: "none", borderColor: primary, color: primary }}
                        >
                          {action.label}
                        </Button>
                      ))}
                    </Stack>
                  ) : null}
                  {error ? (
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                      <Typography role="alert" color="error" variant="body2">{error}</Typography>
                      <Button size="small" onClick={() => void ask(undefined, { resume: true })} sx={{ textTransform: "none" }}>Retry</Button>
                    </Stack>
                  ) : null}
                </>
              )}
            </Box>
          )}

          <Box component="form" onSubmit={submit} sx={{ p: 1.25, bgcolor: "background.paper", borderTop: "1px solid", borderColor: "divider" }}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Box
                component="input"
                ref={inputRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Enter message"
                aria-label="Message"
                disabled={busy || !siteId || !available}
                sx={{
                  flex: 1,
                  minHeight: 40,
                  border: "1px solid",
                  borderColor: "transparent",
                  bgcolor: "action.hover",
                  borderRadius: 999,
                  px: 1.75,
                  py: 1.15,
                  font: "inherit",
                  "&:focus-visible": {
                    outline: "3px solid",
                    outlineColor: primary,
                    outlineOffset: 2,
                  },
                }}
              />
              {busy ? (
                <IconButton aria-label="Stop generation" onClick={stop} sx={{ ...iconTarget, bgcolor: primary, color: onPrimary }}>
                  <svg width="16" height="16" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
                </IconButton>
              ) : (
                <IconButton
                  type="submit"
                  aria-label="Send message"
                  disabled={question.trim().length < 2 || !siteId || !available}
                  sx={{ ...iconTarget, bgcolor: primary, color: onPrimary, "&.Mui-disabled": { bgcolor: "action.disabledBackground", color: onPrimary } }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M4 12 20 4l-6.5 16-2.2-6.3L4 12Z" fill="currentColor" /></svg>
                </IconButton>
              )}
            </Stack>
          </Box>
        </Paper>
      ) : null}
      <IconButton
        ref={launcherRef}
        aria-label={open ? `Minimize ${title}` : title}
        aria-expanded={open}
        aria-controls={DIALOG_ID}
        onClick={() => setOpen((value) => !value)}
        sx={{
          width: 52,
          height: 52,
          bgcolor: primary,
          color: onPrimary,
          border: "2px solid",
          borderColor: accent,
          boxShadow: `0 8px 20px ${primary}55`,
          animation: open ? "none" : "askUogBob 2.8s ease-in-out infinite, askUogPulse 2.4s ease-out infinite",
          "@keyframes askUogBob": {
            "0%, 100%": { transform: "translateY(0)" },
            "50%": { transform: "translateY(-5px)" },
          },
          "@keyframes askUogPulse": {
            "0%": { boxShadow: `0 0 0 0 ${primary}66` },
            "70%": { boxShadow: `0 0 0 12px ${primary}00` },
            "100%": { boxShadow: `0 0 0 0 ${primary}00` },
          },
          "@media (prefers-reduced-motion: reduce)": { animation: "none" },
          "&:hover": { bgcolor: primary },
        }}
      >
        <AssistantMark size={30} />
      </IconButton>
    </Box>
  );
}
