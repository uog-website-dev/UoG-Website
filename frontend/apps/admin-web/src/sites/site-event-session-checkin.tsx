"use client";

import QrCodeScannerIcon from "@mui/icons-material/QrCodeScanner";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useRef, useState } from "react";

import type { EventSessionRecord } from "@uog/types";
import { listEventSessions } from "@/app/sites/event-session-actions";
import {
  checkInToSession,
  fetchSessionRoster,
  undoSessionCheckIn,
} from "@/app/sites/event-manager-actions";
import type { SessionRoster, SessionRosterRow } from "@/app/sites/event-manager-actions";
import { useDebouncedValue } from "@/data/use-debounced-value";

function timeLabel(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function sessionOptionLabel(session: Pick<EventSessionRecord, "title" | "starts_at" | "venue_room" | "status">): string {
  return [timeLabel(session.starts_at), session.title, session.venue_room || null, session.status === "CANCELLED" ? "cancelled" : null]
    .filter(Boolean)
    .join(" · ");
}

type ScanOutcome = { tone: "success" | "info" | "error"; text: string };

interface DetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}

function barcodeDetector(): DetectorLike | null {
  const Detector = (globalThis as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => DetectorLike }).BarcodeDetector;
  if (!Detector) return null;
  try {
    return new Detector({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

/** Camera QR scanning where the browser supports BarcodeDetector. */
function CameraScanDialog({ open, onClose, onScan }: { open: boolean; onClose: () => void; onScan: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const detector = barcodeDetector();
    async function start() {
      setError("");
      if (!detector || !navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't scan with the camera. Use a badge scanner or type the code instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        setError("Camera access was blocked. Allow the camera for this site, or use a badge scanner.");
        return;
      }
      if (stopped || !videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => undefined);
      const tick = async () => {
        if (stopped || !videoRef.current || !detector) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const value = codes.find((code) => code.rawValue)?.rawValue;
          if (value) {
            onScan(value);
            return;
          }
        } catch {
          // Frame not ready yet; try again.
        }
        timer = window.setTimeout(() => void tick(), 300);
      };
      void tick();
    }
    void start();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, onScan]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="camera-scan-title">
      <DialogTitle id="camera-scan-title">Scan a badge</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 1.5 }}>
        {error ? <Alert severity="warning">{error}</Alert> : (
          <>
            <Box
              component="video"
              ref={videoRef}
              muted
              playsInline
              aria-label="Camera preview"
              sx={{ width: "100%", borderRadius: 2, bgcolor: "#000", aspectRatio: "1 / 1", objectFit: "cover" }}
            />
            <Typography variant="body2" color="text.secondary">Hold the QR code on the badge inside the frame.</Typography>
          </>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

export function SiteEventSessionCheckIn({
  siteId,
  eventId,
  readOnly = false,
}: {
  siteId: number;
  eventId: string;
  readOnly?: boolean;
}) {
  const [sessions, setSessions] = useState<EventSessionRecord[] | null>(null);
  const [sessionsError, setSessionsError] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [roster, setRoster] = useState<SessionRoster | null>(null);
  const [rosterError, setRosterError] = useState("");
  const [search, setSearch] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement | null>(null);
  const appliedSearch = useDebouncedValue(search);
  const cameraAvailable = typeof window !== "undefined" && barcodeDetector() != null;

  useEffect(() => {
    let active = true;
    void listEventSessions(siteId, eventId).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setSessionsError(result.error.message || "Sessions could not be loaded.");
        return;
      }
      const rows = [...result.data.results].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      setSessions(rows);
      const now = Date.now();
      const current = rows.find((row) => row.status !== "CANCELLED" && Date.parse(row.ends_at) > now) ?? rows[0];
      setSessionId((value) => value || current?.id || "");
    });
    return () => { active = false; };
  }, [siteId, eventId]);

  const loadRoster = useCallback(async () => {
    if (!sessionId) return;
    const result = await fetchSessionRoster(siteId, eventId, sessionId, appliedSearch);
    if (!result.ok) {
      setRosterError(result.error.message || "The session list could not be loaded.");
      return;
    }
    setRosterError("");
    setRoster(result.data);
  }, [siteId, eventId, sessionId, appliedSearch]);

  useEffect(() => { void loadRoster(); }, [loadRoster]);

  async function checkIn(input: { token?: string; registration_id?: string }) {
    if (!sessionId) return;
    setBusy(true);
    setOutcome(null);
    const result = await checkInToSession(siteId, eventId, sessionId, input);
    setBusy(false);
    if (!result.ok) {
      setOutcome({ tone: "error", text: result.error.message || "Check-in failed." });
    } else {
      const who = result.data.participant_name;
      setOutcome(result.data.replayed
        ? { tone: "info", text: `${who} was already checked in at ${new Date(result.data.checked_in_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.` }
        : { tone: "success", text: `${who} is checked in.` });
      await loadRoster();
    }
    setCode("");
    scanRef.current?.focus();
  }

  async function undo(row: SessionRosterRow) {
    setBusy(true);
    setOutcome(null);
    const result = await undoSessionCheckIn(siteId, eventId, sessionId, row.registration);
    setBusy(false);
    if (!result.ok) {
      setOutcome({ tone: "error", text: result.error.message || "The check-in could not be undone." });
      return;
    }
    setOutcome({ tone: "info", text: `Check-in for ${row.participant_name} was undone.` });
    await loadRoster();
  }

  const checkInRef = useRef(checkIn);
  checkInRef.current = checkIn;
  const onCameraScan = useCallback((value: string) => {
    setCameraOpen(false);
    void checkInRef.current({ token: value });
  }, []);

  const session = sessions?.find((row) => row.id === sessionId);
  const closed = session?.status === "CANCELLED";
  const metrics = roster?.metrics;
  const percent = metrics && metrics.eligible ? Math.round((metrics.checked_in / metrics.eligible) * 100) : 0;

  return (
    <Box component="section" aria-labelledby="event-session-checkin" sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box>
        <Typography id="event-session-checkin" variant="h6" component="h2">Session check-in</Typography>
        <Typography variant="body2" color="text.secondary">
          Scan participants&apos; badges at the door of each session. Checking in to a session also records them as
          attending the event.
        </Typography>
      </Box>
      {sessionsError ? <Alert severity="error">{sessionsError}</Alert> : null}
      {sessions && sessions.length === 0 ? (
        <Alert severity="info">Add sessions to the schedule to track attendance per session.</Alert>
      ) : null}
      {!sessions && !sessionsError ? <Typography role="status">Loading sessions…</Typography> : null}
      {sessions && sessions.length > 0 ? (
        <>
          <TextField
            select
            label="Session"
            value={sessionId}
            onChange={(change) => { setSessionId(change.target.value); setRoster(null); setOutcome(null); }}
            sx={{ maxWidth: 560 }}
          >
            {sessions.map((row) => <MenuItem key={row.id} value={row.id}>{sessionOptionLabel(row)}</MenuItem>)}
          </TextField>
          {closed ? <Alert severity="warning">This session is cancelled. Check-in is closed.</Alert> : null}
          {!readOnly && !closed ? (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, display: "grid", gap: 1.5, maxWidth: 720 }}>
              <Box
                component="form"
                aria-label="Scan a badge"
                onSubmit={(submit) => { submit.preventDefault(); if (code.trim()) void checkIn({ token: code.trim() }); }}
                sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "flex-start" }}
              >
                <TextField
                  inputRef={scanRef}
                  label="Badge QR or code"
                  value={code}
                  onChange={(change) => setCode(change.target.value)}
                  disabled={busy}
                  size="small"
                  helperText="Scan with a badge scanner, or paste the code and press Enter."
                  sx={{ flex: "1 1 260px" }}
                  slotProps={{ htmlInput: { autoComplete: "off", spellCheck: false } }}
                />
                <Button type="submit" variant="contained" disabled={busy || !code.trim()}>Check in</Button>
                {cameraAvailable ? (
                  <Button variant="outlined" startIcon={<QrCodeScannerIcon />} onClick={() => setCameraOpen(true)} disabled={busy}>
                    Use camera
                  </Button>
                ) : null}
              </Box>
              {outcome ? <Alert severity={outcome.tone} role="status">{outcome.text}</Alert> : null}
            </Paper>
          ) : null}
          {metrics ? (
            <Box sx={{ maxWidth: 720 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {metrics.checked_in} of {metrics.eligible} confirmed participants checked in ({percent}%)
              </Typography>
              <LinearProgress variant="determinate" value={percent} sx={{ mt: 0.75, height: 8, borderRadius: 4 }} aria-hidden />
            </Box>
          ) : null}
          {rosterError ? <Alert severity="error">{rosterError}</Alert> : null}
          <TextField
            size="small"
            label="Find a participant"
            value={search}
            onChange={(change) => setSearch(change.target.value)}
            sx={{ maxWidth: 360 }}
          />
          {roster ? (
            roster.results.length === 0 ? (
              <Typography color="text.secondary" role="status">
                {appliedSearch ? "No participants match this search." : "No confirmed participants yet."}
              </Typography>
            ) : (
              <Box component="ul" aria-label="Session participants" sx={{ m: 0, p: 0, listStyle: "none", maxWidth: 720 }}>
                {roster.results.map((row) => (
                  <Box
                    component="li"
                    key={row.registration}
                    sx={{ display: "flex", gap: 1.5, alignItems: "center", py: 1, borderBottom: 1, borderColor: "divider", flexWrap: "wrap" }}
                  >
                    <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{row.participant_name}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {[row.organization, row.display_category ? row.display_category.toLowerCase() : null].filter(Boolean).join(" · ")}
                      </Typography>
                    </Box>
                    {row.checked_in ? (
                      <Chip size="small" color="success" label={`Checked in ${row.checked_in_at ? new Date(row.checked_in_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : ""}`} />
                    ) : (
                      <Chip size="small" variant="outlined" label="Not checked in" />
                    )}
                    {!readOnly && !closed ? (
                      row.checked_in ? (
                        <Button size="small" disabled={busy} onClick={() => void undo(row)} aria-label={`Undo check-in for ${row.participant_name}`}>Undo</Button>
                      ) : (
                        <Button size="small" variant="outlined" disabled={busy} onClick={() => void checkIn({ registration_id: row.registration })} aria-label={`Check in ${row.participant_name}`}>
                          Check in
                        </Button>
                      )
                    ) : null}
                  </Box>
                ))}
              </Box>
            )
          ) : sessionId && !rosterError ? <Typography role="status">Loading participants…</Typography> : null}
        </>
      ) : null}
      <CameraScanDialog open={cameraOpen} onClose={() => setCameraOpen(false)} onScan={onCameraScan} />
    </Box>
  );
}
