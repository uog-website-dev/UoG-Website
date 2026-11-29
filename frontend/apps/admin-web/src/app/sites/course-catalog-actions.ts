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
  params: {search?: string; organization?: number; status?: string; page?: number; page_size?: number} = {},
): Promise<ActionResult<{count: number; next: number | null; previous: number | null; warnings: string[]; results: CourseCatalogCourse[]}>> {
  try {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.organization) query.set("organization", String(params.organization));
    if (params.status) query.set("status", params.status);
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
