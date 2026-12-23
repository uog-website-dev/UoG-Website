export type EventStatus = "DRAFT" | "PUBLISHED" | "CANCELLED" | "ARCHIVED";
export type EventLifecycle = "UPCOMING" | "IN_PROGRESS" | "PAST" | "UNKNOWN";
export type EventFormat = "PHYSICAL" | "ONLINE" | "HYBRID";

export interface PublicEventSections {
  overview: boolean;
  schedule: boolean;
  speakers: boolean;
  gallery: boolean;
  resources: boolean;
  updates: boolean;
}

export interface SiteEventRecord {
  id: string;
  site: number;
  site_code?: string | null;
  title: string;
  slug: string;
  summary: string;
  description: string;
  category: string | null;
  category_name?: string | null;
  organizer_name: string;
  organizer_email?: string;
  organizer_phone?: string;
  contact_name?: string | null;
  status: EventStatus;
  lifecycle: EventLifecycle;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string;
  venue: string;
  format: EventFormat;
  online_url: string;
  banner_asset: string | null;
  banner_url: string | null;
  registration_required: boolean;
  registration_capacity: number | null;
  registration_open: boolean;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
  waitlist_enabled?: boolean;
  registration_category?: string;
  registration_required_fields?: string[];
  registration_notice?: string;
  accepts_registration: boolean;
  registration_state?: "OFF" | "OPEN" | "FULL" | "CLOSED" | "WAITLIST_AVAILABLE";
  registration_summary?: {
    state?: string;
    capacity?: number | null;
    seats_remaining?: number | null;
    waitlist_enabled?: boolean;
    confirmed?: number;
    waitlisted?: number;
    cancelled?: number;
  };
  cancellation_notice: string;
  /** Shown in the featured slider on the public Events page. */
  is_featured?: boolean;
  published_at: string | null;
  cancelled_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  sections?: PublicEventSections;
  notices?: Array<{
    id: string;
    title: string;
    body: string;
    severity: string;
    pinned: boolean;
    published_at: string | null;
    updated_at?: string;
  }>;
  preview?: boolean;
}

export type SiteEventInput = Partial<
  Pick<
    SiteEventRecord,
    | "title"
    | "slug"
    | "summary"
    | "description"
    | "category"
    | "organizer_name"
    | "organizer_email"
    | "organizer_phone"
    | "starts_at"
    | "ends_at"
    | "timezone"
    | "venue"
    | "format"
    | "online_url"
    | "banner_asset"
    | "registration_required"
    | "registration_capacity"
    | "registration_open"
    | "registration_opens_at"
    | "registration_closes_at"
    | "waitlist_enabled"
    | "registration_category"
    | "registration_required_fields"
    | "registration_notice"
    | "is_featured"
  >
>;

/** Printable participant badge. Contains no private contact details. */
export interface EventParticipantBadge {
  event_title: string;
  participant_name: string;
  display_category: string;
  organization: string;
  check_in_token: string;
  /** Short reference printed on the badge. */
  reference: string;
  event_starts_at: string | null;
  event_ends_at: string | null;
  event_timezone: string;
  event_venue: string;
  /** Signed check-in credential encoded in the QR code. */
  qr_payload?: string;
  /** Server-rendered QR code as a standalone SVG document. */
  qr_svg?: string;
  fields: string[];
}

/** Public registration receipt. */
export interface EventRegistrationReceipt {
  id: string;
  status: "CONFIRMED" | "WAITLISTED" | "INVITED" | "CANCELLED" | string;
  management_token: string;
  /** Typed with the registration email to find the badge again. */
  badge_code: string;
  waitlist_position: number | null;
  notification_status: string;
  badge?: EventParticipantBadge | null;
}

export function emptyEventInput(): SiteEventInput {
  return {
    title: "",
    slug: "",
    summary: "",
    description: "",
    category: null,
    organizer_name: "",
    organizer_email: "",
    organizer_phone: "",
    starts_at: null,
    ends_at: null,
    timezone: "Africa/Addis_Ababa",
    venue: "",
    format: "PHYSICAL",
    online_url: "",
    banner_asset: null,
    registration_required: false,
    registration_capacity: null,
    registration_open: true,
    waitlist_enabled: false,
    registration_opens_at: null,
    registration_closes_at: null,
    registration_category: "",
    registration_notice: "",
    registration_required_fields: ["participant_name", "email"],
    is_featured: false,
  };
}
