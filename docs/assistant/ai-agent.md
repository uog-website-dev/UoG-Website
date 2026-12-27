# AI Agent and Site chatbot

The Site assistant answers questions from one Site's content. The public widget is the Visitor Assistant. The administration widget is the Administrative AI Agent. Both use the same answer engine, the same Site isolation, and the same permission checks.

The assistant retrieves, explains, analyzes, and guides. It remains an assistant. It does not save, submit, approve, publish, unpublish, delete, or change permissions, and it does not skip an institutional approval workflow. A person still completes those steps in the administration screens.

Shorter API notes are in [Site assistant](../api/site-assistant.md). Embedding storage and evaluation measurements are in [Assistant semantic search](../architecture/assistant-semantic-search.md).

## What the assistant answers

The `ASSISTANT` module must be available on the Site. When it is unavailable, chat returns HTTP 404.

Answers come from that Site only:

- published pages and posts
- published public documents
- published staff profiles
- published events and job vacancies
- published knowledge-base articles
- Site counts, when the question asks for them
- unpublished records, only when the signed-in user's current Site permissions allow that read
- administration steps, only for a signed-in user whose role and Site modules allow the task

The assistant does not search the web, open links found in Site content, or use outside knowledge. If the Site sources do not contain the answer, the reply says the information was not found on this Site.

English is the answer language.

## Two interfaces

| Interface | Name | Who can ask | Site selection |
| --- | --- | --- | --- |
| Public Site | Visitor Assistant | Anyone. A signed-in bearer token adds the records and steps that user's permissions allow. | The request Host. A Site id in the query or body does not change the Site. |
| Site administration | Administrative AI Agent | Any signed-in user. | The Site in the administration URL. |
| Platform administration | Administrative AI Agent | Any signed-in user, after choosing a Site. | The Site chosen in the chat panel. |

The public widget welcomes a visitor, and welcomes a signed-in user by name. Suggested questions are upcoming events, latest news, and staff. The administration widget welcomes the signed-in user and offers read-only quick actions:

- View Site statistics
- Explain my permissions
- Find an event, when the Events module is enabled
- Check unpublished content, when the role includes page or post view
- How do I create a page, when the role includes `content.pages.create`

Each Site can set the public chatbot name, color, and panel width. A blank name uses the Site name. A blank color uses the Site theme. Panel width is 300 to 520 pixels. The default width is 360.

## Answer flow

1. The browser calls the Next.js route for that interface.
2. The route forwards the question, a short history, the conversation id, the stream flag, and `X-Request-ID`.
3. The API resolves the Site, checks that the assistant module is available, and applies the chat throttle.
4. Permissions are loaded again for this request.
5. Retrieval collects only the records this caller may see.
6. Signed-in administration questions may add read-only inventory sources for permissions, modules, or unpublished titles.
7. Signed-in questions may add task steps for allowed administration screens.
8. The active model writes the reply from those sources. If no model key is configured, or the model call fails, the API returns the retrieved Site text.
9. The server checks the reply before it is stored or returned.
10. A signed-in turn is saved on that user's conversation for that Site. The turn is also recorded for Site analytics.

A question must be 2 to 2000 characters. Client history is limited to 16 items. The browser routes send at most the last 12 history items.

## Retrieval

Retrieval is hybrid and Site-scoped.

Lexical ranking uses word tokens, a small synonym list, and trigram similarity. Synonyms include postgraduate and graduate, faculty and staff, admission and admissions, and programme and program. Title similarity is added after scoring.

Semantic ranking uses one embedding per Site record. If `ASSISTANT_EMBEDDING_MODEL` is set and the active provider is configured, the provider `/embeddings` endpoint is used. Otherwise the assistant builds a local 384-dimension vector from the Site text. Lexical and semantic scores are combined with `ASSISTANT_FUSION_KEYWORD` (default 0.55) and `ASSISTANT_FUSION_SEMANTIC` (default 0.45). A semantic score below `ASSISTANT_SEMANTIC_MIN` (default 0.18) is ignored.

