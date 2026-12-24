"use client";

import { useState } from "react";

import type { GameType, SeriesSetup, TeamId } from "@/services/api";

import { GAME_TYPE_OPTIONS, TEAM_COLORS, teamName } from "../setup-state";
import { type ExecutionStrategy, STRATEGIES } from "../strategies";

type StrategyPanelProps = {
  series: SeriesSetup;
  /** The open scenario's game phase; strats for it are listed first. */
  gameType: GameType;
  disabled: boolean;
  onApply: (strategy: ExecutionStrategy, team: TeamId, copyToNotes: boolean) => void;
};

const phaseLabel = (phase: GameType) => GAME_TYPE_OPTIONS.find((option) => option.value === phase)?.label ?? phase;

export default function StrategyPanel({ series, gameType, disabled, onApply }: StrategyPanelProps) {
  const [team, setTeam] = useState<TeamId>("team_a");
  const [copyToNotes, setCopyToNotes] = useState(true);
  const ordered = [...STRATEGIES].sort((a, b) => Number(b.phase === gameType) - Number(a.phase === gameType));

  return (
    <section aria-labelledby="strats-title" className="mt-4 rounded-lg border border-slate-700/70 bg-[#071122] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-xs font-bold uppercase tracking-[0.18em] text-amber-100" id="strats-title">
            Execution strats
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Places one team&apos;s champions, arrows and wards for a common play. Adjust them on the map afterwards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-500">For</span>
          {(["team_a", "team_b"] as TeamId[]).map((option) => (
            <button
              aria-pressed={team === option}
              className={`rounded-full border px-3 py-1 font-semibold transition ${
                team === option ? "border-amber-300 bg-amber-300/15" : "border-slate-700 hover:border-slate-500"
              }`}
              key={option}
              onClick={() => setTeam(option)}
              type="button"
            >
              <span className={TEAM_COLORS[option].text}>{teamName(series, option)}</span>
            </button>
          ))}
          <label className="ml-1 flex items-center gap-1.5 text-slate-400">
            <input checked={copyToNotes} className="accent-teal-400" onChange={(event) => setCopyToNotes(event.target.checked)} type="checkbox" />
            Add steps to notes
          </label>
        </div>
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {ordered.map((strategy) => (
          <li className="flex flex-col rounded-md border border-slate-800 bg-[#0a1528] p-3" key={strategy.id}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-slate-100">{strategy.name}</p>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                  strategy.phase === gameType ? "bg-teal-400/15 text-teal-200" : "bg-slate-800 text-slate-400"
                }`}
              >
                {phaseLabel(strategy.phase)}
              </span>
            </div>
            <p className="mt-1 flex-1 text-[11px] leading-4 text-slate-400">{strategy.summary}</p>
            <button
              className="mt-2 self-start rounded border border-teal-400/50 px-2.5 py-1 text-[11px] font-semibold text-teal-100 transition hover:bg-teal-400/10 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={disabled}
              onClick={() => onApply(strategy, team, copyToNotes)}
              title={disabled ? "Open a scenario first." : `Replaces ${teamName(series, team)}'s champions and wards.`}
              type="button"
            >
              Apply for {teamName(series, team)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
