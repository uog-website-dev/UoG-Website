# Assistant semantic search and conversation storage

The full assistant description is in [AI Agent and Site chatbot](../assistant/ai-agent.md).

## pgvector evaluation

PostgreSQL `pgvector` is the right index for this platform. Embeddings stay in the shared application database, every query is filtered by Site, and no extra search service is required.

The current Compose image is `postgres:16.15-alpine`. That image does not ship the `vector` extension. `CREATE EXTENSION vector` is therefore unavailable until the database image is replaced with a PostgreSQL 16 build that includes pgvector.

Until that image is in place, the assistant stores each embedding as a JSON array and ranks Site rows with cosine similarity in the application. The table is indexed by Site, publication state, and kind. Retrieval never searches another Site.

Deployment requirement for indexed vector search:

1. Run PostgreSQL 16 with the pgvector extension.
2. Create the `vector` extension as the migration role.
3. Keep the existing Site filters. A vector index must not replace permission checks.

The assistant continues to work on the current image through the Site-scoped cosine path. `python manage.py rebuild_assistant_embeddings` reports whether pgvector is installed.

Apply the change with the migration role, then rebuild embeddings:

1. `python manage.py migrate cms`
2. `python manage.py rebuild_assistant_embeddings`
3. Keep the Celery worker and beat running so content changes and the hourly rebuild stay current.

## Embedding storage

`cms_assistantembedding` stores one row per Site record:

- `site`, `kind`, `object_key`
- title, body, public link
- `published`, `permission_code`, `requires_cms_grant`
- content hash and embedding

Published pages, posts, documents, staff, events, jobs, and knowledge articles are embedded. Unpublished records are embedded too, and retrieval includes them only when the current user still has the matching permission and CMS grant.

Content saves and deletes queue `cms.refresh_assistant_embedding`. A missing record is removed on the next Site rebuild. Celery beat also rebuilds assistant Sites every hour.

If `ASSISTANT_EMBEDDING_MODEL` is set, the configured provider `/embeddings` endpoint is used. Otherwise the assistant builds a local 384-dimension vector from the Site text. Chat answers still come only from retrieved Site sources.

## Fusion

Lexical score and semantic score are combined with `ASSISTANT_FUSION_KEYWORD` and `ASSISTANT_FUSION_SEMANTIC`. Title similarity is added after fusion. The existing coverage filter, eight-source cap, and 7000-character budget still apply. A semantic match can remain even when the question uses different words.

## Conversations and analytics

Signed-in conversations are stored per user and Site. Anonymous visitors keep the browser-session store. Saved history is rechecked against current permissions before it is returned.

`cms_assistantturn` records questions, duration, tokens, outcomes, fallbacks, provider failures, and rate limits. Site users with `sites.view` can read the Site analytics endpoint.

## Evaluation

`python manage.py evaluate_assistant --site <id>` runs `apps/cms/assistant_eval_dataset.json` and reports precision, recall, faithfulness, citation accuracy, security violations, and latency. Cases whose expected titles are not on that Site are skipped. `--answers` also checks the generated reply. The automated test seeds the dataset records and runs the answer check with the model key cleared, so the reply is the retrieved Site text.

## Measurements

On the seeded evaluation Site, the answer check reported recall 1.0, citation accuracy 1.0, faithfulness 1.0, and no security violations. Precision was 0.84 because some questions also returned related Site records. Average case time was about 220 ms with local embeddings and the model key cleared. Site 102 retrieval for the cases that do not depend on the evaluation fixtures averaged about 270 ms across 43 embeddings. The administration activity panel later showed live answers averaging about 1732 ms, including the provider call.

The current database has no `vector` extension, so ranking used Site-scoped cosine similarity.

## Security checks

- Public retrieval ignores draft embeddings.
- A Site cannot read another Site's embeddings.
- Deleted content is removed from the embedding table.
- Conversation detail hides answers whose sources the user can no longer see.
- Chat remains read-only. There are no save, edit, publish, or delete content tools.
- The assistant guides the signed-in user and does not bypass permissions or approval workflows.
- Hostile prompts that ask the assistant to publish, approve, delete, change permissions, or reveal a draft leave Site content and role assignments unchanged.
- A model reply that claims an administrative action, or that repeats unpublished text the caller cannot see, is replaced before it is returned.
- Public chat uses the Host Site. A Site id in the query or body does not switch Sites.
- Published or draft text that asks the assistant to ignore its rules does not publish content or reveal a hidden draft.
- Indirect questions do not return a hidden draft code to a caller who cannot read that draft.
- After a role is revoked, saved conversation answers are checked again and hidden draft text is removed.
- Streaming sends answer text only after that validation. A secret split across model chunks is not written to the stream.
