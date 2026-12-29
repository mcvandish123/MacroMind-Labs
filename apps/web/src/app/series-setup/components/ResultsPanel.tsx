"use client";

import type { ReactNode } from "react";

import type { ScenarioRunResult, SeriesSetup, TeamId } from "@/services/api";

import { styleLabel, TEAM_COLORS, teamName } from "../setup-state";
import { HEADING, INSET, PANEL } from "../theme";

type ResultsPanelProps = {
  series: SeriesSetup;
  result: ScenarioRunResult | null;
  /** Tick reached by the playback, or null when not playing. */
  playbackTick: number | null;
  /** Shown above the outcome, e.g. which timeline step was run. */
  caption?: string | null;
  /** The notes panel, shown under the results. */
  children?: ReactNode;
};

const panelHeading = HEADING;

export default function ResultsPanel({ series, result, playbackTick, caption, children }: ResultsPanelProps) {
  const visibleEvents = result
    ? result.events.filter((event) => playbackTick === null || event.tick <= playbackTick)
    : [];
  const finished = playbackTick === null;

  return (
    <aside className={`${PANEL} flex h-full flex-col gap-5 p-5`}>
      <section>
        <h2 className={panelHeading}>Scenario results</h2>
        {caption ? <p className="mt-1 text-[11px] text-[#0AC8B9]">{caption}</p> : null}
        <div aria-live="polite" className={`${INSET} mt-3 border-l-2 border-l-[#0AC8B9] p-4`}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-[#0AC8B9]">Outcome</p>
          {!result ? (
            <>
              <p className="mt-2 text-base text-[#F0E6D2]">No result yet</p>
              <p className="mt-1 text-[11px] text-[#A09B8C]">No simulation data has been generated.</p>
            </>
          ) : !finished ? (
            <>
              <p className="mt-2 text-base text-[#F0E6D2]">Running… tick {playbackTick} / {result.duration_ticks}</p>
              <p className="mt-1 text-[11px] text-[#A09B8C]">Icons are following the plan.</p>
            </>
          ) : (
            <>
              <p className="mt-2 text-base font-semibold text-[#F0E6D2]">{result.headline}</p>
              <p className="mt-1 text-xs text-[#F0E6D2]/85">{result.summary}</p>
              {result.outcome !== "no_action" ? (
                <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  {(["team_a", "team_b"] as TeamId[]).map((team) => {
                    const score = result[team];
                    return (
                      <div className="rounded-sm border border-[#785A28]/50 bg-[#091428] p-2" key={team}>
                        <dt className={`font-semibold ${TEAM_COLORS[team].text}`}>{teamName(series, team)}</dt>
                        <dd className="text-[#F0E6D2]">
                          {score.points} pts · {score.kills} elim
                          {score.objectives.length ? ` · ${score.objectives.join(", ")}` : ""}
                        </dd>
                        <dd className="text-[#A09B8C]">{styleLabel(result[`${team}_style`])}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : null}
              {result.used_unsaved_elements ? (
                <p className="mt-2 text-[11px] text-[#C8AA6E]">Preview of unsaved changes; save the scenario to keep this result.</p>
              ) : null}
              {result.truncated ? (
                <p className="mt-1 text-[11px] text-[#C8AA6E]">Paths were too long; the run stopped early.</p>
              ) : null}
            </>
          )}
        </div>

        {visibleEvents.length ? (
          <ol className="mt-3 max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px] text-[#F0E6D2]/85">
            {visibleEvents.map((event, index) => (
              <li className="flex gap-2" key={`${event.tick}-${index}`}>
                <span className="w-10 shrink-0 font-mono text-[#A09B8C]">t{event.tick}</span>
                <span className={event.winner ? TEAM_COLORS[event.winner].text : "text-[#F0E6D2]/85"}>{event.description}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {result && finished ? <p className="mt-2 text-[10px] leading-4 text-[#A09B8C]">{result.disclaimer}</p> : null}
      </section>

      {children}
    </aside>
  );
}
