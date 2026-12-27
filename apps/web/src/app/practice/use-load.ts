import { useEffect, useState } from "react";

import { errorMessage } from "./practice-utils";

export type Loaded<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  retry: () => void;
};

/** Loads data for `key` and reloads when it changes. A null key loads nothing; late replies are ignored. */
export function useLoad<T>(key: string | null, load: (key: string) => Promise<T>): Loaded<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ id: string; data: T | null; error: string | null } | null>(null);
  const id = key === null ? null : `${attempt}:${key}`;

  useEffect(() => {
    if (key === null || id === null) return;
    let ignore = false;
    load(key).then(
      (data) => {
        if (!ignore) setResult({ id, data, error: null });
      },
      (error: unknown) => {
        if (!ignore) setResult({ id, data: null, error: errorMessage(error) });
      },
    );
    return () => {
      ignore = true;
    };
  }, [id, key, load]);

  const current = id !== null && result?.id === id ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: id !== null && current === null,
    retry: () => setAttempt((value) => value + 1),
  };
}
