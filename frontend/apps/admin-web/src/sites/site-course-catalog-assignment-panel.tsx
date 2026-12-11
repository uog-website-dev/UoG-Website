"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import {useEffect, useMemo, useRef, useState} from "react";

import {
  createCourseCatalogCurriculum,
  getCourseCatalogCurriculum,
  listCourseCatalogCourses,
  listCourseCatalogCurricula,
  publishCourseCatalogCurriculum,
  saveCourseCatalogCurriculum,
} from "@/app/sites/course-catalog-actions";
import type {
  CourseCatalogCourse,
  CourseCatalogCurriculum,
  CourseCatalogCurriculumAssignmentRow,
  CourseCatalogCurriculumTerm,
  CurriculumDocumentInput,
} from "@/app/sites/course-catalog-actions";
import {useSiteAdmin} from "@/sites/site-admin-frame";

function apiErrorMessage(error: {message: string; details: unknown}): string {
  if (typeof error.details === "object" && error.details !== null && "validation_results" in error.details) {
    const results = error.details.validation_results;
    if (Array.isArray(results)) {
      const messages = results.flatMap((result) => {
        if (typeof result !== "object" || result === null) return [];
        return [
          "message" in result && typeof result.message === "string" ? result.message : "",
          "fix" in result && typeof result.fix === "string" ? result.fix : "",
        ].filter(Boolean);
      });
      if (messages.length) return messages.join(" ");
    }
  }
  function collect(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(collect);
    if (typeof value === "object" && value !== null) return Object.values(value).flatMap(collect);
    return [];
  }
  const details = collect(error.details);
  return details.length ? details.join(" ") : error.message;
}

