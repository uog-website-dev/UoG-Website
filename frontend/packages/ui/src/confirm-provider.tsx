"use client";

/**
 * Promise-based confirmation and prompt dialogs for admin screens.
 *
 * Native `window.confirm` / `window.prompt` boxes look like operating-system
 * alerts and cannot follow the console's keyboard, focus, or visual rules.
 * `useConfirmDialog` opens the shared MUI dialog instead, and `ConfirmHost`
 * lets non-component code (workspace switching) ask the same question.
 */
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { ConfirmDialog } from "./confirm-dialog";

export interface ConfirmRequest {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmColor?: "primary" | "error";
}

export interface PromptRequest {
  title: string;
  description?: ReactNode;
  label: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface PendingConfirm extends ConfirmRequest {
  kind: "confirm";
  resolve: (value: boolean) => void;
}

interface PendingPrompt extends PromptRequest {
  kind: "prompt";
  resolve: (value: string | null) => void;
}

type PendingRequest = PendingConfirm | PendingPrompt;

export interface ConfirmDialogApi {
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  prompt: (request: PromptRequest) => Promise<string | null>;
  dialog: ReactNode;
}

export function useConfirmDialog(): ConfirmDialogApi {
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [promptValue, setPromptValue] = useState("");
  const pendingRef = useRef<PendingRequest | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const settle = useCallback((request: PendingRequest, value: boolean | string | null) => {
    if (pendingRef.current !== request) return;
    pendingRef.current = null;
    setPending(null);
    if (request.kind === "confirm") request.resolve(Boolean(value));
    else request.resolve(typeof value === "string" ? value : null);
  }, []);

  const confirm = useCallback((request: ConfirmRequest) => new Promise<boolean>((resolve) => {
    const next: PendingConfirm = { ...request, kind: "confirm", resolve };
    pendingRef.current?.kind === "confirm"
      ? pendingRef.current.resolve(false)
      : pendingRef.current?.resolve(null);
    pendingRef.current = next;
    setPending(next);
  }), []);

  const prompt = useCallback((request: PromptRequest) => new Promise<string | null>((resolve) => {
    const next: PendingPrompt = { ...request, kind: "prompt", resolve };
    pendingRef.current?.kind === "confirm"
      ? pendingRef.current.resolve(false)
      : pendingRef.current?.resolve(null);
    pendingRef.current = next;
    setPromptValue(request.defaultValue ?? "");
    setPending(next);
  }), []);

  const dialog = pending?.kind === "confirm" ? (
    <ConfirmDialog
      open
      title={pending.title}
      description={pending.description}
      confirmLabel={pending.confirmLabel}
      cancelLabel={pending.cancelLabel}
      confirmColor={pending.confirmColor}
      onConfirm={() => settle(pending, true)}
      onCancel={() => settle(pending, false)}
    />
  ) : pending?.kind === "prompt" ? (
    <Dialog
      open
      onClose={() => settle(pending, null)}
      aria-labelledby={titleId}
      aria-describedby={pending.description ? descriptionId : undefined}
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle id={titleId} sx={{ fontWeight: 700 }}>{pending.title}</DialogTitle>
      <DialogContent>
        {pending.description ? (
          <TextField
            id={descriptionId}
            margin="dense"
            fullWidth
            label={pending.label}
            value={promptValue}
            onChange={(event) => setPromptValue(event.target.value)}
            autoFocus
            helperText={pending.description}
          />
        ) : (
          <TextField
            margin="dense"
            fullWidth
            label={pending.label}
            value={promptValue}
            onChange={(event) => setPromptValue(event.target.value)}
            autoFocus
          />
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={() => settle(pending, null)} color="inherit">
          {pending.cancelLabel ?? "Cancel"}
        </Button>
        <Button
          onClick={() => settle(pending, promptValue.trim())}
          disabled={!promptValue.trim()}
          variant="contained"
        >
          {pending.confirmLabel ?? "Continue"}
        </Button>
      </DialogActions>
    </Dialog>
  ) : null;

  return { confirm, prompt, dialog };
}

let hostConfirm: ConfirmDialogApi["confirm"] | null = null;

/** Ask the mounted ConfirmHost. Returns false when no host is available. */
export function requestConfirm(request: ConfirmRequest): Promise<boolean> {
  if (!hostConfirm) return Promise.resolve(false);
  return hostConfirm(request);
}

/** Renders the shared confirmation dialog for imperative callers. */
export function ConfirmHost() {
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => {
    hostConfirm = confirm;
    return () => {
      if (hostConfirm === confirm) hostConfirm = null;
    };
  }, [confirm]);
  return dialog;
}
