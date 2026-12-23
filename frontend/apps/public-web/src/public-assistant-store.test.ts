import { expect, it } from "vitest";
import { conversationTitle, loadStore, saveStore } from "./public-assistant-store";

it("titles a conversation from the first question and restores it from the session", () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
  };
  expect(conversationTitle("  Any upcoming events?  ")).toBe("Any upcoming events?");
  const title = conversationTitle("Any upcoming events on campus this week and next?");
  expect(title.endsWith("…")).toBe(true);
  const store = loadStore("campus.test", storage);
  store.conversations[0].title = title;
  store.conversations[0].messages = [{
    id: "m1",
    role: "assistant",
    content: "Yes.",
    feedback: "like",
    sources: [{ title: "Campus Open Day", href: "/events/campus-open-day", kind: "event" }],
  }];
  saveStore("campus.test", store, storage);
  const restored = loadStore("campus.test", storage);
  expect(restored.conversations[0].title).toBe(title);
  expect(restored.conversations[0].messages[0].feedback).toBe("like");
  expect(restored.conversations[0].messages[0].sources?.[0]?.href).toBe("/events/campus-open-day");
});
