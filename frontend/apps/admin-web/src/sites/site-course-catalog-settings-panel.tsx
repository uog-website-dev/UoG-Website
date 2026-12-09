"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {useEffect, useState} from "react";

import {getCourseCatalogSettings, updateCourseCatalogSettings} from "@/app/sites/course-catalog-actions";
import type {CourseCatalogSettings, CourseCatalogSettingsEnvelope} from "@/app/sites/course-catalog-actions";
import {useSiteAdmin} from "@/sites/site-admin-frame";
import {SiteCourseCatalogNav} from "@/sites/site-course-catalog-nav";

export function SiteCourseCatalogSettingsPanel() {
  const {site} = useSiteAdmin();
  const [loaded, setLoaded] = useState<CourseCatalogSettingsEnvelope | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [values, setValues] = useState<CourseCatalogSettings>({
    page_size: 20,
    directory_default: "PROGRAMS",
    public_visibility: "PUBLIC",
    public_list_path: "/academics",
    public_detail_path: "/academics",
    permitted_academic_levels: ["UNDERGRADUATE", "POSTGRADUATE"],
    main_aggregate_enabled: false,
    public_aggregation_eligible: false,
    allow_program_without_current_curriculum: false,
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setBusy(true);
    void getCourseCatalogSettings(site.id).then((result) => {
      if (!active) return;
      if (!result.ok) {setError(result.error); return;}
      if (result.data.data.site !== site.id) throw new Error("Course Catalog settings belong to another Site.");
      setLoaded(result.data.data);
      setEtag(result.data.etag);
      setValues(result.data.data.settings);
    }).catch((cause) => {if (active) setError(cause);}).finally(() => {if (active) setBusy(false);});
    return () => {active = false;};
  }, [site.id]);

  async function save() {
    if (!etag) return;
    setBusy(true);
    setNotice(null);
    const result = await updateCourseCatalogSettings(site.id, etag, values);
    setBusy(false);
    if (!result.ok) {setError(result.error); return;}
    setLoaded(result.data.data);
    setEtag(result.data.etag);
    setValues(result.data.data.settings);
    setNotice("Course Catalog settings saved for this Site.");
  }

  const set = <K extends keyof CourseCatalogSettings>(key: K, value: CourseCatalogSettings[K]) =>
    setValues((previous) => ({...previous, [key]: value}));
  const fields: Record<string, string[]> = {};

  return (
    <Stack spacing={3}>
      <SiteCourseCatalogNav title="Catalog Settings" description={`Directory defaults, visibility, routes and academic levels for ${site.name}.`} />
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <Alert severity="error">{error instanceof Error ? error.message : "Course Catalog settings could not be loaded or saved."}</Alert> : null}
      {!loaded && !error ? <Typography role="status">Loading Course Catalog settings…</Typography> : null}
      {loaded ? (
        <Box component="section" sx={{display: "flex", flexDirection: "column", gap: 2, maxWidth: 560}}>
          <TextField label="Page size" type="number" value={values.page_size} onChange={(event) => set("page_size", Number(event.target.value))}
            error={Boolean(fields.page_size)} helperText={fields.page_size?.[0] ?? "Between 5 and 100"} disabled={busy} inputProps={{min: 5, max: 100, step: 1}} />
          <FormControl fullWidth>
            <InputLabel id="catalog-directory-label">Directory default</InputLabel>
            <Select labelId="catalog-directory-label" label="Directory default" value={values.directory_default}
              onChange={(event) => set("directory_default", event.target.value as CourseCatalogSettings["directory_default"])} disabled={busy}>
              <MenuItem value="PROGRAMS">Programs</MenuItem><MenuItem value="COURSES">Courses</MenuItem>
            </Select>
          </FormControl>
          <FormControl fullWidth>
            <InputLabel id="catalog-visibility-label">Public visibility</InputLabel>
            <Select labelId="catalog-visibility-label" label="Public visibility" value={values.public_visibility}
              onChange={(event) => set("public_visibility", event.target.value as CourseCatalogSettings["public_visibility"])} disabled={busy}>
              <MenuItem value="PUBLIC">Public</MenuItem><MenuItem value="PRIVATE">Private</MenuItem>
            </Select>
          </FormControl>
          <TextField label="Public list route" value={values.public_list_path} onChange={(event) => set("public_list_path", event.target.value)} disabled={busy} fullWidth />
          <TextField label="Public detail route" value={values.public_detail_path} onChange={(event) => set("public_detail_path", event.target.value)} disabled={busy} fullWidth />
          <TextField label="Permitted academic levels" value={values.permitted_academic_levels.join(",")}
            onChange={(event) => set("permitted_academic_levels", event.target.value.split(",").map((value) => value.trim()).filter(Boolean))}
            helperText="Comma-separated: UNDERGRADUATE, POSTGRADUATE, CERTIFICATE, DIPLOMA, BACHELORS, MASTERS, PHD" disabled={busy} fullWidth />
          {loaded.scope.mode === "main_with_eligible_aggregation" ? (
            <FormControlLabel control={<Switch checked={values.main_aggregate_enabled} onChange={(event) => set("main_aggregate_enabled", event.target.checked)} disabled={busy} />} label="Aggregate eligible child catalog records" />
          ) : null}
          <FormControlLabel control={<Switch checked={values.public_aggregation_eligible} onChange={(event) => set("public_aggregation_eligible", event.target.checked)} disabled={busy} />} label="Eligible for University Main aggregation" />
          <FormControlLabel control={<Switch checked={values.allow_program_without_current_curriculum} onChange={(event) => set("allow_program_without_current_curriculum", event.target.checked)} disabled={busy} />} label="Allow public Programs without a current published curriculum" />
          <Alert severity="info">Organization scope is resolved server-side. Organization #{loaded.scope.organization_unit_id}. Mode: {loaded.scope.mode}. Cross-Site write access: no.</Alert>
          <Button variant="contained" onClick={() => void save()} disabled={busy || !etag}>Save Catalog settings</Button>
        </Box>
      ) : null}
    </Stack>
  );
}
