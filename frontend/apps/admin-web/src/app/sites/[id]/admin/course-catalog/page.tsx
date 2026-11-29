"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import {SiteCourseCatalogProgramsPanel} from "@/sites/site-course-catalog-programs-panel";

export default function CourseCatalogPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="course-catalog">
      {enabledModuleCodes.includes("COURSE_CATALOG")
        ? <SiteCourseCatalogProgramsPanel />
        : null}
    </SiteSection>
  );
}
