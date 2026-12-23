"use server";
import {createApiClient} from "@uog/api-client";
import type {SiteEventRecord} from "@uog/types";
import {getAccessToken} from "@/access-token";
import {serverApiFetch} from "@/performance/server-fetch";
import {serializeApiError} from "@/organizations/contract";
import type {ActionResult} from "@/organizations/contract";

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

async function run<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return {ok: true, data: await work()};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

function events(site: number) {
  return `/v1/sites/${site}/events/`;
}

// --- Starter Events -------------------------------------------------------

export interface EventStarter {
  key: string;
  label: string;
  description: string;
  days: number;
  sessions: number;
}

export async function listEventStarters(site: number): Promise<ActionResult<EventStarter[]>> {
  return run(async () => (await (await api()).get<{results: EventStarter[]}>(`${events(site)}starters/`)).results);
}

export async function createStarterEvent(site: number, template: string): Promise<ActionResult<SiteEventRecord>> {
  return run(async () => (await api()).post<SiteEventRecord>(`${events(site)}starters/`, {template}));
}

// --- Event Managers -------------------------------------------------------

export interface EventManagerPerson {
  user_id: number;
  name: string;
  email: string;
  username: string;
}

export interface EventManagerAssignmentRow extends EventManagerPerson {
  assigned_at: string;
}

export interface EventManagerDirectoryRow extends EventManagerPerson {
  events: Array<{id: string; title: string; status: string; starts_at: string | null}>;
}

export async function listEventManagerDirectory(site: number): Promise<ActionResult<EventManagerDirectoryRow[]>> {
  return run(async () => (await (await api()).get<{results: EventManagerDirectoryRow[]}>(`/v1/sites/${site}/event-managers/`)).results);
}

export async function listEventManagers(site: number, eventId: string): Promise<ActionResult<EventManagerAssignmentRow[]>> {
  return run(async () => (await (await api()).get<{results: EventManagerAssignmentRow[]}>(`${events(site)}${eventId}/managers/`)).results);
}

export async function assignEventManager(
  site: number,
  eventId: string,
  userId: number,
): Promise<ActionResult<EventManagerAssignmentRow>> {
  return run(async () => (await api()).post<EventManagerAssignmentRow>(`${events(site)}${eventId}/managers/`, {user_id: userId}));
}

export async function removeEventManager(site: number, eventId: string, userId: number): Promise<ActionResult<null>> {
  return run(async () => {
    await (await api()).delete<unknown>(`${events(site)}${eventId}/managers/${userId}/`);
    return null;
  });
}

// --- Session attendance ---------------------------------------------------

export interface SessionRosterRow {
  registration: string;
  participant_name: string;
  organization: string;
  display_category: string;
  checked_in: boolean;
  checked_in_at: string | null;
  method: string | null;
}

export interface SessionRoster {
  session: {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
    venue_room: string;
    status: string;
  };
  metrics: {eligible: number; checked_in: number};
  results: SessionRosterRow[];
}

export interface SessionCheckInResult {
  id: string;
  session: string;
  registration: string;
  participant_name: string;
  display_category: string;
  organization: string;
  checked_in_at: string;
  method: string;
  replayed: boolean;
}

function sessionAttendance(site: number, eventId: string, sessionId: string) {
  return `${events(site)}${eventId}/sessions/${sessionId}/attendance/`;
}

export async function fetchSessionRoster(
  site: number,
  eventId: string,
  sessionId: string,
  search = "",
): Promise<ActionResult<SessionRoster>> {
  const suffix = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  return run(async () => (await api()).get<SessionRoster>(`${sessionAttendance(site, eventId, sessionId)}${suffix}`));
}

export async function checkInToSession(
  site: number,
  eventId: string,
  sessionId: string,
  input: {token?: string; registration_id?: string; override?: boolean},
): Promise<ActionResult<SessionCheckInResult>> {
  return run(async () => (await api()).post<SessionCheckInResult>(sessionAttendance(site, eventId, sessionId), input));
}

export async function undoSessionCheckIn(
  site: number,
  eventId: string,
  sessionId: string,
  registrationId: string,
): Promise<ActionResult<null>> {
  return run(async () => {
    await (await api()).delete<unknown>(`${sessionAttendance(site, eventId, sessionId)}${registrationId}/`);
    return null;
  });
}
