"use client";

import { useEffect, useState } from "react";

import { api, type ScenarioStyle, type ScoutingTeamOption, type SeriesGridTeams, type SeriesSetup, type SeriesSetupCreate } from "@/services/api";

import { matchGridTeam } from "../../series-planner/planner-state";
import { STYLE_OPTIONS } from "../setup-state";
import { BUTTON_GOLD, BUTTON_OUTLINE, FIELD, LABEL } from "../theme";

type SeriesSettingsFormProps = {
  initial: SeriesSetup | null;
  submitting: boolean;
  onSubmit: (values: Required<SeriesSetupCreate>, gridTeams: SeriesGridTeams) => void;
  onCancel?: () => void;
};

/** A side's team: a GRID team from the list, or the saved name when it matches none. */
type TeamChoice = { name: string; gridId: string | null };

const CURRENT = "__current__";

function teamLabel(team: ScoutingTeamOption): string {
  return team.name ?? team.team_id;
}

/** The team to show for a side: its saved GRID id, a team with the same name, or the saved name itself. */
function initialChoice(name: string, gridId: string | null, teams: ScoutingTeamOption[]): TeamChoice {
  const byId = gridId ? teams.find((team) => team.team_id === gridId) : undefined;
  const match = byId ?? (name ? matchGridTeam(name, teams) : undefined);
  return match ? { name: match.name ?? name, gridId: match.team_id } : { name, gridId: null };
}

function TeamField({
  id,
  label,
  teams,
  value,
  otherGridId,
  onChange,
}: {
  id: string;
  label: string;
  /** null: the list could not load, so the name is typed. */
  teams: ScoutingTeamOption[] | null;
  value: TeamChoice;
  otherGridId: string | null;
  onChange: (choice: TeamChoice) => void;
}) {
  if (teams === null) {
    return (
      <>
        <label className={`${LABEL} mb-1.5 block`} htmlFor={id}>{label}</label>
        <input
          className={FIELD}
          id={id}
          maxLength={40}
          onChange={(event) => onChange({ name: event.target.value, gridId: null })}
          placeholder="Team name"
          value={value.name}
        />
        <p className="mt-1 text-[11px] text-[#A09B8C]">The team list could not load, so type the name.</p>
      </>
    );
  }
  return (
    <>
      <label className={`${LABEL} mb-1.5 block`} htmlFor={id}>{label}</label>
      <select
        className={FIELD}
        id={id}
        onChange={(event) => {
          const team = teams.find((item) => item.team_id === event.target.value);
          if (team) onChange({ name: teamLabel(team), gridId: team.team_id });
        }}
        value={value.gridId ?? (value.name ? CURRENT : "")}
      >
        {!value.gridId ? (
          <option disabled={!value.name} value={value.name ? CURRENT : ""}>
            {value.name ? `${value.name} (current name)` : "Choose a team…"}
          </option>
        ) : null}
        {teams.map((team) => (
          <option disabled={team.team_id === otherGridId} key={team.team_id} value={team.team_id}>
            {teamLabel(team)}
          </option>
        ))}
      </select>
    </>
  );
}