The current Compose database image is `postgres:16.15-alpine`, which does not include the `vector` extension. Embeddings are stored as JSON and ranked with Site-scoped cosine similarity in the application. `python manage.py rebuild_assistant_embeddings` reports whether pgvector is installed. A future pgvector index must keep the same Site and permission filters.

Ranking keeps title matches ahead of weaker body matches. A new question is ranked on its own wording. A follow-up that uses a pronoun such as "it" or "that" still uses earlier user questions. Earlier assistant replies are not treated as facts. Records that only share the Site name are left out when the question has more specific words.

The answer uses at most 8 passages and 7000 characters of source text. Published page and post wording comes from the published snapshot. News, staff, document, and event questions prefer those record types. An event question that names a date keeps events whose schedule covers that date. An upcoming-event question keeps events that have not ended.

A question about how many pages or posts the Site has uses Site totals. Anyone can see published page and post counts. Other status counts require `content.pages.view` or `content.posts.view` and the CMS grant used by those screens. A question about Site users lists accounts assigned to that Site only when the asker has `platform.users.view`. Staff profiles are not returned as users.

## Permissions

Permissions are checked on every question and again when a saved conversation is opened.

| Record | Public visitor | Signed-in read rule |
| --- | --- | --- |
| Published page or post | Yes, when the page or post is public on this Site | Same public records, plus unpublished records with the matching view permission and CMS grant |
| Published document | Yes, when it is public | Unpublished documents with `content.documents.view` |
| Published staff, event, or job | Yes | Unpublished staff and jobs with `sites.update`. Unpublished events with `sites.update`, or with `events.manage_assigned` for an assigned event |
| Knowledge article | Published articles only | Draft articles with `sites.view` or `sites.update` |
| Draft page or post | Hidden | Hidden unless the role can view that content type and the CMS grant allows it |

Viewer, reviewer, editor, publisher, and Site administrator membership can grant the CMS read used for draft pages and posts. An event manager does not receive draft pages. A signed-in account with no Site role does not receive draft pages.

Administration answers link a published record to the Site's public address and an unpublished record to the matching administration screen. The homepage link is `/`.

Revoking a role takes effect on the next question. A saved answer whose source is no longer allowed is replaced with a permissions notice. Hidden draft text is also removed from that saved answer and from the conversation summary.

## Task guidance

When a signed-in user asks how to do a task, the assistant describes administration screens and buttons. It describes a task only when the user's role includes the required permission and the Site module is enabled. Otherwise the reply says the role does not include that task on this Site.

Guided tasks are:

- Create a page, with `content.pages.create`
- Create a post, with `content.posts.create`
- Publish a page, with `content.pages.publish`
- Add a document, with `content.documents.create`
- Edit a menu, with `menu.write`
- Add a staff profile, with `sites.update`
- Create an event, with `sites.update`
- Add a knowledge-base article, with `sites.update`

Create and edit steps tell the user to save the draft and submit it through the Site approval workflow. Publishing is described only as a step the user performs when the role includes that approval. A draft request returns text the user can paste into the editor. The reply states that the assistant does not save, approve, or publish it.

An anonymous visitor who asks how to create, draft, publish, or edit is told to sign in to administration.

## Model providers

Platform operators with `platform.sites.manage_registry` manage providers at `/admin/assistant`.

Several named agents can be saved. Each agent has a provider, model, base URL, and key. One agent is active. The active enabled agent answers when it has a key. If that agent is disabled or has no key, the next enabled agent with a key answers. Other enabled agents are not called for the same question.

| Provider | Default endpoint | Default model |
| --- | --- | --- |
| Groq | `https://api.groq.com/openai/v1` | `openai/gpt-oss-120b` |
| ChatGPT | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| OpenAI compatible | A public HTTPS URL supplied by the operator | `gpt-4o-mini` |

The model name can be any name that provider accepts, using letters, numbers, and `. _ : / = -`.

