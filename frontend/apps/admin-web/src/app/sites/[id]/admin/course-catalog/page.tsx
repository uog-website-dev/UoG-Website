"use client";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";

export default function CourseCatalogPage() {
  const { enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="course-catalog">
      {enabledModuleCodes.includes("COURSE_CATALOG")
        ? <SiteCourseCatalogNav title="Programs" description="Manage catalog programs and subordinate curriculum editing." />
        : null}
    </SiteSection>
  );
}
