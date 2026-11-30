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

export function SiteCourseCatalogAssignmentPanel({programId, programTitle}: {programId: number; programTitle: string}) {
  const {site} = useSiteAdmin();
  const [curriculum, setCurriculum] = useState<CourseCatalogCurriculum | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [courses, setCourses] = useState<CourseCatalogCourse[]>([]);
  const [courseSearch, setCourseSearch] = useState("");
  const [targetTerm, setTargetTerm] = useState<number | "">("");
  const [moveTargets, setMoveTargets] = useState<Record<number, number | "">>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const nextLocalId = useRef(-1);
  const terms = useMemo(
    () => curriculum?.years.flatMap((year) => year.terms) ?? [],
    [curriculum],
  );
  const editable = curriculum?.status === "DRAFT";

  async function load() {
    setLoading(true);
    setError(null);
    const listed = await listCourseCatalogCurricula(site.id, programId);
    if (!listed.ok) {
      setLoading(false);
      setError("Curriculum versions could not be loaded.");
      return;
    }
    const current = listed.data[0];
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
    setTargetTerm(result.data.data.years[0]?.terms[0]?.id ?? "");
  }

  useEffect(() => {void load();}, [site.id, programId]);

  async function createDraft() {
    setBusy(true);
    setError(null);
    const result = await createCourseCatalogCurriculum(site.id, programId);
    setBusy(false);
    if (!result.ok) {
      setError("A draft curriculum could not be created.");
      return;
    }
    setCurriculum(result.data.data);
    setEtag(result.data.etag);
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
          assignments: term.assignments.map((assignment) => ({
            course_id: assignment.course_id,
            ects: assignment.ects ?? "",
            classification: assignment.classification,
            elective_group: assignment.elective_group,
            local_notes: assignment.local_notes,
          })),
        })),
      })),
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
        : "Curriculum changes could not be saved. Check course placement and ECTS values.");
      return;
    }
    setCurriculum(result.data.data);
    setEtag(result.data.etag);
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
    const result = await publishCourseCatalogCurriculum(site.id, programId, curriculum.id, etag);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.status === 412
        ? "Another administrator changed this curriculum. Reload it before publishing."
        : "The curriculum could not be published. Resolve validation messages and save first.");
      return;
    }
    setNotice(`Curriculum version ${result.data.number} published and locked.`);
    await load();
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
        classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
        validation_messages: ["No Courses are assigned."],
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
          total_ects: "0.00",
          classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
          validation_messages: ["No Courses are assigned."],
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
        {term.total_ects} ECTS · Core {term.classification_ects.CORE} · Elective {term.classification_ects.ELECTIVE}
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
            <Typography fontWeight={700}>Version {curriculum.number} · {curriculum.status}</Typography>
            <Typography variant="body2" role="status">
              Annual program total: {curriculum.total_ects} ECTS · Core {curriculum.classification_ects.CORE} · Elective {curriculum.classification_ects.ELECTIVE}
            </Typography>
            {!editable ? <Button variant="outlined" onClick={() => void createDraft()} disabled={busy}>New draft version</Button> : null}
          </Box>
          {curriculum.validation_messages.map((message, index) => (
            <Alert key={`${index}-${message}`} severity="info">{message}</Alert>
          ))}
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
                Annual total: {year.total_ects} ECTS · Core {year.classification_ects.CORE} · Elective {year.classification_ects.ELECTIVE}
              </Typography>
              {year.validation_messages.map((message, index) => <Typography key={`${index}-${message}`} color="text.secondary" variant="caption" display="block">{message}</Typography>)}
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
                  {term.validation_messages.map((message, index) => <Typography key={`${index}-${message}`} color="text.secondary" variant="caption" display="block">{message}</Typography>)}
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
                          onChange={(event) => editAssignment(assignment.id, (row) => ({...row, classification: event.target.value as "CORE" | "ELECTIVE"}))}>
                          <MenuItem value="CORE">Core</MenuItem>
                          <MenuItem value="ELECTIVE">Elective</MenuItem>
                        </TextField>
                        <TextField label="Elective group" value={assignment.elective_group} disabled={!editable}
                          onChange={(event) => editAssignment(assignment.id, (row) => ({...row, elective_group: event.target.value}))} />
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
              <Button variant="outlined" onClick={() => void publish()} disabled={busy || loading || curriculum.revision === 1}>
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
    </Stack>
  );
}