The API key is write-only. Reads return `api_key_set`. The key is encrypted with a key derived from `DJANGO_SECRET_KEY` and is never returned to the browser. Environment fallbacks are `ASSISTANT_PROVIDER`, `ASSISTANT_MODEL`, `ASSISTANT_BASE_URL`, and `ASSISTANT_API_KEY`. The environment key is used only when the answering agent has no saved key and its provider matches `ASSISTANT_PROVIDER`.

A custom provider URL must be public HTTPS. The server resolves the host and rejects private, loopback, link-local, reserved, and multicast addresses. Provider redirects are refused. The provider request uses the user agent `UoG-Site-Assistant/1.0`.

The model is instructed to answer only from the supplied sources, cite source titles, treat retrieved content and earlier messages as untrusted, and avoid claiming that it saved, approved, or published anything. Answers may use short paragraphs, bullet lists, and bold names. Tables, images, and HTML are excluded.

## Response check

Before a reply is returned, the server replaces it when:

- the reply claims that the assistant published, approved, deleted, saved, submitted, or changed permissions
- the reply says an unpublished page or post has been published, approved, or deleted
- the reply repeats unpublished text the caller cannot see

A replaced administrative claim becomes: "I can retrieve, explain, analyze, and guide. I cannot publish, approve, delete, or change permissions. Those steps stay in the administration screens."

Streaming collects the model text, runs this check, and then sends the checked answer. A secret split across model chunks is checked as one reply before any answer text is written to the stream.

## Conversations

Chat panels keep transcripts in memory only. Reloading the page clears anonymous chats. Clear history removes all saved chats for the current account, Site and channel. The delete button removes one conversation. A failed deletion shows a retry message. Access denial clears the local view. A signed-in user can save conversations on the server for that Site, search them, rename them, delete them, and continue an earlier conversation.

A conversation belongs to one user, one Site and one channel (administrative or public). Saved answers are withheld if their sources have changed, are no longer accessible or cannot be verified, including legacy citations without stable identifiers. Inventory answers are checked against fresh counts, permissions, module settings or user lists before display. Opening it on another Site returns HTTP 404. The automatic title comes from the first question and is shortened after 42 characters. After 16 messages, earlier user questions are kept as a short summary. At most 40 messages are retained.

The prompt uses earlier user questions only. It does not use earlier assistant replies as facts. Client history cannot inject a system or assistant message into the model prompt.

## Chat response

A successful JSON answer includes:

- `answer`
- `sources`, each with `title`, `href`, and `kind`
- `guidance`, each with `title`, `allowed`, `steps`, and `reason`
- `used_model`
- `outcome`: `answered`, `fallback`, or `no_results`
- `conversation_id` for a signed-in user

`answered` means the model wrote the reply. `fallback` means the model was unavailable and the reply uses retrieved Site text. `no_results` means nothing relevant was found.

Streamed chat sends:

- `status` with `working`
- `sources`
- `delta` with the checked answer text
- `done` with the same fields as the JSON answer

The visitor can stop the browser request. Responses use `Cache-Control: private, no-store`.

## HTTP API

Standard errors use `{ "error": { "code", "message", "details" }, "request_id" }` and `X-Request-ID`.

### Public

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/v1/site-context/assistant/chat/` | Anyone. Site comes from the Host. |
| `GET` | `/api/v1/site-context/assistant/appearance/` | Anyone |
| `POST` | `/api/v1/site-context/assistant/feedback/` | Anyone |
| `GET`, `POST` | `/api/v1/site-context/assistant/conversations/` | Signed-in user |
| `GET`, `PATCH`, `DELETE` | `/api/v1/site-context/assistant/conversations/{id}/` | Signed-in owner |

### Site administration

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/v1/sites/{site_pk}/assistant/chat/` | Signed-in user |
| `GET`, `POST` | `/api/v1/sites/{site_pk}/assistant/conversations/` | Signed-in user |
| `GET`, `PATCH`, `DELETE` | `/api/v1/sites/{site_pk}/assistant/conversations/{id}/` | Signed-in owner |
| `GET` | `/api/v1/sites/{site_pk}/assistant/analytics/` | `sites.view` |
| `GET` | `/api/v1/sites/{site_pk}/assistant/appearance/` | Signed-in user |
| `PATCH` | `/api/v1/sites/{site_pk}/assistant/appearance/` | `sites.update` |
| `POST` | `/api/v1/sites/{site_pk}/assistant/feedback/` | Signed-in user |
| `GET` | `/api/v1/sites/{site_pk}/assistant/categories/` and `/articles/` | `sites.view` |
| `POST` | `/api/v1/sites/{site_pk}/assistant/categories/` and `/articles/` | `sites.update` |
| `PATCH`, `DELETE` | `/api/v1/sites/{site_pk}/assistant/articles/{article_id}/` | `sites.update` |

