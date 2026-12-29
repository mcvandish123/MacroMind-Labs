"use client";

import { useState } from "react";

import type { GameType, MapLayout, SeriesSetup, TeamId } from "@/services/api";

import { GAME_TYPE_OPTIONS, TEAM_COLORS, teamName } from "../setup-state";
import { applyStrategy, type ExecutionStrategy, STRATEGIES } from "../strategies";
import { BUTTON_TEAL, HEADING, PANEL } from "../theme";
import { MapPreview } from "./ScenariosModal";

type StrategyPanelProps = {
  series: SeriesSetup;
  layout: MapLayout | null;
  /** The open scenario's game phase; its strats are listed first and selected by default. */
  gameType: GameType;
  disabled: boolean;
  onApply: (strategy: ExecutionStrategy, team: TeamId, copyToNotes: boolean) => void;
};

/** Phases in list order: the scenario's phase first. */
function phaseOrder(current: GameType): GameType[] {
  const all = GAME_TYPE_OPTIONS.map((option) => option.value);
  return [current, ...all.filter((phase) => phase !== current)];
}

const phaseLabel = (phase: GameType) => GAME_TYPE_OPTIONS.find((option) => option.value === phase)?.label ?? phase;

export default function StrategyPanel({ series, layout, gameType, disabled, onApply }: StrategyPanelProps) {
  const [team, setTeam] = useState<TeamId>("team_a");
  const [copyToNotes, setCopyToNotes] = useState(true);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const phases = phaseOrder(gameType);
  const selected =
    STRATEGIES.find((strategy) => strategy.id === pickedId) ??
    STRATEGIES.find((strategy) => strategy.phase === gameType) ??
    STRATEGIES[0];

  return (
    <section aria-labelledby="strats-title" className={`${PANEL} mt-5 overflow-hidden`}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#785A28]/60 px-4 py-3">
        <h3 className={HEADING} id="strats-title">Execution strats</h3>
        <p className="text-[11px] text-[#A09B8C]">Places one team&apos;s champions, arrows and wards. Adjust them on the map afterwards.</p>
      </header>

      <div className="grid md:grid-cols-[200px_minmax(0,1fr)]">
        {/* Strat list, grouped by phase */}
        <nav aria-label="Strats" className="border-b border-[#785A28]/60 bg-[#010A13]/60 py-2 md:border-b-0 md:border-r">
          {phases.map((phase) => (
            <div className="py-1" key={phase}>
              <p className="flex items-center gap-2 px-4 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[1.6px] text-[#A09B8C]">
                {phaseLabel(phase)}
                {phase === gameType ? <span className="normal-case tracking-normal text-[#0AC8B9]">this scenario</span> : null}
              </p>
              <ul>
                {STRATEGIES.filter((strategy) => strategy.phase === phase).map((strategy) => {
                  const active = strategy.id === selected.id;
                  return (
                    <li key={strategy.id}>
                      <button
                        aria-current={active ? "true" : undefined}
                        className={`w-full border-l-2 px-4 py-1.5 text-left text-xs transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#C8AA6E] ${
                          active
                            ? "border-[#C8AA6E] bg-[#785A28]/30 font-semibold text-[#F0E6D2]"
                            : "border-transparent text-[#A09B8C] hover:bg-[#785A28]/15 hover:text-[#F0E6D2]"
                        }`}
                        onClick={() => setPickedId(strategy.id)}
                        type="button"
                      >
                        {strategy.name}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Selected strat */}
        <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_170px]">
          <div className="min-w-0">
            <p className="font-display text-base font-bold text-[#F0E6D2]">{selected.name}</p>
            <p className="mt-1 text-xs leading-5 text-[#A09B8C]">{selected.summary}</p>
            <ol className="mt-3 space-y-2">
              {selected.steps.map((step, index) => (
                <li className="flex gap-3 text-xs leading-5 text-[#F0E6D2]/90" key={step}>
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-[#785A28] font-display text-[10px] font-bold text-[#C8AA6E]">
                    {index + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <figure>
            <div className="overflow-hidden rounded-sm border border-[#785A28]/60">
              <MapPreview
                elements={applyStrategy([], selected, team)}
                label={`Where ${selected.name} puts ${teamName(series, team)}`}
                layout={layout}
                series={series}
              />
            </div>
            <figcaption className="mt-1 text-center text-[10px] text-[#A09B8C]">Preview for {teamName(series, team)}</figcaption>
          </figure>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#785A28]/60 pt-3 lg:col-span-2">
            <div aria-label="Apply for" className="flex overflow-hidden rounded-sm border border-[#785A28]" role="group">
              {(["team_a", "team_b"] as TeamId[]).map((option) => (
                <button
                  aria-pressed={team === option}
                  className={`px-3 py-1.5 text-xs font-semibold transition ${
                    team === option ? "bg-[#785A28]/60 text-[#F0E6D2]" : "bg-[#010A13] text-[#A09B8C] hover:text-[#F0E6D2]"
                  }`}
                  key={option}
                  onClick={() => setTeam(option)}
                  type="button"
                >
                  <span className={team === option ? TEAM_COLORS[option].text : ""}>{teamName(series, option)}</span>
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-[#A09B8C]">
              <input checked={copyToNotes} className="accent-[#C8AA6E]" onChange={(event) => setCopyToNotes(event.target.checked)} type="checkbox" />
              Add steps to notes
            </label>
            <button
              className={`${BUTTON_TEAL} ml-auto`}
              disabled={disabled}
              onClick={() => onApply(selected, team, copyToNotes)}
              title={`Replaces ${teamName(series, team)}'s champions and wards.`}
              type="button"
            >
              Apply strat
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