export default function SeriesSettingsForm({ initial, submitting, onSubmit, onCancel }: SeriesSettingsFormProps) {
  const [teams, setTeams] = useState<ScoutingTeamOption[] | null | undefined>(undefined);
  const [teamA, setTeamA] = useState<TeamChoice>({ name: initial?.blue_team ?? "", gridId: initial?.team_a_grid_id ?? null });
  const [teamB, setTeamB] = useState<TeamChoice>({ name: initial?.red_team ?? "", gridId: initial?.team_b_grid_id ?? null });
  const [bestOf, setBestOf] = useState<3 | 5>(initial?.best_of ?? 3);
  const [fearless, setFearless] = useState(initial?.fearless ?? true);
  const [styleA, setStyleA] = useState<ScenarioStyle>(initial?.team_a_style ?? "balanced");
  const [styleB, setStyleB] = useState<ScenarioStyle>(initial?.team_b_style ?? "balanced");
  const [localError, setLocalError] = useState<string | null>(null);

  // Same team list as the Scout Report; Cloud9 is preselected for a new series.
  useEffect(() => {
    let cancelled = false;
    api
      .getScoutingTeams()
      .then((response) => {
        if (cancelled) return;
        const list = [...response.teams].sort((a, b) => teamLabel(a).localeCompare(teamLabel(b)));
        if (!list.length) {
          setTeams(null);
          return;
        }
        setTeams(list);
        setTeamA((current) => {
          const choice = initialChoice(current.name, current.gridId, list);
          if (choice.gridId || initial) return choice;
          const cloud9 = list.find((team) => /cloud\s*9/i.test(team.name ?? ""));
          return cloud9 ? { name: teamLabel(cloud9), gridId: cloud9.team_id } : choice;
        });
        setTeamB((current) => initialChoice(current.name, current.gridId, list));
      })
      .catch(() => {
        if (!cancelled) setTeams(null);
      });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  const sideClass = "rounded-md border bg-[#010A13]/60 p-4";
  const legendClass = "px-1 font-display text-[11px] font-bold uppercase tracking-[1.6px]";

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const a = teamA.name.trim();
        const b = teamB.name.trim();
        if (!a || !b) {
          setLocalError("Choose a team for both sides.");
          return;
        }
        if (a.toLocaleLowerCase() === b.toLocaleLowerCase() || (teamA.gridId && teamA.gridId === teamB.gridId)) {
          setLocalError("Pick two different teams.");
          return;
        }
        setLocalError(null);
        onSubmit(
          { blue_team: a, red_team: b, best_of: bestOf, fearless, team_a_style: styleA, team_b_style: styleB },
          { team_a_grid_id: teamA.gridId, team_b_grid_id: teamB.gridId },
        );
      }}
    >
      {teams === undefined ? <p className="text-xs text-[#A09B8C]">Loading teams…</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <fieldset className={`${sideClass} border-sky-400/40`}>
          <legend className={`${legendClass} text-sky-300`}>Team A · blue side</legend>
          <TeamField id="team-a-name" label="Team" onChange={setTeamA} otherGridId={teamB.gridId} teams={teams ?? (teams === null ? null : [])} value={teamA} />
          <label className={`${LABEL} mb-1.5 mt-3 block`} htmlFor="team-a-style">Scenario style</label>
          <select className={FIELD} id="team-a-style" onChange={(event) => setStyleA(event.target.value as ScenarioStyle)} value={styleA}>
            {STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </fieldset>

        <fieldset className={`${sideClass} border-rose-400/40`}>
          <legend className={`${legendClass} text-rose-300`}>Team B · red side</legend>
          <TeamField id="team-b-name" label="Team" onChange={setTeamB} otherGridId={teamA.gridId} teams={teams ?? (teams === null ? null : [])} value={teamB} />
          <label className={`${LABEL} mb-1.5 mt-3 block`} htmlFor="team-b-style">Scenario style</label>
          <select className={FIELD} id="team-b-style" onChange={(event) => setStyleB(event.target.value as ScenarioStyle)} value={styleB}>
            {STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </fieldset>
      </div>

      <div className="flex flex-wrap items-end gap-6">
        <fieldset>
          <legend className={`${LABEL} mb-1.5`}>Format</legend>
          <div className="flex overflow-hidden rounded-sm border border-[#785A28]">
            {([3, 5] as const).map((value) => (
              <label
                className={`cursor-pointer px-4 py-2 text-sm font-semibold transition ${
                  bestOf === value ? "bg-[#C8AA6E] text-[#1a1405]" : "bg-[#010A13] text-[#A09B8C] hover:text-[#F0E6D2]"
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
          <span className={`${LABEL} mb-1.5 block`} id="fearless-label">Fearless draft</span>
          <button
            aria-checked={fearless}
            aria-labelledby="fearless-label"
            className={`relative h-9 w-16 rounded-full border transition ${
              fearless ? "border-[#C8AA6E] bg-[#785A28]/50" : "border-[#785A28] bg-[#010A13]"
            }`}
            onClick={() => setFearless((value) => !value)}
            role="switch"
            type="button"
          >
            <span
              className={`absolute top-1 h-6 w-6 rounded-full transition-all ${
                fearless ? "left-8 bg-[#C8AA6E]" : "left-1 bg-[#5B5A56]"
              }`}
            />
          </button>
          <span className="ml-2 align-top text-xs leading-9 text-[#A09B8C]">{fearless ? "On" : "Off"}</span>
        </div>

        <div className="ml-auto flex gap-2">
          {onCancel ? (
            <button
              className={BUTTON_OUTLINE}
              onClick={onCancel}
              type="button"
            >
              Cancel
            </button>
          ) : null}
          <button
            className={BUTTON_GOLD}
            disabled={submitting || teams === undefined}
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