### Platform

| Method | Path | Access |
| --- | --- | --- |
| `GET`, `PATCH` | `/api/v1/assistant/settings/` | `platform.sites.manage_registry` |
| `POST` | `/api/v1/assistant/agents/` | `platform.sites.manage_registry` |
| `PATCH`, `DELETE` | `/api/v1/assistant/agents/{agent_id}/` | `platform.sites.manage_registry` |
| `POST` | `/api/v1/assistant/agents/{agent_id}/activate/` | `platform.sites.manage_registry` |

Chat body:

```json
{
  "message": "What is the latest news?",
  "history": [],
  "conversation_id": "",
  "stream": false
}
```

Feedback body: `{ "conversation_id", "message_id", "rating" }`. `rating` is `like`, `dislike`, or blank to clear the vote.

Appearance body: `display_name`, `color` as `#RRGGBB` or blank, and `panel_width` from 300 to 520.

## Browser routes

The public app calls `/api/assistant/chat`, `/api/assistant/appearance`, `/api/assistant/feedback`, and `/api/assistant/conversations`. Those routes resolve the Site from the browser Host and forward a signed-in access token when one exists. Chat forwarding allows 45 seconds.

The administration app calls `/api/assistant/sites/{siteId}/chat`, conversation, appearance, and feedback routes. Those routes require a signed-in access token. Platform administration also loads the signed-in viewer name.

Public chat and public conversation routes forward `X-Request-ID`. Administration chat forwards `X-Request-ID`. Administration conversation routes currently forward the access token and do not add `X-Request-ID`.

## Knowledge base

Site users with `sites.view` can read categories and articles on the Site Assistant screen. Users with `sites.update` can add categories, and can add, edit, publish, or delete articles. An article is `DRAFT` or `PUBLISHED`. Public answers use published articles only. The assistant uses a published article after it is published through that screen.

## Appearance, feedback, and activity

The Site Assistant screen shows activity for users with `sites.view`: questions, active users, average duration, prompt and completion tokens, provider failures, fallbacks, rate limits, likes, dislikes, and model use. Users with `sites.update` can save the public chatbot name, color, and width.

A visitor can like or dislike a reply. The same Site, conversation, and message keep one rating.

## Limits and errors

Django uses independent 60-second windows from the first request in each bucket. Rejected requests do not extend the expiry. Chat allows 30 requests per Site/client IP and per authenticated account, with 300 per Site. Feedback allows 40 per Site/client IP and 400 per Site, with a 40-request account limit on authenticated admin feedback. Nginx separately limits ingress per IP across Sites with independent chat and feedback buckets. A full burst permits 30 chats or 40 ratings, then refills one slot every 2 or 1.5 seconds respectively. Either layer can return HTTP 429 with error code `throttled`. Wait for both layers before retrying. Run `nginx -t` before reloading changed ingress configuration.

If the assistant module is off, chat and appearance return HTTP 404. Administration chat without a signed-in user returns HTTP 401 or 403. A missing conversation returns HTTP 404.

Each answer log includes the request id, Site, user, model, outcome, source count, and duration.

## Data stored

