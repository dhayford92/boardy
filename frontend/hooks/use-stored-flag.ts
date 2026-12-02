"use client";
import { useCallback, useState } from "react";

/** A boolean UI preference remembered in this browser (localStorage, "1"/"0"). */
export function useStoredFlag(key: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : stored === "1";
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // private mode / blocked storage: the preference just won't be remembered
      }
    },
    [key],
  );
  return [value, set];
}
