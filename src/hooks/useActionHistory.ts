import { useCallback, useEffect, useRef, useState } from 'react';
import { isEditableShortcutTarget } from '../utils/batch';

export interface UseActionHistoryOptions<T> {
  /** Maximum number of states to keep in the stack (including initial). */
  maxEntries?: number;
  /** Optional equality check so identical states are not pushed repeatedly. */
  isEqual?: (a: T, b: T) => boolean;
  /** Whether Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z should trigger undo/redo on window. */
  enableShortcuts?: boolean;
  /** Applied whenever undo/redo jumps to a state. */
  onRestore?: (snapshot: T) => void;
}

/**
 * Generic multi-step snapshot history hook for React editors/workbenches.
 * Prevents duplicate pushes, ignores pushes while restoring, and binds
 * standard Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y shortcuts cleanly.
 */
export function useActionHistory<T>(
  initialState: T,
  options: UseActionHistoryOptions<T> = {},
) {
  const {
    maxEntries = 50,
    isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b),
    enableShortcuts = true,
    onRestore,
  } = options;

  const stackRef = useRef<T[]>([initialState]);
  const indexRef = useRef<number>(0);
  const restoringRef = useRef<boolean>(false);
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const isEqualRef = useRef(isEqual);
  isEqualRef.current = isEqual;

  const [, setVersion] = useState(0);
  const bump = () => setVersion(v => v + 1);

  const canUndo = indexRef.current > 0;
  const canRedo = indexRef.current < stackRef.current.length - 1;

  const reset = useCallback((nextInitial: T) => {
    stackRef.current = [nextInitial];
    indexRef.current = 0;
    restoringRef.current = false;
    bump();
  }, []);

  const record = useCallback(
    (snapshot: T) => {
      if (restoringRef.current) return;
      const current = stackRef.current[indexRef.current];
      if (current !== undefined && isEqualRef.current(current, snapshot)) {
        return;
      }
      const next = stackRef.current.slice(0, indexRef.current + 1);
      next.push(snapshot);
      if (next.length > maxEntries) {
        next.shift();
      }
      stackRef.current = next;
      indexRef.current = next.length - 1;
      bump();
    },
    [maxEntries],
  );

  const undo = useCallback(() => {
    if (indexRef.current <= 0) return null;
    indexRef.current -= 1;
    const snap = stackRef.current[indexRef.current];
    restoringRef.current = true;
    try {
      onRestoreRef.current?.(snap);
    } finally {
      queueMicrotask(() => {
        restoringRef.current = false;
      });
    }
    bump();
    return snap;
  }, []);

  const redo = useCallback(() => {
    if (indexRef.current >= stackRef.current.length - 1) return null;
    indexRef.current += 1;
    const snap = stackRef.current[indexRef.current];
    restoringRef.current = true;
    try {
      onRestoreRef.current?.(snap);
    } finally {
      queueMicrotask(() => {
        restoringRef.current = false;
      });
    }
    bump();
    return snap;
  }, []);

  useEffect(() => {
    if (!enableShortcuts) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableShortcutTarget(event.target)) return;
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey && indexRef.current > 0) {
        event.preventDefault();
        undo();
      } else if (((key === 'z' && event.shiftKey) || key === 'y') && indexRef.current < stackRef.current.length - 1) {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enableShortcuts, redo, undo]);

  return {
    record,
    undo,
    redo,
    reset,
    canUndo,
    canRedo,
    isRestoring: () => restoringRef.current,
  };
}
