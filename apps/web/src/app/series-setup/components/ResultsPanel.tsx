"use client";

import type { ScenarioRunResult, SeriesSetup, TeamId } from "@/services/api";

import { styleLabel, TEAM_COLORS, teamName } from "../setup-state";

type ResultsPanelProps = {
  series: SeriesSetup;
  result: ScenarioRunResult | null;
  /** Tick reached by the playback, or null when not playing. */
  playbackTick: number | null;
  notes: string;
  notesDisabled: boolean;
  notesStatus: "idle" | "saving" | "saved" | "error";
  onNotesChange: (notes: string) => void;
  onSaveNotes: () => void;
};

const panelHeading = "font-display text-sm font-bold uppercase tracking-[0.18em] text-amber-100";

export default function ResultsPanel({
  series,
  result,
  playbackTick,
  notes,
  notesDisabled,
  notesStatus,
  onNotesChange,
  onSaveNotes,
}: ResultsPanelProps) {
  const visibleEvents = result
    ? result.events.filter((event) => playbackTick === null || event.tick <= playbackTick)
    : [];
  const finished = playbackTick === null;

  return (
    <aside className="flex h-full flex-col gap-5 rounded-xl border border-amber-200/30 bg-[#0a1528] p-5">
      <section>
        <h2 className={panelHeading}>Scenario results</h2>
        <div aria-live="polite" className="mt-3 rounded-lg bg-[#1b2a6b] p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-indigo-200/80">Outcome</p>
          {!result ? (
            <>
              <p className="mt-2 text-base text-white">No result yet</p>
              <p className="mt-1 text-[11px] text-indigo-200/70">No simulation data has been generated.</p>
            </>
          ) : !finished ? (
            <>
              <p className="mt-2 text-base text-white">Running… tick {playbackTick} / {result.duration_ticks}</p>
              <p className="mt-1 text-[11px] text-indigo-200/70">Icons are following the plan.</p>
            </>
          ) : (
            <>
              <p className="mt-2 text-base font-semibold text-white">{result.headline}</p>
              <p className="mt-1 text-xs text-indigo-100/90">{result.summary}</p>
              {result.outcome !== "no_action" ? (
                <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  {(["team_a", "team_b"] as TeamId[]).map((team) => {
                    const score = result[team];
                    return (
                      <div className="rounded bg-black/20 p-2" key={team}>
                        <dt className={`font-semibold ${TEAM_COLORS[team].text}`}>{teamName(series, team)}</dt>
                        <dd className="text-slate-200">
                          {score.points} pts · {score.kills} elim
                          {score.objectives.length ? ` · ${score.objectives.join(", ")}` : ""}
                        </dd>
                        <dd className="text-slate-400">{styleLabel(result[`${team}_style`])}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : null}
              {result.used_unsaved_elements ? (
                <p className="mt-2 text-[11px] text-amber-200">Preview of unsaved changes; save the scenario to keep this result.</p>
              ) : null}
              {result.truncated ? (
                <p className="mt-1 text-[11px] text-amber-200">Paths were too long; the run stopped early.</p>
              ) : null}
            </>
          )}
        </div>

        {visibleEvents.length ? (
          <ol className="mt-3 max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px] text-slate-300">
            {visibleEvents.map((event, index) => (
              <li className="flex gap-2" key={`${event.tick}-${index}`}>
                <span className="w-10 shrink-0 font-mono text-slate-500">t{event.tick}</span>
                <span className={event.winner ? TEAM_COLORS[event.winner].text : "text-slate-300"}>{event.description}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {result && finished ? <p className="mt-2 text-[10px] leading-4 text-slate-500">{result.disclaimer}</p> : null}
      </section>

      <section className="flex flex-1 flex-col">
        <div className="flex items-center justify-between">
          <h2 className={panelHeading}>
            <label htmlFor="coach-notes">Coach notes</label>
          </h2>
          <span className="text-[10px] text-slate-500" role="status">
            {notesStatus === "saving" ? "Saving…" : notesStatus === "saved" ? "Saved" : notesStatus === "error" ? "Not saved" : ""}
          </span>
        </div>
        <textarea
          className="mt-3 min-h-64 flex-1 resize-none rounded-md bg-[#ece3cf] p-3 text-sm text-slate-900 outline-none placeholder:text-slate-600 focus:ring-2 focus:ring-amber-300 disabled:opacity-60"
          disabled={notesDisabled}
          id="coach-notes"
          maxLength={5000}
          onBlur={onSaveNotes}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder={notesDisabled ? "Select a scenario to write notes." : "Add observations, timing windows and adjustments for the next run…"}
          value={notes}
        />
        <p className="mt-1 text-right text-[10px] text-slate-500">Notes save when you leave the box.</p>
      </section>
    </aside>
  );
}
