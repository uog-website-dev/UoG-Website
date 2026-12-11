"use server";

import {createApiClient} from "@uog/api-client";
import {getAccessToken} from "@/access-token";
import {serverApiFetch} from "@/performance/server-fetch";
import {serializeApiError} from "@/organizations/contract";
import type {ActionResult} from "@/organizations/contract";

export interface CourseCatalogSettings {
  page_size: number;
  directory_default: "PROGRAMS" | "COURSES";
  public_visibility: "PUBLIC" | "PRIVATE";
  public_list_path: string;
  public_detail_path: string;
  permitted_academic_levels: string[];
  main_aggregate_enabled: boolean;
  public_aggregation_eligible: boolean;
  allow_program_without_current_curriculum: boolean;
}

export interface CourseCatalogSettingsEnvelope {
  site: number;
  version: number;
  settings: CourseCatalogSettings;
  scope: {
    organization_unit_id: number | null;
    organization_ids: number[];
    mode: string;
    aggregation_site_ids: number[];
  };
  updated_at: string | null;
  modules: string[];
  aggregation_write_access: boolean;
}

async function api() {
  return createApiClient({
    fetchFn: serverApiFetch,
    baseUrl: process.env.API_BASE_URL ?? "http://backend:8000/api",
    accessToken: (await getAccessToken()) ?? undefined,
  });
}