export function SiteCourseCatalogAssignmentPanel({programId, programTitle}: {programId: number; programTitle: string}) {
  const {site} = useSiteAdmin();
  const [curriculum, setCurriculum] = useState<CourseCatalogCurriculum | null>(null);
  const [versions, setVersions] = useState<CourseCatalogCurriculum[]>([]);
  const [etag, setEtag] = useState<string | null>(null);
  const [courses, setCourses] = useState<CourseCatalogCourse[]>([]);
  const [courseSearch, setCourseSearch] = useState("");
  const [targetTerm, setTargetTerm] = useState<number | "">("");
  const [moveTargets, setMoveTargets] = useState<Record<number, number | "">>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [warningAcknowledged, setWarningAcknowledged] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const nextLocalId = useRef(-1);
  const terms = useMemo(
    () => curriculum?.years.flatMap((year) => year.terms) ?? [],
    [curriculum],
  );
  const editable = curriculum?.status === "DRAFT";
  const validationResults = curriculum?.validation_results ?? [];
  const hasBlockingErrors = validationResults.some((result) => result.severity === "ERROR");
  const hasWarnings = validationResults.some((result) => result.severity === "WARNING");

  async function load() {
    setLoading(true);
    setError(null);
    const listed = await listCourseCatalogCurricula(site.id, programId);
    if (!listed.ok) {
      setLoading(false);
      setError("Curriculum versions could not be loaded.");
      return;
    }
    setVersions(listed.data);
    const current = listed.data.find((item) => item.status === "DRAFT")
      ?? listed.data.find((item) => item.is_current)
      ?? listed.data[0];
    if (!current) {
      setCurriculum(null);
      setEtag(null);
      setLoading(false);
      return;
    }
    const result = await getCourseCatalogCurriculum(site.id, programId, current.id);
    setLoading(false);
    if (!result.ok) {
      setError("The selected curriculum could not be loaded.");
      return;
    }
    setCurriculum(result.data.data);
    setEtag(result.data.etag);
    setDirty(false);
    setTargetTerm(result.data.data.years[0]?.terms[0]?.id ?? "");
  }

  useEffect(() => {void load();}, [site.id, programId]);

  async function createDraft() {
    setBusy(true);
    setError(null);
    const result = await createCourseCatalogCurriculum(site.id, programId, {
      cloneFrom: curriculum?.status === "PUBLISHED"
        ? curriculum.id
        : versions.find((item) => item.is_current)?.id,
    });
    setBusy(false);
    if (!result.ok) {
      setError("A draft curriculum could not be created.");
      return;
    }
    setCurriculum(result.data.data);
    setVersions((current) => [result.data.data, ...current]);
    setEtag(result.data.etag);
    setDirty(false);
    setTargetTerm("");
    setNotice(`Draft curriculum version ${result.data.data.number} created.`);
  }

  function toInput(value: CourseCatalogCurriculum): CurriculumDocumentInput {
    return {
      years: value.years.map((year, yearIndex) => ({
        title: year.title,
        position: yearIndex + 1,
        terms: year.terms.map((term, termIndex) => ({
          title: term.title,
          position: termIndex + 1,
          elective_groups: term.elective_groups.map((group) => ({
            name: group.name,
            required_selection_count: group.required_selection_count,
            required_ects: group.required_ects || null,
            eligible_course_ids: group.eligible_course_ids,
          })),
          assignments: term.assignments.map((assignment) => ({
            course_id: assignment.course_id,
            ects: assignment.ects ?? "",
            classification: assignment.classification,
            elective_group: assignment.elective_group,
            local_notes: assignment.local_notes,
          })),
        })),
      })),
      label: value.label,
      effective_academic_year: value.effective_academic_year,
      target_ects: value.target_ects || null,
      ects_tolerance: value.ects_tolerance,
      ects_mismatch_policy: value.ects_mismatch_policy,
    };
  }

  async function save() {
    if (!curriculum || !etag) {
      setError("Reload the curriculum before saving; its concurrency token is missing.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await saveCourseCatalogCurriculum(
      site.id, programId, curriculum.id, etag, toInput(curriculum),
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error.status === 412
        ? "Another administrator changed this curriculum. Reload it to review their changes before saving."
        : apiErrorMessage(result.error));
      return;
    }
    setCurriculum(result.data.data);
    setVersions((current) => current.map((item) =>
      item.id === result.data.data.id ? result.data.data : item));
    setEtag(result.data.etag);
    setDirty(false);
    setWarningAcknowledged(false);
    setTargetTerm(result.data.data.years[0]?.terms[0]?.id ?? "");
    setMoveTargets({});
    setNotice("Curriculum draft saved. Semester and annual totals were recalculated by the server.");
  }

  async function publish() {
    if (!curriculum || !etag) {
      setError("Reload the curriculum before publishing; its concurrency token is missing.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await publishCourseCatalogCurriculum(
      site.id, programId, curriculum.id, etag, warningAcknowledged,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error.status === 412
        ? "Another administrator changed this curriculum. Reload it before publishing."
        : apiErrorMessage(result.error));
      return;
    }
    setNotice(`Curriculum version ${result.data.number} published and locked.`);
    await load();
  }

  async function selectVersion(versionId: number) {
    setLoading(true);
    setError(null);
    const result = await getCourseCatalogCurriculum(site.id, programId, versionId);
    setLoading(false);
    if (!result.ok) {
      setError("The selected curriculum could not be loaded.");
      return;
    }
    setCurriculum(result.data.data);
    setEtag(result.data.etag);
    setDirty(false);
    setTargetTerm(result.data.data.years[0]?.terms[0]?.id ?? "");
  }

  async function searchCourses() {
    const result = await listCourseCatalogCourses(site.id, {
      search: courseSearch,
      page: 1,
      page_size: 20,
      for_curriculum: true,
    });
    if (!result.ok) {
      setError("Course search failed. Check your Site and Organization access.");
      return;
    }
    setCourses(result.data.results.filter((course) => course.status !== "ARCHIVED"));
  }

  function updateCurriculum(change: (current: CourseCatalogCurriculum) => CourseCatalogCurriculum) {
    setCurriculum((current) => current ? change(current) : current);
    setDirty(true);
    setWarningAcknowledged(false);
  }

  function updateElectiveGroup(
    termId: number,
    groupId: number,
    update: (group: CourseCatalogCurriculum["years"][number]["terms"][number]["elective_groups"][number]) =>
      CourseCatalogCurriculum["years"][number]["terms"][number]["elective_groups"][number],
  ) {
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => term.id !== termId ? term : ({
          ...term,
          elective_groups: term.elective_groups.map((group) =>
            group.id === groupId ? update(group) : group),
        })),
      })),
    }));
  }

  function addElectiveGroup(termId: number) {
    const localId = nextLocalId.current--;
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => {
          if (term.id !== termId) return term;
          const name = `Group ${term.elective_groups.length + 1}`;
          const eligible = term.assignments
            .filter((assignment) => assignment.classification === "ELECTIVE" && !assignment.elective_group)
            .map((assignment) => assignment.course_id);
          return {
            ...term,
            elective_groups: [...term.elective_groups, {
              id: localId,
              name,
              required_selection_count: 1,
              required_ects: null,
              eligible_course_ids: eligible,
            }],
            assignments: term.assignments.map((assignment) =>
              eligible.includes(assignment.course_id) && !assignment.elective_group
                ? {...assignment, elective_group: name}
                : assignment),
          };
        }),
      })),
    }));
  }

  function reorderYear(index: number, direction: -1 | 1) {
    updateCurriculum((current) => {
      const years = [...current.years];
      [years[index], years[index + direction]] = [years[index + direction], years[index]];
      return {...current, years};
    });
  }

  function reorderTerm(yearIndex: number, termIndex: number, direction: -1 | 1) {
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year, index) => {
        if (index !== yearIndex) return year;
        const nextTerms = [...year.terms];
        [nextTerms[termIndex], nextTerms[termIndex + direction]] = [
          nextTerms[termIndex + direction], nextTerms[termIndex],
        ];
        return {...year, terms: nextTerms};
      }),
    }));
  }

  function addCourse(course: CourseCatalogCourse) {
    if (targetTerm === "") return;
    const assignment: CourseCatalogCurriculumAssignmentRow = {
      id: nextLocalId.current--,
      course_id: course.id,
      code: course.code,
      title: course.title,
      contact_hours: course.contact_hours,
      ects: "6.00",
      classification: "CORE",
      elective_group: "",
      elective_group_id: null,
      local_notes: "",
      position: 1,
    };
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => term.id === targetTerm
          ? {...term, assignments: [...term.assignments, assignment]}
          : term),
      })),
    }));
  }

  function moveAssignment(assignmentId: number, destinationId: number | "") {
    if (destinationId === "") return;
    updateCurriculum((current) => {
      const moving = current.years
        .flatMap((year) => year.terms)
        .flatMap((term) => term.assignments)
        .find((assignment) => assignment.id === assignmentId);
      if (!moving) return current;
      const strippedYears = current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => ({
          ...term,
          assignments: term.assignments.filter((item) => item.id !== assignmentId),
        })),
      }));
      return {
        ...current,
        years: strippedYears.map((year) => ({
          ...year,
          terms: year.terms.map((term) => term.id === destinationId
            ? {...term, assignments: [...term.assignments, moving]}
            : term),
        })),
      };
    });
  }

  function editAssignment(assignmentId: number, update: (assignment: CourseCatalogCurriculumAssignmentRow) => CourseCatalogCurriculumAssignmentRow) {
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => ({
          ...term,
          assignments: term.assignments.map((assignment) =>
            assignment.id === assignmentId ? update(assignment) : assignment),
        })),
      })),
    }));
  }

  function removeAssignment(assignmentId: number) {
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => ({
          ...term,
          assignments: term.assignments.filter((assignment) => assignment.id !== assignmentId),
        })),
      })),
    }));
  }

  function addYear() {
    updateCurriculum((current) => ({
      ...current,
      years: [...current.years, {
        id: nextLocalId.current--,
        title: `Year ${current.years.length + 1}`,
        position: current.years.length + 1,
        terms: [],
        total_ects: "0.00",
        required_total_ects: "0.00",
        core_ects: "0.00",
        required_elective_ects: "0.00",
        available_elective_ects: "0.00",
        classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
        validation_messages: ["No Courses are assigned."],
        validation_results: [],
      }],
    }));
  }

  function addTerm(yearId: number) {
    const newTermId = nextLocalId.current--;
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => year.id !== yearId ? year : ({
        ...year,
        terms: [...year.terms, {
          id: newTermId,
          title: `Term ${year.terms.length + 1}`,
          position: year.terms.length + 1,
          assignments: [],
          elective_groups: [],
          total_ects: "0.00",
          required_total_ects: "0.00",
          core_ects: "0.00",
          required_elective_ects: "0.00",
          available_elective_ects: "0.00",
          classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
          validation_messages: ["No Courses are assigned."],
          validation_results: [],
        }],
      })),
    }));
    setTargetTerm(newTermId);
  }

  function removeTerm(termId: number) {
    updateCurriculum((current) => ({
      ...current,
      years: current.years.map((year) => ({
        ...year,
        terms: year.terms.filter((term) => term.id !== termId),
      })),
    }));
    if (targetTerm === termId) setTargetTerm("");
  }

  function moveTotals(term: CourseCatalogCurriculumTerm) {
    return (
      <Typography variant="body2" role="status">
        Required total {term.required_total_ects} ECTS · Core {term.core_ects} · Required electives {term.required_elective_ects} · Choices available {term.available_elective_ects}
      </Typography>
    );
  }

  return (
    <Stack spacing={2} sx={{border: 1, borderColor: "divider", borderRadius: 1, p: {xs: 1.5, sm: 2}}}>
      <Box>
        <Typography component="h2" variant="h6">Program Curriculum: {programTitle}</Typography>
        <Typography variant="body2">Curriculum ECTS are assigned per Program. Contact hours remain canonical on each Course.</Typography>
      </Box>
      {notice ? <Alert severity="success">{notice}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {loading ? <Typography role="status">Loading curriculum…</Typography> : null}
      {curriculum ? (
        <>
          <Box sx={{display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1}}>
            <TextField select size="small" label="Curriculum version" value={curriculum.id}
              onChange={(event) => void selectVersion(Number(event.target.value))}
              disabled={busy || loading} sx={{minWidth: 250}}>
              {versions.map((version) => (
                <MenuItem key={version.id} value={version.id}>
                  {version.label || `Version ${version.number}`} · {version.status}{version.is_current ? " · Current" : ""}
                </MenuItem>
              ))}
            </TextField>
            <Typography fontWeight={700}>{curriculum.effective_academic_year || "Academic year not set"}</Typography>
            {!editable ? <Button variant="outlined" onClick={() => void createDraft()} disabled={busy}>Clone as new draft</Button> : null}
                  {editable ? (
                    <>
                      <TextField label="Version label" value={curriculum.label}
                        onChange={(event) => updateCurriculum((current) => ({...current, label: event.target.value}))} />
                      <TextField label="Effective academic year" placeholder="e.g. 2026/27"
                        value={curriculum.effective_academic_year}
                        onChange={(event) => updateCurriculum((current) => ({
                          ...current, effective_academic_year: event.target.value,
                        }))} />
                      <TextField label="Program target ECTS" type="number" inputProps={{min: 0.01, step: 0.01}}
                        value={curriculum.target_ects ?? ""}
                        onChange={(event) => updateCurriculum((current) => ({...current, target_ects: event.target.value || null}))} />
                      <TextField label="Target tolerance (ECTS)" type="number" inputProps={{min: 0, step: 0.01}}
                        value={curriculum.ects_tolerance}
                        onChange={(event) => updateCurriculum((current) => ({...current, ects_tolerance: event.target.value || "0"}))} />
                      <TextField select label="Target mismatch policy" value={curriculum.ects_mismatch_policy}
                        onChange={(event) => updateCurriculum((current) => ({
                          ...current, ects_mismatch_policy: event.target.value as "BLOCK" | "WARN",
                        }))}>
                        <MenuItem value="BLOCK">Block publication</MenuItem>
                        <MenuItem value="WARN">Warn; acknowledge to publish</MenuItem>
                      </TextField>
                    </>
                  ) : null}
          </Box>
          {curriculum.based_on ? (
            <Alert severity="info">
              Compared with {curriculum.based_on.label || `Version ${curriculum.based_on.number}`}
              {" · "}Required ECTS change {curriculum.based_on.required_total_ects_delta}
              {" · "}Course assignment count change {curriculum.based_on.assignment_count_delta}
            </Alert>
          ) : null}
          <Button variant="outlined" onClick={() => setPreviewOpen(true)} disabled={loading}>
            Preview curriculum
          </Button>
                <Typography variant="body2" role="status">
                  Required graduation total: {curriculum.required_total_ects} ECTS
                  {" · "}Core: {curriculum.core_ects} ECTS
                  {" · "}Required electives: {curriculum.required_elective_ects} ECTS
                  {" · "}Elective choices available: {curriculum.available_elective_ects} ECTS
                </Typography>
                {validationResults.map((result, index) => (
                  <Alert key={`${result.code}-${index}`} severity={result.severity === "ERROR" ? "error" : "warning"}>
                    <Typography fontWeight={700}>
                      {result.scope === "program" ? "Program policy · " : ""}
                      {result.year ? `${result.year} · ` : ""}
                      {result.term ? `${result.term} · ` : ""}
                      {result.group ? `${result.group} · ` : ""}
                      {result.course ? `${result.course}: ` : ""}
                    </Typography>
                    <Typography>{result.message}</Typography>
                    <Typography variant="body2">{result.fix}</Typography>
                  </Alert>
                ))}
                {hasWarnings && editable ? (
                  <FormControlLabel
                    control={<Checkbox checked={warningAcknowledged} onChange={(event) => setWarningAcknowledged(event.target.checked)} />}
                    label="I reviewed these policy warnings and acknowledge the mismatch."
                  />
                ) : null}
          {editable ? (
            <Alert severity="info">Totals shown below are the last server-calculated values. Save draft to recalculate after edits.</Alert>
          ) : (
            <Alert severity="info">Published curriculum versions are read-only. Create a new draft to make changes.</Alert>
          )}
          {editable ? (
            <>
              <Box component="section" aria-label="Course search and assignment" sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "2fr 1fr auto auto"}, alignItems: "center"}}>
                <TextField label="Search Courses" value={courseSearch} onChange={(event) => setCourseSearch(event.target.value)} />
                <TextField select label="Assign to term" value={targetTerm} onChange={(event) => setTargetTerm(event.target.value === "" ? "" : Number(event.target.value))}>
                  <MenuItem value="">Choose a term</MenuItem>
                  {terms.map((term) => <MenuItem key={term.id} value={term.id}>{term.title}</MenuItem>)}
                </TextField>
                <Button variant="outlined" onClick={() => void searchCourses()}>Search</Button>
                <Button variant="outlined" onClick={addYear}>Add year</Button>
              </Box>
              {courses.length ? (
                <Stack component="ul" aria-label="Course search results" spacing={1} sx={{m: 0, p: 0, listStyle: "none"}}>
                  {courses.map((course) => (
                    <Box component="li" key={course.id} sx={{display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1}}>
                      <Typography>{course.code} — {course.title} <Typography component="span" variant="caption">Lecture {course.contact_hours.lecture}h · Practical {course.contact_hours.practical}h</Typography></Typography>
                      <Button size="small" onClick={() => addCourse(course)} disabled={targetTerm === ""}>Assign to selected term</Button>
                    </Box>
                  ))}
                </Stack>
              ) : null}
            </>
          ) : null}
          {curriculum.years.length === 0 ? (
            <Alert severity="info">No academic years yet. Add a year, then add as many semesters or terms as this Program uses.</Alert>
          ) : null}
          {curriculum.years.map((year, yearIndex) => (
            <Box component="section" key={year.id} aria-label={year.title} sx={{border: 1, borderColor: "divider", borderRadius: 1, p: 1.5}}>
              <Box sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr auto", sm: "minmax(160px, 1fr) auto auto auto"}, alignItems: "center"}}>
                <TextField label={`Academic year ${yearIndex + 1}`} value={year.title} disabled={!editable}
                  onChange={(event) => updateCurriculum((current) => ({...current, years: current.years.map((row) => row.id === year.id ? {...row, title: event.target.value} : row)}))} />
                {editable ? <>
                  <IconButton aria-label={`Move ${year.title} up`} disabled={yearIndex === 0} onClick={() => reorderYear(yearIndex, -1)}><ArrowUpwardIcon /></IconButton>
                  <IconButton aria-label={`Move ${year.title} down`} disabled={yearIndex === curriculum.years.length - 1} onClick={() => reorderYear(yearIndex, 1)}><ArrowDownwardIcon /></IconButton>
                  <Button onClick={() => addTerm(year.id)}>Add semester or term</Button>
                </> : null}
              </Box>
              <Typography variant="body2" role="status" sx={{my: 1}}>
                Required total: {year.required_total_ects} ECTS · Core {year.core_ects} · Required electives {year.required_elective_ects} · Choices available {year.available_elective_ects}
              </Typography>
              {year.terms.map((term, termIndex) => (
                <Box key={term.id} component="section" aria-label={term.title} sx={{mt: 1, p: 1.5, bgcolor: "action.hover", borderRadius: 1}}>
                  <Box sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr auto", sm: "minmax(160px, 1fr) auto auto auto"}, alignItems: "center"}}>
                    <TextField label={`Term ${termIndex + 1}`} value={term.title} disabled={!editable}
                      onChange={(event) => updateCurriculum((current) => ({...current, years: current.years.map((row) => ({
                        ...row, terms: row.terms.map((item) => item.id === term.id ? {...item, title: event.target.value} : item),
                      }))}))} />
                    {editable ? <>
                      <IconButton aria-label={`Move ${term.title} up`} disabled={termIndex === 0} onClick={() => reorderTerm(yearIndex, termIndex, -1)}><ArrowUpwardIcon /></IconButton>
                      <IconButton aria-label={`Move ${term.title} down`} disabled={termIndex === year.terms.length - 1} onClick={() => reorderTerm(yearIndex, termIndex, 1)}><ArrowDownwardIcon /></IconButton>
                      <Button color="error" onClick={() => removeTerm(term.id)}>Remove term</Button>
                    </> : null}
                  </Box>
                  {moveTotals(term)}
                  {editable ? (
                    <Stack spacing={1} sx={{mt: 1}}>
                      <Typography variant="subtitle2">Elective groups</Typography>
                      {term.elective_groups.map((group) => (
                        <Box key={group.id} sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "1fr 1fr 1fr auto"}, alignItems: "center"}}>
                          <TextField label="Group name" value={group.name}
                            onChange={(event) => {
                              const previousName = group.name;
                              const nextName = event.target.value;
                              updateCurriculum((current) => ({
                                ...current,
                                years: current.years.map((row) => ({
                                  ...row,
                                  terms: row.terms.map((item) => item.id !== term.id ? item : ({
                                    ...item,
                                    elective_groups: item.elective_groups.map((candidate) =>
                                      candidate.id === group.id ? {...candidate, name: nextName} : candidate),
                                    assignments: item.assignments.map((assignment) =>
                                      assignment.elective_group === previousName
                                        ? {...assignment, elective_group: nextName}
                                        : assignment),
                                  })),
                                })),
                              }));
                            }} />
                          <TextField label="Required selections" type="number" inputProps={{min: 1, step: 1}}
                            value={group.required_selection_count ?? ""}
                            onChange={(event) => updateElectiveGroup(term.id, group.id, (current) => ({
                              ...current,
                              required_selection_count: event.target.value ? Number(event.target.value) : null,
                            }))} />
                          <TextField label="Required group ECTS (optional)" type="number" inputProps={{min: 0.01, step: 0.01}}
                            value={group.required_ects ?? ""}
                            onChange={(event) => updateElectiveGroup(term.id, group.id, (current) => ({
                              ...current, required_ects: event.target.value || null,
                            }))} />
                          <Button color="error" onClick={() => updateCurriculum((current) => ({
                            ...current,
                            years: current.years.map((row) => ({
                              ...row,
                              terms: row.terms.map((item) => item.id !== term.id ? item : ({
                                ...item,
                                elective_groups: item.elective_groups.filter((candidate) => candidate.id !== group.id),
                                assignments: item.assignments.map((assignment) =>
                                  assignment.elective_group === group.name
                                    ? {...assignment, elective_group: ""}
                                    : assignment),
                              })),
                            })),
                          }))}>Remove group</Button>
                          <TextField select label="Eligible Courses"
                            value={group.eligible_course_ids}
                            onChange={(event) => {
                              const value = event.target.value;
                              const ids = (typeof value === "string" ? value.split(",") : value).map(Number);
                              updateElectiveGroup(term.id, group.id, (current) => ({
                                ...current, eligible_course_ids: ids,
                              }));
                            }}
                            SelectProps={{multiple: true, renderValue: (selected) => {
                              const ids = selected as number[];
                              return term.assignments
                                .filter((assignment) => ids.includes(assignment.course_id))
                                .map((assignment) => assignment.code)
                                .join(", ");
                            }}}
                            sx={{gridColumn: {md: "1 / -1"}}}>
                            {term.assignments.filter((assignment) => assignment.classification === "ELECTIVE").map((assignment) => (
                              <MenuItem key={assignment.course_id} value={assignment.course_id}>
                                <Checkbox checked={group.eligible_course_ids.includes(assignment.course_id)} />
                                {assignment.code} — {assignment.title}
                              </MenuItem>
                            ))}
                          </TextField>
                        </Box>
                      ))}
                      <Button variant="outlined" onClick={() => addElectiveGroup(term.id)}>Add elective group</Button>
                    </Stack>
                  ) : term.elective_groups.length ? (
                    <Typography variant="body2">
                      {term.elective_groups.map((group) =>
                        `${group.name}: ${group.required_selection_count ?? "ECTS"} selection(s)${group.required_ects ? ` / ${group.required_ects} ECTS` : ""}`).join(" · ")}
                    </Typography>
                  ) : null}
                  {term.assignments.length ? <Divider sx={{my: 1}} /> : <Typography variant="body2" sx={{my: 1}}>No Courses assigned to this term.</Typography>}
                  <Stack spacing={1}>
                    {term.assignments.map((assignment) => (
                      <Box key={assignment.id} sx={{display: "grid", gap: 1, gridTemplateColumns: {xs: "1fr", md: "minmax(180px, 2fr) minmax(100px, 1fr) minmax(130px, 1fr) minmax(130px, 1fr) auto auto"}, alignItems: "center"}}>
                        <Box>
                          <Typography fontWeight={700}>{assignment.code} — {assignment.title}</Typography>
                          <Typography variant="caption">Lecture {assignment.contact_hours.lecture}h · Practical {assignment.contact_hours.practical}h · Lab {assignment.contact_hours.lab}h</Typography>
                        </Box>
                        <TextField label="Program ECTS" type="number" inputProps={{min: 0, max: 120, step: 0.25}} value={assignment.ects ?? ""}
                          disabled={!editable} onChange={(event) => editAssignment(assignment.id, (row) => ({...row, ects: event.target.value}))} />
                        <TextField select label="Classification" value={assignment.classification} disabled={!editable}
                          onChange={(event) => editAssignment(assignment.id, (row) => ({
                            ...row,
                            classification: event.target.value as "CORE" | "ELECTIVE",
                            elective_group: event.target.value === "CORE" ? "" : row.elective_group,
                          }))}>
                          <MenuItem value="CORE">Core</MenuItem>
                          <MenuItem value="ELECTIVE">Elective</MenuItem>
                        </TextField>
                        <TextField select label={`Elective group for ${assignment.code}`}
                          value={assignment.elective_group} disabled={!editable || assignment.classification !== "ELECTIVE"}
                          onChange={(event) => editAssignment(assignment.id, (row) => ({...row, elective_group: event.target.value}))}>
                          <MenuItem value="">No group</MenuItem>
                          {term.elective_groups.map((group) => <MenuItem key={group.id} value={group.name}>{group.name}</MenuItem>)}
                        </TextField>
                        {editable ? (
                          <>
                            <TextField select label={`Move ${assignment.code} to term`} value={moveTargets[assignment.id] ?? ""}
                              onChange={(event) => setMoveTargets((current) => ({...current, [assignment.id]: event.target.value === "" ? "" : Number(event.target.value)}))}>
                              <MenuItem value="">Choose term</MenuItem>
                              {terms.filter((item) => item.id !== term.id).map((item) => <MenuItem key={item.id} value={item.id}>{item.title}</MenuItem>)}
                            </TextField>
                            <Button size="small" onClick={() => moveAssignment(assignment.id, moveTargets[assignment.id] ?? "")} disabled={!moveTargets[assignment.id]}>Move</Button>
                            <IconButton aria-label={`Remove ${assignment.code}`} color="error" onClick={() => removeAssignment(assignment.id)}><DeleteOutlineIcon /></IconButton>
                          </>
                        ) : null}
                      </Box>
                    ))}
                  </Stack>
                </Box>
              ))}
            </Box>
          ))}
          {editable ? (
            <Box sx={{display: "flex", flexWrap: "wrap", gap: 1}}>
              <Button variant="contained" onClick={() => void save()} disabled={busy || loading}>Save draft</Button>
              <Button variant="outlined" onClick={() => setPreviewOpen(true)} disabled={loading}>Preview changes</Button>
              <Button variant="outlined" onClick={() => void publish()}
                disabled={busy || loading || curriculum.revision === 1 || dirty || !curriculum.effective_academic_year.trim() || hasBlockingErrors || (hasWarnings && !warningAcknowledged)}>
                Publish curriculum
              </Button>
            </Box>
          ) : null}
        </>
      ) : !loading ? (
        <Box>
          <Alert severity="info">No curriculum versions exist for this Program yet.</Alert>
          <Button sx={{mt: 1}} variant="contained" onClick={() => void createDraft()} disabled={busy}>Create curriculum draft</Button>
        </Box>
      ) : null}
      <Dialog open={previewOpen} onClose={() => setPreviewOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Curriculum preview: {curriculum?.label}</DialogTitle>
        <DialogContent dividers>
          {curriculum ? (
            <Stack spacing={2}>
              <Typography>{curriculum.effective_academic_year || "Effective academic year not set"} · Version {curriculum.number}</Typography>
              <Typography>Required graduation total: {curriculum.required_total_ects} ECTS</Typography>
              {curriculum.years.map((year) => (
                <Box component="section" key={year.id}>
                  <Typography component="h3" variant="h6">{year.title}</Typography>
                  {year.terms.map((term) => (
                    <Box component="section" key={term.id} sx={{pl: 2, py: 1}}>
                      <Typography fontWeight={700}>{term.title}</Typography>
                      {term.assignments.map((assignment) => (
                        <Typography key={assignment.id} variant="body2">
                          {assignment.code} — {assignment.title} · {assignment.ects ?? "ECTS not set"} ECTS · {assignment.classification}
                        </Typography>
                      ))}
                    </Box>
                  ))}
                </Box>
              ))}
              {validationResults.map((result, index) => (
                <Alert key={`${result.code}-${index}`} severity={result.severity === "ERROR" ? "error" : "warning"}>
                  {result.message} {result.fix}
                </Alert>
              ))}
              {dirty ? <Alert severity="warning">Changes are not saved; totals and validation reflect the last saved revision.</Alert> : null}
            </Stack>
          ) : null}
        </DialogContent>
      </Dialog>
    </Stack>
  );
}
