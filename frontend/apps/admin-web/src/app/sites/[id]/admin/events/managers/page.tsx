"use client";
import {SiteSection} from "@/sites/site-admin-frame";
import {EventsAdminOnly} from "@/sites/site-events-admin-only";
import {SiteEventManagersPage} from "@/sites/site-event-managers";

export default function EventManagersPage() {
  return (
    <SiteSection sectionKey="events">
      <EventsAdminOnly><SiteEventManagersPage /></EventsAdminOnly>
    </SiteSection>
  );
}
