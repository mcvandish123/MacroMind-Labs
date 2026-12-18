"use client";

import { useEffect, useState } from "react";

import {
  readScoutingSummaries,
  updateScoutingSummaryNotes,
  type StoredScoutingSummary,
} from "./summary-store";

function confidenceLabel(tier: StoredScoutingSummary["confidence"]["tier"]): string {
  return tier === "insufficient_data" ? "Insufficient data" : `${tier[0].toUpperCase()}${tier.slice(1)} sample`;
}

function summaryError(error: unknown): string {
  return error instanceof Error ? error.message : "Saved Scout Report summaries are unavailable.";
}

export default function GameSummaryPanel() {
  const [summaries, setSummaries] = useState<StoredScoutingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setSummaries(readScoutingSummaries());
      } catch (error) {
        setStorageError(summaryError(error));
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function changeNotes(summary: StoredScoutingSummary, notes: string) {
    setSummaries((previous) =>
      previous.map((item) =>
        item.series_id === summary.series_id && item.game_number === summary.game_number
          ? { ...item, notes }
          : item,
      ),
    );
    try {
      setSummaries(
        updateScoutingSummaryNotes(summary.series_id, summary.game_number, notes),
      );
      setStorageError(null);
    } catch (error) {
      setStorageError(summaryError(error));
    }
  }

  return (
    <aside
      aria-labelledby="summaries-title"
      className="rounded-lg border border-[#c8aa6e] bg-[#091428]/95 p-5 sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-[#f0dfb8]" id="summaries-title">
            Game summaries
          </h2>
          <p className="mt-1 text-xs text-slate-500">Official completions only · What-If drafts are excluded</p>
        </div>
        <span className="rounded-full border border-slate-700 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">
          {summaries.length} saved
        </span>
      </header>

      <p className="mt-3 text-[11px] leading-5 text-slate-500">
        Summaries and coach notes are stored in this browser until shared persistence is available.
      </p>

      {loading ? <p className="mt-4 text-xs text-slate-300" role="status">Loading saved summaries…</p> : null}
      {storageError ? <p className="mt-4 text-xs text-rose-200" role="alert">{storageError}</p> : null}
      {!loading && !storageError && summaries.length === 0 ? (
        <p className="mt-4 rounded-md border border-slate-800 bg-[#06101f] p-4 text-xs leading-5 text-slate-400" role="status">
          No official completed games are saved in this browser yet. What-If drafts never create summaries.
        </p>
      ) : null}

      {summaries.length > 0 ? (
        <ol aria-label="Completed game summaries in chronological order" className="mt-4 space-y-3">
          {summaries.map((summary) => {
            const noteId = `summary-notes-${summary.series_id}-${summary.game_number}`;
            const seriesLabel = `${summary.team_names.team_a} versus ${summary.team_names.team_b}`;
            return (
              <li key={`${summary.series_id}-${summary.game_number}`}>
                <details className="group rounded-md border border-slate-800 bg-[#06101f]">
                  <summary className="cursor-pointer list-none rounded-md p-3 outline-none focus-visible:ring-2 focus-visible:ring-[#c8aa6e]">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-100">
                          Series {summary.series_id} · Game {summary.game_number}
                        </span>
                        <span className="mt-1 block break-words text-[11px] text-slate-400">
                          {summary.team_names.team_a} {summary.score.team_a}–{summary.score.team_b} {summary.team_names.team_b}
                        </span>
                      </span>
                      <span className="shrink-0 rounded border border-[#785a28]/70 px-2 py-1 text-[10px] text-[#e2c47d]">
                        {confidenceLabel(summary.confidence.tier)}
                      </span>
                    </span>
                    <span aria-hidden="true" className="mt-2 block text-[10px] text-slate-500 group-open:hidden">Expand summary</span>
                    <span aria-hidden="true" className="mt-2 hidden text-[10px] text-slate-500 group-open:block">Collapse summary</span>
                  </summary>
                  <div className="space-y-3 border-t border-slate-800 px-3 py-3">
                    <p className="text-xs text-slate-300">
                      Winner: {summary.team_names[summary.completed_game.winner]}
                    </p>
                    <p className="text-[11px] leading-5 text-slate-400">
                      Confidence: {confidenceLabel(summary.confidence.tier)} · {summary.confidence.sample_size} eligible historical games.
                      <span className="mt-1 block text-slate-500">{summary.confidence.methodology}</span>
                    </p>
                    <label className="block space-y-1.5 text-[11px] font-medium text-slate-300" htmlFor={noteId}>
                      Coach notes
                      <textarea
                        aria-label={`Coach notes for ${seriesLabel}, game ${summary.game_number}`}
                        className="min-h-24 w-full resize-y rounded border border-slate-700 bg-[#050d19] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30"
                        id={noteId}
                        maxLength={5000}
                        onChange={(event) => changeNotes(summary, event.target.value)}
                        placeholder="Add a coaching note for this game…"
                        value={summary.notes}
                      />
                    </label>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      ) : null}
    </aside>
  );
}
