"use client";
import {SiteSection} from "@/sites/site-admin-frame";
import {EventsAdminOnly} from "@/sites/site-events-admin-only";
import {SiteEventsNew} from "@/sites/site-events-list";

export default function NewEventPage() {
  return (
    <SiteSection sectionKey="events">
      <EventsAdminOnly><SiteEventsNew /></EventsAdminOnly>
    </SiteSection>
  );
}
