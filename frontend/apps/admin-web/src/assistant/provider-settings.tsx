"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  activateAssistantAgent,
  createAssistantAgent,
  deleteAssistantAgent,
  loadAssistantProvider,
  updateAssistantAgent,
  type AssistantAgent,
  type AssistantProviderId,
  type AssistantProviderSettings,
} from "@/app/sites/assistant-actions";

const EMPTY_DRAFT = {
  name: "",
  provider: "groq" as AssistantProviderId,
  model: "openai/gpt-oss-120b",
  base_url: "https://api.groq.com/openai/v1",
  enabled: true,
};

export function AssistantProviderForm() {
  const [settings, setSettings] = useState<AssistantProviderSettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | "new">("new");
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function applySettings(next: AssistantProviderSettings, preferId?: string) {
    setSettings(next);
    const chosen = next.agents.find((agent) => agent.id === preferId)
      ?? next.agents.find((agent) => agent.id === next.active_id)
      ?? next.agents[0];
    if (!chosen) {
      setSelectedId("new");
      setDraft(EMPTY_DRAFT);
      return;
    }
    setSelectedId(chosen.id);
    setDraft({
      name: chosen.name,
      provider: chosen.provider,
      model: chosen.model,
      base_url: chosen.base_url,
      enabled: chosen.enabled,
    });
    setApiKey("");
    setClearKey(false);
  }

  useEffect(() => {
    void loadAssistantProvider().then((result) => {
      if (result.ok) applySettings(result.data);
      else setError(result.error.message);
    });
  }, []);

  const provider = useMemo(
    () => settings?.providers.find((item) => item.id === draft.provider),
    [settings, draft.provider],
  );
  const selected = settings?.agents.find((agent) => agent.id === selectedId) ?? null;

  if (!settings) return error ? <Alert severity="error">{error}</Alert> : <Typography>Loading provider settings…</Typography>;

  function chooseProvider(nextProvider: AssistantProviderId) {
    const option = settings?.providers.find((item) => item.id === nextProvider);
    setDraft((current) => ({
      ...current,
      provider: nextProvider,
      model: option?.model || current.model,
      base_url: option?.base_url || current.base_url,
      name: current.name || option?.label || current.name,
    }));
  }

  function editAgent(agent: AssistantAgent) {
    setSelectedId(agent.id);
    setDraft({
      name: agent.name,
      provider: agent.provider,
      model: agent.model,
      base_url: agent.base_url,
      enabled: agent.enabled,
    });
    setApiKey("");
    setClearKey(false);
    setMessage("");
    setError("");
  }

  return (
    <Stack spacing={2} sx={{ maxWidth: 760 }}>
      <Typography color="text.secondary">
        Save more than one agent. Each agent has its own provider, model, and API key. Several agents can stay enabled, and only one agent answers each question. Keys stay on the server.
      </Typography>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {message ? <Alert severity="success">{message}</Alert> : null}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Typography variant="h6">Saved agents</Typography>
          {settings.agents.map((agent) => (
            <Stack key={agent.id} direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
              <Button variant={agent.id === selectedId ? "contained" : "outlined"} onClick={() => editAgent(agent)} sx={{ justifyContent: "flex-start", flex: 1 }}>
                {agent.name} · {agent.provider} · {agent.model}{agent.is_active ? " · active" : ""}
              </Button>
              {agent.is_active ? null : (
                <Button onClick={() => {
                  setError("");
                  void activateAssistantAgent(agent.id).then((result) => {
                    if (!result.ok) setError(result.error.message);
                    else {
                      applySettings(result.data, agent.id);
                      setMessage(`${agent.name} is now answering.`);
                    }
                  });
                }}>
                  Use this agent
                </Button>
              )}
            </Stack>
          ))}
          <Button
            onClick={() => {
              setSelectedId("new");
              setDraft(EMPTY_DRAFT);
              setApiKey("");
              setClearKey(false);
              setMessage("");
            }}
          >
            Add agent
          </Button>
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Typography variant="h6">{selectedId === "new" ? "New agent" : "Edit agent"}</Typography>
          <TextField label="Agent name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <TextField select label="Provider" value={draft.provider} onChange={(event) => chooseProvider(event.target.value as AssistantProviderId)}>
            {settings.providers.map((item) => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
          </TextField>
          <TextField
            label="Model"
            value={draft.model}
            onChange={(event) => setDraft({ ...draft, model: event.target.value })}
            helperText={provider?.models.length ? `Suggested: ${provider.models.join(", ")}. You can enter any model this provider offers.` : "Enter the model name from this provider."}
          />
          <TextField
            label="Base URL"
            value={draft.base_url}
            onChange={(event) => setDraft({ ...draft, base_url: event.target.value })}
            InputProps={{ readOnly: !provider?.custom_base_url }}
            helperText={provider?.custom_base_url ? "Use the provider's public HTTPS chat endpoint." : "This provider uses its published endpoint."}
          />
          <FormControlLabel
            control={<Switch checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} />}
            label="Agent enabled"
          />
          <TextField
            label="API key"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            helperText={selected?.api_key_set ? "A key is saved." : "No key is saved for this agent yet."}
          />
          {selected ? (
            <FormControlLabel
              control={<Switch checked={clearKey} onChange={(event) => setClearKey(event.target.checked)} />}
              label="Clear the saved key"
            />
          ) : null}
          <Typography variant="body2">
            {settings.configured ? `One agent answers: ${settings.answering_provider || settings.provider} / ${settings.answering_model || settings.model}.` : "No enabled agent has a key. Answers will use Site content directly."}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              onClick={() => {
                setError("");
                setMessage("");
                const payload = {
                  name: draft.name.trim() || provider?.label || "Assistant",
                  provider: draft.provider,
                  model: draft.model.trim(),
                  base_url: draft.base_url.trim(),
                  enabled: draft.enabled,
                  ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
                  ...(clearKey ? { clear_api_key: true, api_key: "" } : {}),
                };
                const request = selectedId === "new"
                  ? createAssistantAgent(payload)
                  : updateAssistantAgent(selectedId, payload);
                void request.then((result) => {
                  if (!result.ok) setError(result.error.message);
                  else {
                    const saved = result.data.agents.find((agent) => agent.name === payload.name && agent.model === payload.model);
                    applySettings(result.data, saved?.id);
                    setMessage("Agent saved.");
                  }
                });
              }}
            >
              Save agent
            </Button>
            {selected && !selected.is_active ? (
              <Button color="error" onClick={() => {
                setError("");
                void deleteAssistantAgent(selected.id).then((result) => {
                  if (!result.ok) setError(result.error.message);
                  else {
                    applySettings(result.data);
                    setMessage("Agent removed.");
                  }
                });
              }}>
                Delete agent
              </Button>
            ) : null}
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  );
}
