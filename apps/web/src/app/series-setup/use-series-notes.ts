"use client";

import { useCallback, useEffect, useState } from "react";

import { api, type SeriesNoteVersion } from "@/services/api";

import type { NotesStatus } from "./components/NotesPanel";

/** Game 0 is the whole series; 1–5 are its games. */
type ByGame<T> = Record<number, T>;

/**
 * Series-wide and per-game notes: the saved text, what is in the editor, save status
 * and history for each, loaded once per series.
 */
export function useSeriesNotes(seriesId: number | null) {
  const [saved, setSaved] = useState<ByGame<string>>({});
  const [drafts, setDrafts] = useState<ByGame<string>>({});
  const [status, setStatus] = useState<ByGame<NotesStatus>>({});
  const [history, setHistory] = useState<ByGame<SeriesNoteVersion[] | null>>({});
  const [loadedFor, setLoadedFor] = useState<number | null>(null);

  useEffect(() => {
    if (seriesId === null) return;
    let cancelled = false;
    api
      .listSeriesNotes(seriesId)
      .then((list) => {
        if (cancelled) return;
        const byGame = Object.fromEntries(list.map((note) => [note.game_number, note.notes]));
        setSaved(byGame);
        setDrafts(byGame);
        setStatus({});
        setHistory({});
        setLoadedFor(seriesId);
      })
      .catch(() => {
        if (cancelled) return;
        setSaved({});
        setDrafts({});
        setLoadedFor(seriesId);
      });
    return () => {
      cancelled = true;
    };
  }, [seriesId]);

  const loadHistory = useCallback(
    async (game: number) => {
      if (seriesId === null) return;
      try {
        const versions = await api.listSeriesNoteVersions(seriesId, game);
        setHistory((current) => ({ ...current, [game]: versions }));
      } catch {
        setHistory((current) => ({ ...current, [game]: [] }));
      }
    },
    [seriesId],
  );

  function value(game: number): string {
    return drafts[game] ?? "";
  }

  function dirty(game: number): boolean {
    return (drafts[game] ?? "") !== (saved[game] ?? "");
  }

  function change(game: number, text: string) {
    setDrafts((current) => ({ ...current, [game]: text }));
    setStatus((current) => ({ ...current, [game]: "idle" }));
  }

  async function save(game: number) {
    if (seriesId === null || !dirty(game)) return;
    setStatus((current) => ({ ...current, [game]: "saving" }));
    try {
      const updated = await api.updateSeriesNotes(seriesId, game, drafts[game] ?? "");
      setSaved((current) => ({ ...current, [game]: updated.notes }));
      setStatus((current) => ({ ...current, [game]: "saved" }));
      void loadHistory(game);
    } catch {
      setStatus((current) => ({ ...current, [game]: "error" }));
    }
  }

  async function labelVersion(game: number, versionId: number, label: string | null) {
    if (seriesId === null) return;
    const updated = await api.labelSeriesNoteVersion(seriesId, game, versionId, label);
    setHistory((current) => ({
      ...current,
      [game]: (current[game] ?? []).map((version) => (version.id === updated.id ? updated : version)),
    }));
  }

  const anyDirty = Object.keys(drafts).some((game) => dirty(Number(game)));

  return {
    loaded: loadedFor === seriesId,
    value,
    dirty,
    anyDirty,
    savedText: (game: number) => saved[game] ?? "",
    status: (game: number) => status[game] ?? "idle",
    history: (game: number) => history[game] ?? null,
    loadHistory,
    change,
    save,
    labelVersion,
  };
}
