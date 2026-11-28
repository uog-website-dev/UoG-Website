"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import {SiteCourseCatalogSettingsPanel} from "@/sites/site-course-catalog-settings-panel";

export default function CourseCatalogSettingsPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="course-catalog">
      {enabledModuleCodes.includes("COURSE_CATALOG")
        ? <SiteCourseCatalogSettingsPanel />
        : null}
    </SiteSection>
  );
}
