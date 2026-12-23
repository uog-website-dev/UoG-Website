export type Feedback = "like" | "dislike" | "";

export interface ChatSource {
  title: string;
  href: string;
  kind: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  feedback?: Feedback;
  sources?: ChatSource[];
}

export function adminSources(value: unknown): ChatSource[] {
  if (!Array.isArray(value)) return [];
  const rows: ChatSource[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { title?: unknown; href?: unknown; kind?: unknown };
    const href = typeof row.href === "string" ? row.href.trim() : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    const relative = href.startsWith("/") && !href.startsWith("//");
    const absolute = /^https?:\/\/[^\s]+$/i.test(href);
    if (!title || (!relative && !absolute)) continue;
    rows.push({ title, href, kind: typeof row.kind === "string" ? row.kind : "page" });
  }
  return rows;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface AssistantStore {
  activeId: string;
  conversations: Conversation[];
}

const MAX_CONVERSATIONS = 20;
const MAX_MESSAGES = 40;

export function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function conversationTitle(message: string) {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean) return "New conversation";
  return clean.length > 42 ? `${clean.slice(0, 41)}…` : clean;
}

export function emptyConversation(): Conversation {
  return { id: newId(), title: "New conversation", updatedAt: Date.now(), messages: [] };
}

export function emptyStore(): AssistantStore {
  const conversation = emptyConversation();
  return { activeId: conversation.id, conversations: [conversation] };
}

function storageKey(siteId: number) {
  return `uog-admin-assistant-conversations:${siteId}`;
}

export function loadStore(siteId: number, storage: Pick<Storage, "getItem"> = sessionStorage): AssistantStore {
  try {
    const raw = storage.getItem(storageKey(siteId));
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as AssistantStore;
    if (!parsed || !Array.isArray(parsed.conversations) || !parsed.conversations.length) return emptyStore();
    const conversations = parsed.conversations
      .filter((row) => row && typeof row.id === "string" && Array.isArray(row.messages))
      .slice(0, MAX_CONVERSATIONS)
      .map((row): Conversation => ({
        id: row.id,
        title: typeof row.title === "string" && row.title.trim() ? row.title : "New conversation",
        updatedAt: Number(row.updatedAt) || Date.now(),
        messages: row.messages
          .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
          .slice(-MAX_MESSAGES)
          .map((item): ChatMessage => ({
            id: typeof item.id === "string" ? item.id : newId(),
            role: item.role === "assistant" ? "assistant" : "user",
            content: item.content,
            feedback: item.feedback === "like" || item.feedback === "dislike" ? item.feedback : "",
            sources: adminSources(item.sources),
          })),
      }));
    if (!conversations.length) return emptyStore();
    const activeId = conversations.some((row) => row.id === parsed.activeId) ? parsed.activeId : conversations[0].id;
    return { activeId, conversations };
  } catch {
    return emptyStore();
  }
}

export function saveStore(siteId: number, store: AssistantStore, storage: Pick<Storage, "setItem"> = sessionStorage) {
  const conversations: Conversation[] = store.conversations.slice(0, MAX_CONVERSATIONS).map((row) => ({
    ...row,
    messages: row.messages.slice(-MAX_MESSAGES),
  }));
  storage.setItem(storageKey(siteId), JSON.stringify({ activeId: store.activeId, conversations }));
}

export function clearStore(siteId: number, storage: Pick<Storage, "removeItem"> = sessionStorage) {
  storage.removeItem(storageKey(siteId));
}

export function activeConversation(store: AssistantStore) {
  return store.conversations.find((row) => row.id === store.activeId) ?? store.conversations[0];
}
