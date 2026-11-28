"use client";
import {SiteSection, useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";
import {SiteCourseCatalogCoursesPanel} from "@/sites/site-course-catalog-courses-panel";

export default function CourseCatalogCoursesPage() {
  const {enabledModuleCodes} = useSiteAdmin();
  return (
    <SiteSection sectionKey="course-catalog">
      {enabledModuleCodes.includes("COURSE_CATALOG")
        ? <SiteCourseCatalogCoursesPanel />
        : null}
    </SiteSection>
  );
}
