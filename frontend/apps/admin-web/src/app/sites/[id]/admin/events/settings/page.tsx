"use client";
import {SiteSection} from "@/sites/site-admin-frame";
import {EventsAdminOnly} from "@/sites/site-events-admin-only";
import {SiteEventSettingsPanel} from "@/sites/site-event-settings-panel";

export default function EventSettingsPage() {
  return (
    <SiteSection sectionKey="events">
      <EventsAdminOnly><SiteEventSettingsPanel /></EventsAdminOnly>
    </SiteSection>
  );
}
