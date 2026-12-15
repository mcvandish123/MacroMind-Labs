"use client";

import { useState } from "react";

import type { ScenarioStyle, SeriesSetup, SeriesSetupCreate } from "@/services/api";

import { STYLE_OPTIONS } from "../setup-state";

type SeriesSettingsFormProps = {
  initial: SeriesSetup | null;
  submitting: boolean;
  onSubmit: (values: Required<SeriesSetupCreate>) => void;
  onCancel?: () => void;
};

const inputClass =
  "w-full rounded-md border border-slate-600 bg-[#050d19] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-amber-300 focus:ring-2 focus:ring-amber-300/20";
const labelClass = "mb-1 block text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-400";

export default function SeriesSettingsForm({ initial, submitting, onSubmit, onCancel }: SeriesSettingsFormProps) {
  const [teamA, setTeamA] = useState(initial?.blue_team ?? "");
  const [teamB, setTeamB] = useState(initial?.red_team ?? "");
  const [bestOf, setBestOf] = useState<3 | 5>(initial?.best_of ?? 3);
  const [fearless, setFearless] = useState(initial?.fearless ?? true);
  const [styleA, setStyleA] = useState<ScenarioStyle>(initial?.team_a_style ?? "balanced");
  const [styleB, setStyleB] = useState<ScenarioStyle>(initial?.team_b_style ?? "balanced");
  const [localError, setLocalError] = useState<string | null>(null);

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const a = teamA.trim();
        const b = teamB.trim();
        if (!a || !b) {
          setLocalError("Enter a name for both teams.");
          return;
        }
        if (a.toLocaleLowerCase() === b.toLocaleLowerCase()) {
          setLocalError("Team A and Team B need different names.");
          return;
        }
        setLocalError(null);
        onSubmit({
          blue_team: a,
          red_team: b,
          best_of: bestOf,
          fearless,
          team_a_style: styleA,
          team_b_style: styleB,
        });
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <fieldset className="rounded-lg border border-sky-400/30 bg-sky-950/20 p-4">
          <legend className="px-1 text-[10px] font-bold uppercase tracking-[0.3em] text-sky-300">Team A · blue side</legend>
          <label className={labelClass} htmlFor="team-a-name">Team name</label>
          <input
            className={inputClass}
            id="team-a-name"
            maxLength={40}
            onChange={(event) => setTeamA(event.target.value)}
            placeholder="e.g. Home team"
            value={teamA}
          />
          <label className={`${labelClass} mt-3`} htmlFor="team-a-style">Scenario style</label>
          <select
            className={inputClass}
            id="team-a-style"
            onChange={(event) => setStyleA(event.target.value as ScenarioStyle)}
            value={styleA}
          >
            {STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </fieldset>

        <fieldset className="rounded-lg border border-rose-400/30 bg-rose-950/20 p-4">
          <legend className="px-1 text-[10px] font-bold uppercase tracking-[0.3em] text-rose-300">Team B · red side</legend>
          <label className={labelClass} htmlFor="team-b-name">Team name</label>
          <input
            className={inputClass}
            id="team-b-name"
            maxLength={40}
            onChange={(event) => setTeamB(event.target.value)}
            placeholder="e.g. Opponent"
            value={teamB}
          />
          <label className={`${labelClass} mt-3`} htmlFor="team-b-style">Scenario style</label>
          <select
            className={inputClass}
            id="team-b-style"
            onChange={(event) => setStyleB(event.target.value as ScenarioStyle)}
            value={styleB}
          >
            {STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </fieldset>
      </div>

      <div className="flex flex-wrap items-end gap-6">
        <fieldset>
          <legend className={labelClass}>Format</legend>
          <div className="flex overflow-hidden rounded-md border border-slate-600">
            {([3, 5] as const).map((value) => (
              <label
                className={`cursor-pointer px-4 py-2 text-sm font-semibold transition ${
                  bestOf === value ? "bg-amber-300 text-[#1a1405]" : "bg-[#050d19] text-slate-300 hover:bg-slate-800"
                }`}
                key={value}
              >
                <input
                  checked={bestOf === value}
                  className="sr-only"
                  name="best-of"
                  onChange={() => setBestOf(value)}
                  type="radio"
                  value={value}
                />
                Best of {value}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <span className={labelClass} id="fearless-label">Fearless draft</span>
          <button
            aria-checked={fearless}
            aria-labelledby="fearless-label"
            className={`relative h-9 w-16 rounded-full border transition ${
              fearless ? "border-amber-300 bg-amber-300/30" : "border-slate-600 bg-[#050d19]"
            }`}
            onClick={() => setFearless((value) => !value)}
            role="switch"
            type="button"
          >
            <span
              className={`absolute top-1 h-6 w-6 rounded-full transition-all ${
                fearless ? "left-8 bg-amber-300" : "left-1 bg-slate-500"
              }`}
            />
          </button>
          <span className="ml-2 align-top text-xs leading-9 text-slate-400">{fearless ? "On" : "Off"}</span>
        </div>

        <div className="ml-auto flex gap-2">
          {onCancel ? (
            <button
              className="rounded-md border border-slate-600 px-4 py-2 text-sm text-slate-300 transition hover:border-slate-400 hover:text-white"
              onClick={onCancel}
              type="button"
            >
              Cancel
            </button>
          ) : null}
          <button
            className="rounded-md bg-amber-300 px-5 py-2 text-sm font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-amber-200 disabled:cursor-wait disabled:opacity-60"
            disabled={submitting}
            type="submit"
          >
            {submitting ? "Saving…" : initial ? "Save settings" : "Create series"}
          </button>
        </div>
      </div>

      {localError ? (
        <p className="rounded border border-rose-400/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200" role="alert">
          {localError}
        </p>
      ) : null}
    </form>
  );
}