export async function getCourseCatalogSettings(
  site: number,
): Promise<ActionResult<{data: CourseCatalogSettingsEnvelope; etag: string | null}>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).getDetailed<CourseCatalogSettingsEnvelope>(
      `/v1/sites/${site}/course-catalog-settings/`,
    );
    if (response.data.site !== site) throw new Error("Course Catalog settings belong to another Site.");
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogSettings(
  site: number,
  etag: string,
  settings: Partial<CourseCatalogSettings>,
): Promise<ActionResult<{data: CourseCatalogSettingsEnvelope; etag: string | null}>> {
  try {
    if (!Number.isSafeInteger(site) || site < 1) throw new Error("Choose a Site.");
    const response = await (await api()).patchDetailed<CourseCatalogSettingsEnvelope>(
      `/v1/sites/${site}/course-catalog-settings/`,
      settings,
      {ifMatch: etag},
    );
    if (response.data.site !== site) throw new Error("Course Catalog settings belong to another Site.");
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export interface CourseCatalogProgram {
  id: number;
  stable_id: string;
  organization_unit: number;
  code: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  academic_level: string;
  degree_award: string;
  duration_unit: "" | "MONTHS" | "SEMESTERS" | "YEARS";
  duration_value: number | null;
  study_modes: string[];
  contacts: unknown[];
  image_asset: string | null;
  image_asset_url: string | null;
  image_alt_text: string;
  overview: string;
  objectives: string;
  learning_outcomes: Array<{id: string; text: string; order: number}>;
  admission_requirements: string;
  graduation_requirements: string;
  career_opportunities: string;
  delivery_language: string;
  academic_contact: Record<string, unknown>;
  admission_notes: string;
  external_references: Array<{label: string; url: string}>;
  stewardship: "LOCAL" | "CANONICAL";
  canonical_url: string;
  locale: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  version: number;
}

export async function listCourseCatalogPrograms(
  site: number,
  params: {search?: string; organization?: number; status?: string; page?: number; page_size?: number} = {},
): Promise<ActionResult<{count: number; next: number | null; previous: number | null; results: CourseCatalogProgram[]}>> {
  try {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.organization) query.set("organization", String(params.organization));
    if (params.status) query.set("status", params.status);
    query.set("page", String(params.page ?? 1));
    query.set("page_size", String(params.page_size ?? 20));
    const response = await (await api()).get<{count: number; next: number | null; previous: number | null; results: CourseCatalogProgram[]}>(
      `/v1/sites/${site}/course-catalog/programs/?${query}`,
    );
    return {ok: true, data: response};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createCourseCatalogProgram(
  site: number,
  program: Partial<CourseCatalogProgram>,
): Promise<ActionResult<CourseCatalogProgram>> {
  try {
    return {ok: true, data: await (await api()).post<CourseCatalogProgram>(
      `/v1/sites/${site}/course-catalog/programs/`,
      program,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogProgram(
  site: number,
  id: number,
  program: Partial<CourseCatalogProgram>,
): Promise<ActionResult<CourseCatalogProgram>> {
  try {
    return {ok: true, data: await (await api()).patch<CourseCatalogProgram>(
      `/v1/sites/${site}/course-catalog/programs/${id}/`,
      program,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function archiveCourseCatalogProgram(
  site: number,
  id: number,
): Promise<ActionResult<CourseCatalogProgram>> {
  try {
    return {ok: true, data: await (await api()).post<CourseCatalogProgram>(
      `/v1/sites/${site}/course-catalog/programs/${id}/archive/`,
      {},
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export interface CourseCatalogCourse {
  id: number;
  stable_id: string;
  organization_unit: number;
  code: string;
  slug: string;
  title: string;
  description: string;
  locale: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  stewardship: "LOCAL" | "CANONICAL";
  canonical_url: string;
  version: number;
  syllabus: string;
  learning_outcomes: Array<{id: string; text: string; order: number}>;
  contact_hours: {
    lecture: number;
    lab: number;
    tutorial: number;
    practical: number;
    other: number;
  };
}

export async function listCourseCatalogCourses(
  site: number,
  params: {search?: string; organization?: number; status?: string; page?: number; page_size?: number; for_curriculum?: boolean} = {},
): Promise<ActionResult<{count: number; next: number | null; previous: number | null; warnings: string[]; results: CourseCatalogCourse[]}>> {
  try {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.organization) query.set("organization", String(params.organization));
    if (params.status) query.set("status", params.status);
    if (params.for_curriculum) query.set("for_curriculum", "true");
    query.set("page", String(params.page ?? 1));
    query.set("page_size", String(params.page_size ?? 20));
    return {ok: true, data: await (await api()).get(`/v1/sites/${site}/course-catalog/courses/?${query}`)};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createCourseCatalogCourse(
  site: number,
  course: Partial<CourseCatalogCourse>,
): Promise<ActionResult<CourseCatalogCourse>> {
  try {
    return {ok: true, data: await (await api()).post(
      `/v1/sites/${site}/course-catalog/courses/`,
      course,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogCourse(
  site: number,
  id: number,
  course: Partial<CourseCatalogCourse>,
): Promise<ActionResult<CourseCatalogCourse>> {
  try {
    return {ok: true, data: await (await api()).patch(
      `/v1/sites/${site}/course-catalog/courses/${id}/`,
      course,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function archiveCourseCatalogCourse(
  site: number,
  id: number,
): Promise<ActionResult<CourseCatalogCourse>> {
  try {
    return {ok: true, data: await (await api()).post(
      `/v1/sites/${site}/course-catalog/courses/${id}/archive/`,
      {},
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export interface CourseCatalogRelationship {
  id: number;
  course: number;
  related_course: number;
  kind: "PREREQUISITE" | "COREQUISITE";
  notes: string;
}

export type CourseCatalogResourceType =
  | "BROCHURE"
  | "CURRICULUM"
  | "SYLLABUS"
  | "COURSE_OUTLINE"
  | "ACADEMIC_RESOURCE";

export type CourseCatalogResourceVisibility = "PUBLIC" | "RESTRICTED";

export interface AvailableCourseCatalogDocument {
  id: string;
  site: number;
  title: string;
  slug: string;
  description: string;
  version: string;
  status: string;
  visibility: string;
  visible_to_public: boolean;
  require_login_to_download: boolean;
  is_cross_site: boolean;
  is_publicly_eligible: boolean;
  original_filename: string;
  file_type: string;
  file_size: number;
}

export interface CourseCatalogResource {
  id: string;
  site: number;
  owner_type: "program" | "course";
  owner_id: number;
  document_id: string | null;
  document_site_id: number | null;
  document_title: string | null;
  title: string;
  description: string;
  resource_type: CourseCatalogResourceType;
  visibility: CourseCatalogResourceVisibility;
  position: number;
  document_status: string;
  document_version: string | null;
  effective_visibility: "PUBLIC" | "LOGIN_REQUIRED" | "DRAFT" | "RESTRICTED" | "UNAVAILABLE";
  available: boolean;
  unavailable_reason: string;
  original_filename: string | null;
  file_type: string | null;
  file_size: number | null;
  can_preview_inline: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export async function listAvailableCourseCatalogDocuments(
  site: number,
  search = "",
): Promise<ActionResult<AvailableCourseCatalogDocument[]>> {
  try {
    const query = new URLSearchParams();
    if (search.trim()) query.set("search", search.trim());
    const response = await (await api()).get<{results: AvailableCourseCatalogDocument[]}>(
      `/v1/sites/${site}/course-catalog/available-documents/?${query}`,
    );
    return {ok: true, data: response.results};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function listCourseCatalogResources(
  site: number,
  ownerType: "programs" | "courses",
  ownerId: number,
): Promise<ActionResult<CourseCatalogResource[]>> {
  try {
    const response = await (await api()).get<{results: CourseCatalogResource[]}>(
      `/v1/sites/${site}/course-catalog/${ownerType}/${ownerId}/resources/`,
    );
    return {ok: true, data: response.results};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function attachCourseCatalogResource(
  site: number,
  ownerType: "programs" | "courses",
  ownerId: number,
  resource: {
    document_id: string;
    title?: string;
    description?: string;
    resource_type: CourseCatalogResourceType;
    visibility: CourseCatalogResourceVisibility;
    position?: number;
  },
): Promise<ActionResult<CourseCatalogResource>> {
  try {
    return {ok: true, data: await (await api()).post(
      `/v1/sites/${site}/course-catalog/${ownerType}/${ownerId}/resources/`,
      resource,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogResource(
  site: number,
  ownerType: "programs" | "courses",
  ownerId: number,
  resourceId: string,
  changes: Partial<Pick<CourseCatalogResource, "title" | "description" | "resource_type" | "visibility">>,
): Promise<ActionResult<CourseCatalogResource>> {
  try {
    return {ok: true, data: await (await api()).patch(
      `/v1/sites/${site}/course-catalog/${ownerType}/${ownerId}/resources/${resourceId}/`,
      changes,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function detachCourseCatalogResource(
  site: number,
  ownerType: "programs" | "courses",
  ownerId: number,
  resourceId: string,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delete(
      `/v1/sites/${site}/course-catalog/${ownerType}/${ownerId}/resources/${resourceId}/`,
    );
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function reorderCourseCatalogResources(
  site: number,
  ownerType: "programs" | "courses",
  ownerId: number,
  resourceIds: string[],
): Promise<ActionResult<CourseCatalogResource[]>> {
  try {
    const response = await (await api()).post<{results: CourseCatalogResource[]}>(
      `/v1/sites/${site}/course-catalog/${ownerType}/${ownerId}/resources/reorder/`,
      {resource_ids: resourceIds},
    );
    return {ok: true, data: response.results};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function listCourseCatalogRelationships(
  site: number,
  course: number,
): Promise<ActionResult<CourseCatalogRelationship[]>> {
  try {
    return {ok: true, data: await (await api()).get(
      `/v1/sites/${site}/course-catalog/courses/${course}/relationships/`,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createCourseCatalogRelationship(
  site: number,
  course: number,
  relationship: {related_course: number; kind: "PREREQUISITE" | "COREQUISITE"; notes: string},
): Promise<ActionResult<CourseCatalogRelationship>> {
  try {
    return {ok: true, data: await (await api()).post(
      `/v1/sites/${site}/course-catalog/courses/${course}/relationships/`,
      relationship,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteCourseCatalogRelationship(
  site: number,
  course: number,
  relationship: number,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delete(
      `/v1/sites/${site}/course-catalog/courses/${course}/relationships/${relationship}/`,
    );
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export interface CourseCatalogAssignment {
  id: number;
  program: number;
  course: number;
  curriculum_version: number;
  semester: number | null;
  elective_group: string;
  ects: string | number | null;
  classification: "CORE" | "ELECTIVE";
  repeat_allowed: boolean;
  local_notes: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  published_at: string | null;
  version: number;
}

export async function listCourseCatalogAssignments(
  site: number,
  program: number,
  params: {search?: string; page?: number; page_size?: number} = {},
): Promise<ActionResult<{count: number; next: number | null; previous: number | null; results: CourseCatalogAssignment[]}>> {
  try {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    query.set("page", String(params.page ?? 1));
    query.set("page_size", String(params.page_size ?? 20));
    return {ok: true, data: await (await api()).get(
      `/v1/sites/${site}/course-catalog/programs/${program}/assignments/?${query}`,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createCourseCatalogAssignment(
  site: number,
  program: number,
  assignment: Partial<CourseCatalogAssignment>,
): Promise<ActionResult<CourseCatalogAssignment>> {
  try {
    return {ok: true, data: await (await api()).post(
      `/v1/sites/${site}/course-catalog/programs/${program}/assignments/`,
      assignment,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function updateCourseCatalogAssignment(
  site: number,
  program: number,
  assignmentId: number,
  assignment: Partial<CourseCatalogAssignment>,
): Promise<ActionResult<CourseCatalogAssignment>> {
  try {
    return {ok: true, data: await (await api()).patch(
      `/v1/sites/${site}/course-catalog/programs/${program}/assignments/${assignmentId}/`,
      assignment,
    )};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function deleteCourseCatalogAssignment(
  site: number,
  program: number,
  assignmentId: number,
): Promise<ActionResult<null>> {
  try {
    await (await api()).delete(
      `/v1/sites/${site}/course-catalog/programs/${program}/assignments/${assignmentId}/`,
    );
    return {ok: true, data: null};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export interface CurriculumAssignmentInput {
  course_id: number;
  ects: string;
  classification: "CORE" | "ELECTIVE";
  elective_group?: string;
  local_notes?: string;
}

export interface CourseCatalogCurriculumAssignmentRow extends Omit<CurriculumAssignmentInput, "ects"> {
  id: number;
  code: string;
  title: string;
  contact_hours: CourseCatalogCourse["contact_hours"];
  position: number;
  ects: string | null;
  elective_group_id: number | null;
}

export interface CourseCatalogCurriculumTerm {
  id: number;
  title: string;
  position: number;
  assignments: CourseCatalogCurriculumAssignmentRow[];
  elective_groups: CourseCatalogElectiveGroup[];
  total_ects: string;
  required_total_ects: string;
  core_ects: string;
  required_elective_ects: string;
  available_elective_ects: string;
  classification_ects: Record<"CORE" | "ELECTIVE", string>;
  validation_messages: string[];
  validation_results: CourseCatalogCurriculumValidation[];
}

export interface CourseCatalogElectiveGroup {
  id: number;
  name: string;
  required_selection_count: number | null;
  required_ects: string | null;
  eligible_course_ids: number[];
}

export interface CourseCatalogCurriculumValidation {
  code: string;
  severity: "ERROR" | "WARNING";
  scope: "course" | "group" | "term" | "year" | "program";
  message: string;
  fix: string;
  year_id: number | null;
  year: string | null;
  term_id: number | null;
  term: string | null;
  group_id: number | null;
  group: string | null;
  course_id: number | null;
  course: string | null;
}

export interface CourseCatalogCurriculumYear {
  id: number;
  title: string;
  position: number;
  terms: CourseCatalogCurriculumTerm[];
  total_ects: string;
  required_total_ects: string;
  core_ects: string;
  required_elective_ects: string;
  available_elective_ects: string;
  classification_ects: Record<"CORE" | "ELECTIVE", string>;
  validation_messages: string[];
  validation_results: CourseCatalogCurriculumValidation[];
}

export interface CourseCatalogCurriculum {
  id: number;
  stable_id: string;
  program: number;
  number: number;
  label: string;
  effective_academic_year: string;
  based_on: null | {
    stable_id: string;
    number: number;
    label: string;
    effective_academic_year: string;
    assignment_count: number;
    required_total_ects: string;
    required_total_ects_delta: string;
    assignment_count_delta: number;
  };
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  is_current: boolean;
  revision: number;
  published_at: string | null;
  target_ects: string | null;
  ects_tolerance: string;
  ects_mismatch_policy: "BLOCK" | "WARN";
  years: CourseCatalogCurriculumYear[];
  total_ects: string;
  required_total_ects: string;
  core_ects: string;
  required_elective_ects: string;
  available_elective_ects: string;
  classification_ects: Record<"CORE" | "ELECTIVE", string>;
  validation_messages: string[];
  validation_results: CourseCatalogCurriculumValidation[];
}

export interface CurriculumDocumentInput {
  label?: string;
  effective_academic_year?: string;
  target_ects?: string | null;
  ects_tolerance?: string;
  ects_mismatch_policy?: "BLOCK" | "WARN";
  years: Array<{
    title: string;
    position: number;
    terms: Array<{
      title: string;
      position: number;
      elective_groups: Array<{
        name: string;
        required_selection_count: number | null;
        required_ects: string | null;
        eligible_course_ids: number[];
      }>;
      assignments: CurriculumAssignmentInput[];
    }>;
  }>;
}

const curriculumPath = (site: number, program: number) =>
  `/v1/sites/${site}/course-catalog/programs/${program}/curriculum/`;

export async function listCourseCatalogCurricula(
  site: number,
  program: number,
): Promise<ActionResult<CourseCatalogCurriculum[]>> {
  try {
    const response = await (await api()).get<{results: CourseCatalogCurriculum[]}>(
      curriculumPath(site, program),
    );
    return {ok: true, data: response.results};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function createCourseCatalogCurriculum(
  site: number,
  program: number,
  options: {cloneFrom?: number; label?: string; effectiveAcademicYear?: string} = {},
): Promise<ActionResult<{data: CourseCatalogCurriculum; etag: string | null}>> {
  try {
    const response = await (await api()).postDetailed<CourseCatalogCurriculum>(
      curriculumPath(site, program),
      {
        ...(options.cloneFrom ? {clone_from: options.cloneFrom} : {}),
        ...(options.label ? {label: options.label} : {}),
        ...(options.effectiveAcademicYear ? {effective_academic_year: options.effectiveAcademicYear} : {}),
      },
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function getCourseCatalogCurriculum(
  site: number,
  program: number,
  curriculumId: number,
): Promise<ActionResult<{data: CourseCatalogCurriculum; etag: string | null}>> {
  try {
    const response = await (await api()).getDetailed<CourseCatalogCurriculum>(
      `${curriculumPath(site, program)}${curriculumId}/`,
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function saveCourseCatalogCurriculum(
  site: number,
  program: number,
  curriculumId: number,
  etag: string,
  document: CurriculumDocumentInput,
): Promise<ActionResult<{data: CourseCatalogCurriculum; etag: string | null}>> {
  try {
    const response = await (await api()).patchDetailed<CourseCatalogCurriculum>(
      `${curriculumPath(site, program)}${curriculumId}/`,
      document,
      {ifMatch: etag},
    );
    return {ok: true, data: {data: response.data, etag: response.etag}};
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}

export async function publishCourseCatalogCurriculum(
  site: number,
  program: number,
  curriculumId: number,
  etag: string,
  acknowledgeWarnings = false,
): Promise<ActionResult<CourseCatalogCurriculum>> {
  try {
    return {
      ok: true,
      data: await (await api()).post<CourseCatalogCurriculum>(
        `${curriculumPath(site, program)}${curriculumId}/publish/`,
        {acknowledge_warnings: acknowledgeWarnings},
        {headers: {"If-Match": etag}},
      ),
    };
  } catch (cause) {
    return {ok: false, error: serializeApiError(cause)};
  }
}
