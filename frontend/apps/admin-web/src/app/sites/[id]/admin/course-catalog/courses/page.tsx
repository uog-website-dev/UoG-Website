"use client";
import {SiteSection, useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";

export default function CourseCatalogCoursesPage() {
  const {enabledModuleCodes} = useSiteAdmin();
  return (
    <SiteSection sectionKey="course-catalog">
      {enabledModuleCodes.includes("COURSE_CATALOG")
        ? <SiteCourseCatalogNav title="Courses" description="Manage courses inside their Program editor curriculum." />
        : null}
    </SiteSection>
  );
}
