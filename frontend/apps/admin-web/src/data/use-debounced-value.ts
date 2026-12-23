"use client";
import {useEffect, useState} from "react";

export const SEARCH_DEBOUNCE_MS = 250;

/**
 * The value once it has stopped changing for `delay` ms. Clearing a search
 * (an empty string) applies at once so "show everything" never waits.
 *
 * Use it for search fields that drive reads: admin reads go through Server
 * Actions, which run one at a time, so a read per keystroke queues up and the
 * list flips to its loading state on every letter.
 */
export function useDebouncedValue<T>(value: T, delay = SEARCH_DEBOUNCE_MS): T {
  const [applied, setApplied] = useState(value);
  useEffect(() => {
    if (Object.is(value, applied)) return;
    const timer = setTimeout(() => setApplied(value), value === "" ? 0 : delay);
    return () => clearTimeout(timer);
  }, [value, applied, delay]);
  return applied;
}