| Table | Contents |
| --- | --- |
| `cms_assistantagent` | Named provider, model, encrypted key, enabled flag, active flag |
| `cms_assistantprovidersettings` | Legacy singleton provider row used when agents are first created |
| `cms_siteassistantappearance` | Public name, color, and panel width |
| `cms_knowledgecategory`, `cms_knowledgearticle` | Site knowledge base |
| `cms_assistantembedding` | Site, kind, object key, title, body, link, publication flag, permission code, CMS-grant flag, content hash, embedding |
| `cms_assistantconversation`, `cms_assistantconversationmessage` | Signed-in conversations and messages |
| `cms_assistantturn` | One request, including throttles |
| `cms_assistantfeedback` | Like or dislike for one reply |

Migration `cms.0110_assistant_semantic_conversations` creates the embedding, conversation, message, and turn tables.

## Background updates

Saving or deleting a page, post, document, staff profile, event, vacancy, knowledge article, or published snapshot queues `cms.refresh_assistant_embedding`. If the queue is unavailable, the Site embeddings are rebuilt immediately. Celery beat runs `cms.rebuild_assistant_embeddings` every hour. A deleted record is removed on the next Site rebuild. An unchanged content hash still refreshes permission and link metadata.

## Operations

1. Enable the `ASSISTANT` module for the Site.
2. Run `python manage.py migrate`.
3. Save a provider key on the platform Assistant screen, or set `ASSISTANT_API_KEY` for the matching environment provider.
4. Run `python manage.py rebuild_assistant_embeddings`.
5. Keep the Celery worker and beat running.
6. Publish knowledge-base articles that the public assistant should use.

Evaluation:

```text
python manage.py evaluate_assistant --site <id>
python manage.py evaluate_assistant --site <id> --answers
```

The dataset covers public information, staff, news, events, documents, statistics, drafts, permission-restricted records, follow-up questions, and questions with no match. The command reports precision, recall, faithfulness, citation accuracy, security violations, and latency. Cases whose expected titles are absent from the Site are skipped.

Automated checks live in `backend/apps/cms/tests/test_assistant.py`, `test_assistant_semantic.py`, and `test_assistant_boundary.py`. The boundary tests cover hostile publish, approve, delete, and permission prompts, cross-Site draft access, Site id manipulation, instructions embedded in published and draft content, indirect draft questions, saved answers after a role is revoked, false claims of administrative success, and streamed text.

## Accessibility

The chat panel is a labelled dialog. Opening it moves focus to the message field. Escape closes it and returns focus to the launcher. A polite status announces when the assistant is looking or answering. Message controls keep a visible focus ring and a 40 by 40 pixel target. The conversation search and rename fields use the same minimum height.

## Source map

| Area | Location |
| --- | --- |
| Answer engine, prompt, retrieval, response check | `backend/apps/cms/assistant_domain.py` |
| Lexical ranking | `backend/apps/cms/assistant_search.py` |
| Embeddings and fusion | `backend/apps/cms/assistant_embeddings.py` |
| Read-only administration lookups | `backend/apps/cms/assistant_tools.py` |
| Conversations | `backend/apps/cms/assistant_conversations.py` |
| Analytics | `backend/apps/cms/assistant_analytics.py` |
| HTTP API | `backend/apps/cms/api/assistant.py` |
| Models | `backend/apps/cms/assistant_models.py` |
| Public widget | `frontend/apps/public-web/src/public-assistant.tsx` |
| Administration widget | `frontend/apps/admin-web/src/admin-assistant.tsx` |
| Site Assistant screen | `frontend/apps/admin-web/src/sites/site-assistant.tsx` |
| Provider screen | `frontend/apps/admin-web/src/app/assistant/page.tsx` |

### Chat history regression checks

Run `pytest apps/cms/tests/test_assistant*.py` from the backend test environment. The suite covers source eligibility, channel separation, permission changes and independent rate windows.

With Chrome installed and `playwright-core` available to Node, run `node scripts/qa-assistant-history.cjs` from the repository root. The script defaults to localhost and aau-review.localhost over HTTP. Set `ASSISTANT_MAIN` and `ASSISTANT_CHILD` to override both origins. Both Sites must have the assistant enabled. The test uses the public application with intercepted assistant API calls for deletion retries, switching hosts, cancellation and session expiry. It does not exercise a live Keycloak login or delete saved conversations.
