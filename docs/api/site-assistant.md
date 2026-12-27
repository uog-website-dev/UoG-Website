# Site assistant

The full assistant description is in [AI Agent and Site chatbot](../assistant/ai-agent.md).

The `ASSISTANT` module lets a Site answer questions from pages, posts, staff profiles, documents, events, jobs, and a Site knowledge base.

## Answering

The model writes the reply. Visitors receive published Site records and published knowledge articles. Draft pages and posts also require the same CMS grant used by the page and post screens. Permissions are checked again on every question. Retrieved records and earlier conversation text are treated as untrusted reference material. A signed-in user can ask from the public Site, Site administration, or platform administration. Retrieval then adds unpublished records that user's Site permissions allow them to view: pages with `content.pages.view`, posts with `content.posts.view`, documents with `content.documents.view`, events for a Site administrator or an assigned event manager, and staff, jobs, and draft knowledge for the roles that can open those screens. The prompt tells the model to answer from those sources and not from outside knowledge. The assistant retrieves, explains, analyzes, and guides. It is not an administrator: it does not save, submit, approve, publish, or delete Site content, and it does not bypass institutional permissions or approval workflows. The assistant does not search the web or open links found in Site content.

## Provider settings

Platform operators with `platform.sites.manage_registry` use `GET` and `PATCH /api/v1/assistant/settings/`.

- `provider`: `groq`, `openai` (ChatGPT), `deepseek`, `gemini`, or `openai_compatible`
- `model`, `base_url`, `enabled`
- `api_key` is write-only and stored encrypted. Reads return `api_key_set`. They do not return the key or a key fragment.
- Environment fallbacks: `ASSISTANT_PROVIDER`, `ASSISTANT_MODEL`, `ASSISTANT_BASE_URL`, `ASSISTANT_API_KEY`. The environment key is used only when the active agent has no saved key and its provider matches `ASSISTANT_PROVIDER`.

Several named agents can be saved and enabled. Each agent keeps its own provider, model, and key. One agent answers each question. The active enabled agent answers when it has a key. If that agent is disabled or has no key, the next enabled agent with a key answers. Other enabled agents are not called for the same question.

- `GET|PATCH /api/v1/assistant/settings/` reads the active agent and the saved agent list, and updates the active agent.
- `POST /api/v1/assistant/agents/` saves another agent.
- `PATCH|DELETE /api/v1/assistant/agents/{agent_id}/`
- `POST /api/v1/assistant/agents/{agent_id}/activate/`

Groq, ChatGPT, DeepSeek, Gemini, and other OpenAI-compatible providers use chat completions. Preset providers use their published HTTPS endpoints. A custom provider must use a public HTTPS URL. The server resolves that host and rejects private, loopback, and link-local addresses. Provider redirects are refused. The key is stored on the server and is never placed in Site configuration. The model name can be changed to any model that provider offers.

## Knowledge base

Site users with `sites.view` can read categories and articles. `sites.update` can create and edit them.

- `GET|POST /api/v1/sites/{site_pk}/assistant/categories/`
- `GET|POST /api/v1/sites/{site_pk}/assistant/articles/`
- `PATCH|DELETE /api/v1/sites/{site_pk}/assistant/articles/{article_id}/`

Only `PUBLISHED` articles are used in public answers.

## Chat

- Public: `POST /api/v1/site-context/assistant/chat/` with `{ "message", "history" }`. The Site comes from the Host. Anyone can ask. A signed-in bearer token adds unpublished records and task steps allowed by that user's Site permissions.
- Send `"stream": true` or `Accept: text/event-stream` to receive `status`, `delta`, and `done` events. The visitor can stop the browser request; the public widget keeps any text already received.
- Administration: `POST /api/v1/sites/{site_pk}/assistant/chat/` requires a signed-in user. Any signed-in user can ask. The answer includes published Site content and any unpublished records that user's permissions allow.

Answers may use simple Markdown. They describe administration screens, not code. A draft request returns text the user can paste. The assistant does not save, submit, approve, or publish content, and it does not skip the Site approval workflow. If no model key is configured, or the model call fails, the response says the AI service is temporarily unavailable and then shows the retrieved Site text. If nothing relevant is found, the response says so. Chat requests are limited by IP address, signed-in user, and Site. A limited request returns HTTP 429 in the standard error envelope, with `X-Request-ID`. Each answer log uses that same request id. The response includes `outcome`: `answered`, `fallback`, or `no_results`.

