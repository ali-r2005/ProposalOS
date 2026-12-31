import { useCallback, useRef, useState } from "react";

const MAX_STEPS = 100;
/** Changes to the same thing within this time are one step. */
const SAME_STEP_MS = 1000;

/** Undo and redo for a value replaced as a whole on every change. */
export function useHistory<T>() {
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const last = useRef<{ what: string; at: number } | null>(null);
  const [can, setCan] = useState({ undo: false, redo: false });
  const update = () => setCan({ undo: past.current.length > 0, redo: future.current.length > 0 });

  /** Call before a change, with the value it replaces. Changes with the same
   *  `what`, made in a row, are undone together. */
  const record = useCallback((current: T, what?: string) => {
    const now = Date.now();
    const same = what !== undefined && last.current?.what === what && now - last.current.at < SAME_STEP_MS;
    last.current = what === undefined ? null : { what, at: now };
    if (!same) past.current = [...past.current, current].slice(-MAX_STEPS);
    future.current = [];
    update();
  }, []);

  /** The value to go back (or forward) to, if there is one. */
  const step = useCallback((direction: "undo" | "redo", current: T): T | undefined => {
    const [from, to] = direction === "undo" ? [past, future] : [future, past];
    const value = from.current.at(-1);
    if (value === undefined) return undefined;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, current];
    last.current = null;
    update();
    return value;
  }, []);

  return { can, record, step };
}
