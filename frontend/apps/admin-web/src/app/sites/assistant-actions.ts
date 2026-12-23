"use server";

import { createApiClient } from "@uog/api-client";

import { getAccessToken } from "@/access-token";
import { serializeApiError } from "@/organizations/contract";
import type { ActionResult } from "@/organizations/contract";
import { serverApiFetch } from "@/performance/server-fetch";

export interface AssistantSource {
  title: string;
  href: string;
  kind: string;
}

export interface AssistantGuidance {
  title: string;
  allowed: boolean;
  steps: string[];
  reason: string;
}

export interface AssistantAnswer {
  answer: string;
  sources: AssistantSource[];
  guidance: AssistantGuidance[];
  used_model: boolean;
}

export interface KnowledgeCategory {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
}

export interface KnowledgeArticle {
  id: string;
  category: string;
  category_name: string;
  title: string;
  body: string;
  status: "DRAFT" | "PUBLISHED";
  updated_at: string;
}

export type AssistantProviderId = "groq" | "openai" | "deepseek" | "gemini" | "openai_compatible";

export interface AssistantProviderOption {
  id: AssistantProviderId;
  label: string;
  base_url: string;
  model: string;
  models: string[];
  custom_base_url: boolean;
}

export interface AssistantAgent {
  id: string;
  name: string;
  provider: AssistantProviderId;
  model: string;
  base_url: string;
  enabled: boolean;
  is_active: boolean;
  api_key_set: boolean;
  api_key_hint: string;
  configured: boolean;
}

export interface AssistantFeedbackItem {
  rating: "like" | "dislike";
  question: string;
  answer: string;
  updated_at: string;
}

export interface AssistantAppearance {
  display_name: string;
  color: string;
  panel_width: number;
  feedback: { likes: number; dislikes: number; recent: AssistantFeedbackItem[] };
}

export interface AssistantProviderSettings {
  enabled: boolean;
  provider: AssistantProviderId;
  model: string;
  base_url: string;
  api_key_set: boolean;
  api_key_hint: string;
  configured: boolean;
  active_id: string;
  answering_id: string;
  answering_provider: AssistantProviderId;
  answering_model: string;
  providers: AssistantProviderOption[];
  agents: AssistantAgent[];
}

function apiBaseUrl(): string {
  return process.env.API_BASE_URL ?? "http://backend:8000/api";
}

async function client(timeoutMs = 12_000) {
  const accessToken = await getAccessToken();
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: apiBaseUrl(),
    accessToken: accessToken ?? undefined,
    timeoutMs,
  });
}

async function attempt<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (cause) {
    return { ok: false, error: serializeApiError(cause) };
  }
}

export interface AssistantAnalytics {
  questions: number;
  active_users: number;
  average_duration_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  provider_failures: number;
  fallbacks: number;
  rate_limits: number;
  feedback: { likes: number; dislikes: number };
  models: { provider: string; model: string; count: number }[];
}

export async function loadAssistantAnalytics(siteId: number): Promise<ActionResult<AssistantAnalytics>> {
  return attempt(async () => (await client()).get<AssistantAnalytics>(`/v1/sites/${siteId}/assistant/analytics/`));
}

export async function loadAssistantAppearance(siteId: number): Promise<ActionResult<AssistantAppearance>> {
  return attempt(async () => (await client()).get<AssistantAppearance>(`/v1/sites/${siteId}/assistant/appearance/`));
}

export async function saveAssistantAppearance(
  siteId: number,
  input: { display_name: string; color: string; panel_width: number },
): Promise<ActionResult<AssistantAppearance>> {
  return attempt(async () => (await client()).patch<AssistantAppearance>(`/v1/sites/${siteId}/assistant/appearance/`, input));
}

export async function askSiteAssistant(
  siteId: number,
  message: string,
  history: { role: "user" | "assistant"; content: string }[],
): Promise<ActionResult<AssistantAnswer>> {
  return attempt(async () => {
    const api = await client(40_000);
    return api.post<AssistantAnswer>(`/v1/sites/${siteId}/assistant/chat/`, { message, history });
  });
}

export async function loadKnowledgeCategories(siteId: number): Promise<ActionResult<KnowledgeCategory[]>> {
  return attempt(async () => (await client()).get<KnowledgeCategory[]>(`/v1/sites/${siteId}/assistant/categories/`));
}

export async function createKnowledgeCategory(siteId: number, name: string): Promise<ActionResult<KnowledgeCategory>> {
  return attempt(async () => (await client()).post<KnowledgeCategory>(`/v1/sites/${siteId}/assistant/categories/`, { name }));
}

export async function loadKnowledgeArticles(siteId: number): Promise<ActionResult<KnowledgeArticle[]>> {
  return attempt(async () => (await client()).get<KnowledgeArticle[]>(`/v1/sites/${siteId}/assistant/articles/`));
}

export async function saveKnowledgeArticle(
  siteId: number,
  article: { id?: string; category: string; title: string; body: string; status: "DRAFT" | "PUBLISHED" },
): Promise<ActionResult<KnowledgeArticle>> {
  return attempt(async () => {
    const api = await client();
    const body = { category: article.category, title: article.title, body: article.body, status: article.status };
    if (article.id) return api.patch<KnowledgeArticle>(`/v1/sites/${siteId}/assistant/articles/${article.id}/`, body);
    return api.post<KnowledgeArticle>(`/v1/sites/${siteId}/assistant/articles/`, body);
  });
}

export async function deleteKnowledgeArticle(siteId: number, articleId: string): Promise<ActionResult<null>> {
  return attempt(async () => {
    await (await client()).delete(`/v1/sites/${siteId}/assistant/articles/${articleId}/`);
    return null;
  });
}

export async function loadAssistantProvider(): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).get<AssistantProviderSettings>("/v1/assistant/settings/"));
}

export async function saveAssistantProvider(input: {
  enabled: boolean;
  provider: AssistantProviderId;
  model: string;
  base_url: string;
  api_key?: string;
  clear_api_key?: boolean;
}): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).patch<AssistantProviderSettings>("/v1/assistant/settings/", input));
}

export async function createAssistantAgent(input: {
  name: string;
  provider: AssistantProviderId;
  model: string;
  base_url: string;
  enabled: boolean;
  api_key?: string;
  is_active?: boolean;
}): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).post<AssistantProviderSettings>("/v1/assistant/agents/", input));
}

export async function updateAssistantAgent(agentId: string, input: {
  name: string;
  provider: AssistantProviderId;
  model: string;
  base_url: string;
  enabled: boolean;
  api_key?: string;
  clear_api_key?: boolean;
}): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).patch<AssistantProviderSettings>(`/v1/assistant/agents/${agentId}/`, input));
}

export async function activateAssistantAgent(agentId: string): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).post<AssistantProviderSettings>(`/v1/assistant/agents/${agentId}/activate/`, {}));
}

export async function deleteAssistantAgent(agentId: string): Promise<ActionResult<AssistantProviderSettings>> {
  return attempt(async () => (await client()).delete<AssistantProviderSettings>(`/v1/assistant/agents/${agentId}/`));
}
