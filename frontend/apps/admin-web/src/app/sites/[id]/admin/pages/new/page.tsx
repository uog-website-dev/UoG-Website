"use client";

import { useSearchParams } from "next/navigation";
import { SitePageEditor } from "@/sites/site-page-editor";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";

export default function SitePageCreatePage() {
  const search = useSearchParams();
  const { site, permissions, enabledModuleCodes } = useSiteAdmin();
  return (
    <SiteSection sectionKey="pages">
      <SitePageEditor
        siteId={site.id}
        mediaEnabled={enabledModuleCodes.includes("MEDIA")}
        builderEnabled={enabledModuleCodes.includes("VISUAL_BUILDER")}
        pagesEnabled={enabledModuleCodes.includes("PAGES")}
        permissions={permissions}
        languages={site.defaultLanguage ? {
          defaultLanguage: site.defaultLanguage,
          enabled: site.enabledLanguages ?? [site.defaultLanguage],
        } : undefined}
        startInBuilder={search?.get("editor") === "builder"}
        mode="create"
      />
    </SiteSection>
  );
}
