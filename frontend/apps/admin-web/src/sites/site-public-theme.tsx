"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ThemeProvider } from "@mui/material/styles";
import { publicThemeFor, uogTheme } from "@uog/ui";
import { getSite } from "@/app/sites/actions";

/** Public content uses Site presentation; admin toolbars retain the admin theme. */
export function SitePublicTheme({ siteId, children }: { siteId: number; children: ReactNode }) {
  return <SitePublicThemeScope key={siteId} siteId={siteId}>{children}</SitePublicThemeScope>;
}

function SitePublicThemeScope({ siteId, children }: { siteId: number; children: ReactNode }) {
  const [theme,setTheme]=useState(uogTheme);
  useEffect(()=>{
    let active=true;
    let generation=0;
    const refresh=()=>{
      const request=++generation;
      void getSite(siteId).then(result=>{
        if(active&&request===generation&&result.ok&&result.data.data.id===siteId){
          setTheme(publicThemeFor(result.data.data.configuration.presentation.theme, result.data.data.configuration.presentation.colors));
        }
      }).catch(()=>{ /* Configuration failure must not bypass or block Page authorization. */ });
    };
    refresh();
    window.addEventListener("focus",refresh);
    return()=>{active=false;window.removeEventListener("focus",refresh);};
  },[siteId]);
  return <ThemeProvider theme={theme}>{children}</ThemeProvider>;
}
