import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from "./use-debounced-value";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("applies only the last value once typing pauses", () => {
  const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: "" } });
  for (const value of ["g", "go", "gon"]) {
    rerender({ value });
    act(() => { vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 50); });
    expect(result.current).toBe("");
  }
  act(() => { vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS); });
  expect(result.current).toBe("gon");
});

it("applies a cleared search at once", () => {
  const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: "gondar" } });
  rerender({ value: "" });
  act(() => { vi.advanceTimersByTime(0); });
  expect(result.current).toBe("");
});
