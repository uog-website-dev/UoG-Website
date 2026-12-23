"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  askSiteAssistant,
  createKnowledgeCategory,
  deleteKnowledgeArticle,
  loadAssistantAnalytics,
  loadAssistantAppearance,
  loadKnowledgeArticles,
  loadKnowledgeCategories,
  saveAssistantAppearance,
  saveKnowledgeArticle,
  type AssistantAnalytics,
  type AssistantAnswer,
  type AssistantAppearance,
  type KnowledgeArticle,
  type KnowledgeCategory,
} from "@/app/sites/assistant-actions";

export function SiteAssistantPanel({ siteId, canManage }: { siteId: number; canManage: boolean }) {
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [draft, setDraft] = useState({ id: "", category: "", title: "", body: "", status: "DRAFT" as "DRAFT" | "PUBLISHED" });
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [appearance, setAppearance] = useState<AssistantAppearance | null>(null);
  const [appearanceDraft, setAppearanceDraft] = useState({ display_name: "", color: "", panel_width: 360 });
  const [appearanceNote, setAppearanceNote] = useState("");
  const [analytics, setAnalytics] = useState<AssistantAnalytics | null>(null);

  async function reload() {
    const [categoryResult, articleResult, appearanceResult, analyticsResult] = await Promise.all([
      loadKnowledgeCategories(siteId),
      loadKnowledgeArticles(siteId),
      loadAssistantAppearance(siteId),
      loadAssistantAnalytics(siteId),
    ]);
    if (analyticsResult.ok) setAnalytics(analyticsResult.data);
    if (categoryResult.ok) setCategories(categoryResult.data);
    if (articleResult.ok) setArticles(articleResult.data);
    if (appearanceResult.ok) {
      setAppearance(appearanceResult.data);
      setAppearanceDraft({
        display_name: appearanceResult.data.display_name,
        color: appearanceResult.data.color,
        panel_width: appearanceResult.data.panel_width,
      });
    }
    if (!categoryResult.ok) setError(categoryResult.error.message);
    else if (!articleResult.ok) setError(articleResult.error.message);
    else if (!appearanceResult.ok) setError(appearanceResult.error.message);
  }

  useEffect(() => {
    void reload();
  }, [siteId]);

  async function ask() {
    const message = question.trim();
    if (message.length < 2 || busy) return;
    setBusy(true);
    setError("");
    const result = await askSiteAssistant(siteId, message, history);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setHistory((current) => [...current, { role: "user" as const, content: message }, { role: "assistant" as const, content: result.data.answer }].slice(-8));
    setAnswer(result.data);
    setQuestion("");
  }

  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography component="h2" variant="h6">Assistant activity</Typography>
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          Questions, duration, model use, fallbacks, feedback, and rate limits for this Site.
        </Typography>
        {analytics ? (
          <Stack spacing={0.5}>
            <Typography variant="body2">Questions: {analytics.questions}</Typography>
            <Typography variant="body2">Active users: {analytics.active_users}</Typography>
            <Typography variant="body2">Average response: {analytics.average_duration_ms} ms</Typography>
            <Typography variant="body2">Tokens: {analytics.prompt_tokens} prompt, {analytics.completion_tokens} completion</Typography>
            <Typography variant="body2">Provider failures: {analytics.provider_failures}</Typography>
            <Typography variant="body2">Fallbacks: {analytics.fallbacks}</Typography>
            <Typography variant="body2">Rate limits: {analytics.rate_limits}</Typography>
            <Typography variant="body2">Feedback: {analytics.feedback.likes} likes, {analytics.feedback.dislikes} dislikes</Typography>
            <Typography variant="body2">
              Models: {analytics.models.length ? analytics.models.map((row) => `${row.provider} ${row.model} (${row.count})`).join(", ") : "None yet"}
            </Typography>
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">Activity is not available yet.</Typography>
        )}
      </Paper>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography component="h2" variant="h6">Ask the assistant</Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          The floating assistant answers any signed-in user from the Site content their role can see. Signed-in steps follow that role.
        </Typography>
        <Stack spacing={1.5}>
          {history.map((item, index) => (
            <Typography key={`${item.role}-${index}`} sx={{ whiteSpace: "pre-wrap" }}>
              <strong>{item.role === "user" ? "You" : "Assistant"}:</strong> {item.content}
            </Typography>
          ))}
          {answer?.sources.length ? (
            <Typography variant="body2" color="text.secondary">
              Sources: {answer.sources.map((source) => source.title).join(", ")}
            </Typography>
          ) : null}
          <TextField
            label="Question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            multiline
            minRows={2}
            fullWidth
          />
          <Box>
            <Button variant="contained" onClick={() => void ask()} disabled={busy || question.trim().length < 2}>
              {busy ? "Asking…" : "Ask"}
            </Button>
          </Box>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography component="h2" variant="h6">Chatbot appearance</Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          The public widget uses this name, color, and width. Leave the name blank to use the Site name. Leave the color blank to use the Site theme.
        </Typography>
        <Stack spacing={1.5}>
          <TextField
            label="Chatbot name"
            value={appearanceDraft.display_name}
            onChange={(event) => setAppearanceDraft({ ...appearanceDraft, display_name: event.target.value })}
            disabled={!canManage}
            inputProps={{ maxLength: 80 }}
          />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              label="Color"
              value={appearanceDraft.color}
              onChange={(event) => setAppearanceDraft({ ...appearanceDraft, color: event.target.value })}
              disabled={!canManage}
              placeholder="#004B87"
              helperText="Six-digit hex color, or blank for the Site theme."
            />
            <TextField
              label="Panel width"
              type="number"
              value={appearanceDraft.panel_width}
              onChange={(event) => setAppearanceDraft({ ...appearanceDraft, panel_width: Number(event.target.value) })}
              disabled={!canManage}
              helperText="Between 300 and 520 pixels."
              inputProps={{ min: 300, max: 520 }}
            />
          </Stack>
          {canManage ? (
            <Box>
              <Button
                variant="contained"
                onClick={() => {
                  setAppearanceNote("");
                  void saveAssistantAppearance(siteId, appearanceDraft).then((result) => {
                    if (!result.ok) setError(result.error.message);
                    else {
                      setAppearance(result.data);
                      setAppearanceNote("Appearance saved.");
                    }
                  });
                }}
              >
                Save appearance
              </Button>
            </Box>
          ) : null}
          {appearanceNote ? <Alert severity="success">{appearanceNote}</Alert> : null}
          {appearance ? (
            <Typography variant="body2" color="text.secondary">
              Feedback: {appearance.feedback.likes} like{appearance.feedback.likes === 1 ? "" : "s"}, {appearance.feedback.dislikes} dislike{appearance.feedback.dislikes === 1 ? "" : "s"}.
            </Typography>
          ) : null}
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography component="h2" variant="h6">Knowledge base</Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Published articles are extra facts the assistant can use. Drafts stay private.
        </Typography>
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
        {canManage ? (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2 }}>
            <TextField label="New category" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} />
            <Button
              variant="outlined"
              disabled={!categoryName.trim()}
              onClick={() => {
                void createKnowledgeCategory(siteId, categoryName.trim()).then((result) => {
                  if (!result.ok) setError(result.error.message);
                  else {
                    setCategoryName("");
                    void reload();
                  }
                });
              }}
            >
              Add category
            </Button>
          </Stack>
        ) : null}
        <Typography variant="body2" sx={{ mb: 2 }}>
          {categories.length ? categories.map((category) => category.name).join(", ") : "No categories yet."}
        </Typography>
        {canManage ? (
          <Stack spacing={1.5} sx={{ mb: 2 }}>
            <TextField select label="Category" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
              {categories.map((category) => <MenuItem key={category.id} value={category.id}>{category.name}</MenuItem>)}
            </TextField>
            <TextField label="Title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            <TextField label="Article" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} multiline minRows={4} />
            <TextField select label="Status" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as "DRAFT" | "PUBLISHED" })}>
              <MenuItem value="DRAFT">Draft</MenuItem>
              <MenuItem value="PUBLISHED">Published</MenuItem>
            </TextField>
            <Box>
              <Button
                variant="contained"
                disabled={!draft.category || !draft.title.trim() || !draft.body.trim()}
                onClick={() => {
                  void saveKnowledgeArticle(siteId, { ...draft, id: draft.id || undefined }).then((result) => {
                    if (!result.ok) setError(result.error.message);
                    else {
                      setDraft({ id: "", category: draft.category, title: "", body: "", status: "DRAFT" });
                      void reload();
                    }
                  });
                }}
              >
                {draft.id ? "Save article" : "Add article"}
              </Button>
            </Box>
          </Stack>
        ) : null}
        <Stack spacing={1}>
          {articles.map((article) => (
            <Paper key={article.id} variant="outlined" sx={{ p: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }}>{article.title}</Typography>
              <Typography variant="body2" color="text.secondary">{article.category_name} · {article.status === "PUBLISHED" ? "Published" : "Draft"}</Typography>
              <Typography sx={{ whiteSpace: "pre-wrap", mt: 1 }}>{article.body}</Typography>
              {canManage ? (
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button size="small" onClick={() => setDraft({ id: article.id, category: article.category, title: article.title, body: article.body, status: article.status })}>Edit</Button>
                  <Button size="small" color="error" onClick={() => void deleteKnowledgeArticle(siteId, article.id).then(() => reload())}>Delete</Button>
                </Stack>
              ) : null}
            </Paper>
          ))}
        </Stack>
      </Paper>
    </Stack>
  );
}
