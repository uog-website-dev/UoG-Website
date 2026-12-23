import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventParticipantBadge, SiteEventRecord } from "@uog/types";

vi.mock("@uog/ui", async () => {
  const actual = await vi.importActual<typeof import("@uog/ui")>("@uog/ui");
  return { ...actual, publicFetchInit: () => ({ cache: "no-store" as RequestCache }) };
});

import {
  BadgeLookupForm,
  ParticipantBadgeCard,
  badgeSvgDocument,
  categoryLabel,
  qrImageSrc,
  wrapLines,
} from "./public-event-badge";
import { PublicEventRegistrationForm } from "./public-event-registration";
import { EventCountdown, countdownParts, shortDuration, timingPhase } from "./public-event-countdown";

const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h1v1h-1z"/></svg>';

const badge: EventParticipantBadge = {
  event_title: "Research <Day> & Expo",
  participant_name: "Selam Tesfaye",
  display_category: "PARTICIPANT",
  organization: "College of Medicine",
  check_in_token: "tok",
  reference: "AB12CD34",
  event_starts_at: "2027-01-10T06:00:00Z",
  event_ends_at: "2027-01-10T12:00:00Z",
  event_timezone: "Africa/Addis_Ababa",
  event_venue: "Main Hall",
  qr_payload: "signed",
  qr_svg: QR,
  fields: [],
};

describe("badge helpers", () => {
  it("escapes text and embeds the QR in the downloadable badge", () => {
    const svg = badgeSvgDocument(badge, "#123456");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("Research &lt;Day&gt; &amp; Expo");
    expect(svg).not.toContain("<Day>");
    expect(svg).toContain("data:image/svg+xml");
    expect(svg).toContain("Ref AB12CD34");
  });

  it("only turns real SVG markup into an image source", () => {
    expect(qrImageSrc(QR)).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(qrImageSrc("javascript:alert(1)")).toBeNull();
    expect(qrImageSrc(undefined)).toBeNull();
  });

  it("wraps long names and labels categories", () => {
    expect(wrapLines("A very long participant name indeed", 12, 2)).toEqual(["A very long", "participant…"]);
    expect(categoryLabel("VIP_GUEST")).toBe("Vip Guest");
    expect(categoryLabel("")).toBe("Participant");
  });
});

describe("countdown helpers", () => {
  afterEach(() => vi.useRealTimers());

  it("splits durations and detects session phases", () => {
    expect(countdownParts(90061000)).toEqual({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(shortDuration(2 * 3600000 + 15 * 60000)).toBe("2h 15m");
    expect(shortDuration(30000)).toBe("1m");
    const start = "2027-01-01T10:00:00Z";
    const end = "2027-01-01T11:00:00Z";
    expect(timingPhase(start, end, Date.parse("2027-01-01T09:00:00Z"))).toBe("upcoming");
    expect(timingPhase(start, end, Date.parse("2027-01-01T10:30:00Z"))).toBe("live");
    expect(timingPhase(start, end, Date.parse("2027-01-01T11:00:00Z"))).toBe("ended");
    expect(timingPhase(null, end, 0)).toBe("unknown");
  });

  it("renders a ticking timer and hides it once the Event has ended", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    const { rerender } = render(
      <EventCountdown startsAt="2027-01-03T01:02:03Z" endsAt="2027-01-03T05:00:00Z" />,
    );
    const timer = screen.getByRole("timer");
    expect(timer.getAttribute("aria-label")).toBe("Starts in 2 days 1 hours 2 minutes");
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe("Starts in 2 days 1 hours 1 minutes");
    rerender(<EventCountdown startsAt="2026-12-01T00:00:00Z" endsAt="2026-12-02T00:00:00Z" />);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("ParticipantBadgeCard", () => {
  it("shows the participant, QR and print/download actions", () => {
    render(<ParticipantBadgeCard badge={badge} badgeCode="ABCDE-FGHJK" />);
    expect(screen.getByRole("group", { name: "Event badge for Selam Tesfaye" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Check-in QR code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print badge" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download PNG" })).toBeTruthy();
    expect(screen.getByText("ABCDE-FGHJK")).toBeTruthy();
  });
});

describe("BadgeLookupForm", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it("shows the badge for a matching email and code", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(badge), { status: 200 }));
    render(<BadgeLookupForm slug="research-day" />);
    fireEvent.change(screen.getByLabelText(/Email you registered with/), { target: { value: "s@example.com" } });
    fireEvent.change(screen.getByLabelText(/Badge code/), { target: { value: "abcde-fghjk" } });
    fireEvent.click(screen.getByRole("button", { name: "Show my badge" }));
    expect(await screen.findByRole("group", { name: "Event badge for Selam Tesfaye" })).toBeTruthy();
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/v1/site-context/events/research-day/badge/");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ email: "s@example.com", code: "ABCDE-FGHJK" });
  });

  it("explains a failed lookup without showing a badge", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ detail: "We couldn't find a badge for that email and code." }), { status: 404 }));
    render(<BadgeLookupForm slug="research-day" />);
    fireEvent.change(screen.getByLabelText(/Email you registered with/), { target: { value: "s@example.com" } });
    fireEvent.change(screen.getByLabelText(/Badge code/), { target: { value: "AAAAA-AAAAA" } });
    fireEvent.click(screen.getByRole("button", { name: "Show my badge" }));
    expect(await screen.findByText("We couldn't find a badge for that email and code.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: /Event badge/ })).toBeNull();
  });
});

describe("PublicEventRegistrationForm", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  const event = {
    id: "e1", site: 1, title: "Research Day", slug: "research-day", summary: "", description: "",
    category: null, organizer_name: "", status: "PUBLISHED", lifecycle: "UPCOMING",
    starts_at: null, ends_at: null, timezone: "", venue: "", format: "PHYSICAL", online_url: "",
    banner_asset: null, banner_url: null, registration_required: true, registration_capacity: 10,
    registration_open: true, accepts_registration: true, registration_state: "OPEN",
    cancellation_notice: "", published_at: null, cancelled_at: null, version: 1,
    created_at: "", updated_at: "",
  } as SiteEventRecord;

  it("issues the badge immediately after a confirmed registration", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      id: "r1", status: "CONFIRMED", management_token: "mt", badge_code: "ABCDE-FGHJK",
      waitlist_position: null, notification_status: "NOT_CONFIGURED", badge,
    }), { status: 201 }));
    render(<PublicEventRegistrationForm event={event} />);
    expect(screen.getByRole("link", { name: /Find your badge/ }).getAttribute("href")).toBe("/events/research-day/badge");
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: "Selam" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "s@example.com" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Submit registration" }));
    expect(await screen.findByRole("group", { name: "Event badge for Selam Tesfaye" })).toBeTruthy();
    expect(screen.getByText(/Your registration is confirmed/)).toBeTruthy();
  });

  it("tells waitlisted participants the badge comes after confirmation", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      id: "r2", status: "WAITLISTED", management_token: "mt", badge_code: "ZZZZZ-YYYYY",
      waitlist_position: 3, notification_status: "NOT_CONFIGURED", badge: null,
    }), { status: 202 }));
    render(<PublicEventRegistrationForm event={event} />);
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: "Abel" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Submit registration" }));
    expect(await screen.findByText(/position 3/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: /Event badge/ })).toBeNull();
    expect(screen.getByText("ZZZZZ-YYYYY")).toBeTruthy();
  });
});