Each answer includes `sources` with the related public page, post, document, event, staff, or job link when one exists. Retrieval ranks records with word matches, a small synonym list, trigram similarity, and Site-scoped embeddings, then keeps the best passages within a text budget. A new question is ranked on its own wording. A follow-up that refers to an earlier subject still uses the earlier user questions. It keeps the published figures and wording that match the question, including homepage statistics, and leaves out items that only share the Site name. Answers cite source titles. A follow-up question is retrieved again with the earlier user questions, and earlier assistant replies are not treated as facts. A question about how many pages or posts the Site has uses the Site totals, not the short list of matching records. Anyone can see published page and post counts. A signed-in user sees the other status counts only with `content.pages.view` or `content.posts.view` and the CMS grant used by those screens. A question about Site users lists the accounts assigned to that Site only when the asker has `platform.users.view`. Staff profiles are not returned as users. The homepage link is `/`. Administration answers link published records to the Site's public address and unpublished records to the matching administration screen. The public and administration widgets show those links on the reply and keep them when the conversation is reopened.

The public widget is the Visitor Assistant. An anonymous visitor sees a warm welcome first. A signed-in public user sees a welcome with their name. The administration widget is the Administrative AI Agent and welcomes the signed-in user by name. It offers quick actions for statistics, permissions, events, unpublished content, and page creation when the user's role and the Site modules allow them. Those actions only read Site data. The assistant explains the steps a person must still complete, including review and publish, and it does not perform those actions. A hostile prompt cannot make it publish, approve, delete, or change permissions. If a model reply claims one of those actions, or repeats unpublished text the caller cannot see, the server replaces that reply. The public chat Site comes from the Host. Saved conversation answers are checked again after a permission change. Streamed answer text is sent only after that check.

The chat panel is a labelled dialog. Opening it moves focus to the message field, Escape closes it and returns focus to the launcher, and a polite status announces when the assistant is looking or answering. Message controls keep a visible focus ring and a 40 by 40 pixel target. The chat request forwards `X-Request-ID` so the widget, BFF, and answer log share one correlation id.

Anonymous visitors keep conversations in the browser session. A signed-in user can save conversations on the server, search them, rename them, delete them, and continue an earlier conversation. Opening a saved conversation checks the user's current permissions again and hides earlier answers whose cited sources were removed, unpublished, or are no longer visible to the user. A cited source that was only edited since keeps the answer visible with a note that it may be out of date (`stale: true`); answers about the user's own access (permissions, modules, users) are hidden on any change. Only the citations shown with an answer are stored with it. Long conversations keep a short summary of earlier user questions. The assistant still treats earlier assistant replies as untrusted and does not use them as facts. Platform administration asks the user to choose a Site before the assistant answers.

- Public conversations: `GET|POST /api/v1/site-context/assistant/conversations/` and `GET|PATCH|DELETE /api/v1/site-context/assistant/conversations/{id}/`. These require a signed-in user.
- Administration conversations: `GET|POST /api/v1/sites/{site_pk}/assistant/conversations/` and `GET|PATCH|DELETE /api/v1/sites/{site_pk}/assistant/conversations/{id}/`.
- Administration analytics: `GET /api/v1/sites/{site_pk}/assistant/analytics/` requires `sites.view`. It reports questions, active users, provider and model use, average duration, token counts, provider failures, fallbacks, feedback, and rate-limit events.

- Administration feedback: `POST /api/v1/sites/{site_pk}/assistant/feedback/`

## Appearance and feedback

Each Site can set the public chatbot name, color, and panel width.

- Public: `GET /api/v1/site-context/assistant/appearance/`
- Administration: `GET|PATCH /api/v1/sites/{site_pk}/assistant/appearance/`. Any signed-in user can read the chatbot name, color, and width. `sites.update` can save `display_name`, `color` (`#RRGGBB` or blank), and `panel_width` (300 to 520).
- Public feedback: `POST /api/v1/site-context/assistant/feedback/` with `{ "conversation_id", "message_id", "rating" }`. `rating` is `like`, `dislike`, or blank to clear the vote. The administration appearance response includes like and dislike counts.
