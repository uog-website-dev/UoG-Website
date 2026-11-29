import { ApiError } from "@uog/api-client";
import { fieldErrorsFrom } from "@uog/ui";
import { deserializeApiError, type ApiErrorPayload } from "@/organizations/contract";

function isApiErrorPayload(value: unknown): value is ApiErrorPayload {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.message === "string" && typeof row.status === "number" && typeof row.code === "string";
}

export function normalizeStaffApiError(error: unknown): ApiError | null {
  if (!error) return null;
  if (error instanceof ApiError) return error;
  if (isApiErrorPayload(error)) return deserializeApiError(error);
  return null;
}

export function staffFieldErrors(error: unknown): Record<string, string> {
  return fieldErrorsFrom(normalizeStaffApiError(error));
}

export function staffErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "Request failed. Check the form and try again.";
}
