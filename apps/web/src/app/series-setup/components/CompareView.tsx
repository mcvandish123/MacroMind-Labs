"use client";

import { useRef, useState } from "react";

import type { MapLayout, MapScenario, SeriesSetup, TeamId } from "@/services/api";

import { GAME_TYPE_OPTIONS, TEAM_COLORS, teamName } from "../setup-state";
import MapEditor, { DEFAULT_VIEW } from "./MapEditor";

const NO_TOOL = { kind: "move" } as const;

function Side({ series, layout, scenario }: { series: SeriesSetup; layout: MapLayout | null; scenario: MapScenario }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const count = (kind: string, team?: TeamId) =>
    scenario.elements.filter((element) => element.kind === kind && (team === undefined || element.team === team)).length;
  const result = scenario.last_result;
  return (
    <div className="min-w-0">
      <MapEditor
        editable={false}
        elements={scenario.elements}
        events={[]}
        frame={null}
        label={`Map of ${scenario.name}`}
        layout={layout}
        onChange={() => undefined}
        onSelect={() => undefined}
        onViewChange={() => undefined}
        selectedId={null}
        series={series}
        svgRef={svgRef}
        tool={NO_TOOL}
        view={DEFAULT_VIEW}
      />
      <dl className="mt-2 space-y-1 text-[11px] text-slate-300">
        <div>
          <dt className="inline text-slate-500">Phase: </dt>
          <dd className="inline">{GAME_TYPE_OPTIONS.find((option) => option.value === scenario.game_type)?.label}</dd>
          {scenario.steps?.length ? <dd className="inline text-slate-400"> · {scenario.steps.length} timeline steps</dd> : null}
        </div>
        {(["team_a", "team_b"] as TeamId[]).map((team) => (
          <div key={team}>
            <dt className={`inline font-semibold ${TEAM_COLORS[team].text}`}>{teamName(series, team)}: </dt>
            <dd className="inline">
              {count("champion", team)} champions · {count("ward", team)} wards
              {result ? ` · ${result[team].points} pts, ${result[team].kills} elim${result[team].objectives.length ? `, ${result[team].objectives.join(", ")}` : ""}` : ""}
            </dd>
          </div>
        ))}
        <div>
          <dt className="inline text-slate-500">Last run: </dt>
          <dd className="inline font-semibold text-white">{result ? result.headline : "Not run yet"}</dd>
        </div>
        {scenario.notes.trim() ? (
          <div>
            <dt className="text-slate-500">Notes</dt>
            <dd className="line-clamp-4 whitespace-pre-line text-slate-400">{scenario.notes}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export default function CompareView({
  series,
  layout,
  scenarios,
  initialLeftId,
  onClose,
}: {
  series: SeriesSetup;
  layout: MapLayout | null;
  /** Saved scenarios (unsaved edits are not compared). */
  scenarios: MapScenario[];
  initialLeftId: number | null;
  onClose: () => void;
}) {
  const [leftId, setLeftId] = useState(initialLeftId ?? scenarios[0]?.id ?? null);
  const [rightId, setRightId] = useState(scenarios.find((scenario) => scenario.id !== leftId)?.id ?? null);
  const left = scenarios.find((scenario) => scenario.id === leftId) ?? null;
  const right = scenarios.find((scenario) => scenario.id === rightId) ?? null;

  const picker = (value: number | null, onChange: (id: number) => void, label: string) => (
    <select
      aria-label={label}
      className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-1.5 text-xs text-slate-100 focus:border-amber-300 focus:outline-none"
      onChange={(event) => onChange(Number(event.target.value))}
      value={value ?? ""}
    >
      {scenarios.map((scenario) => (
        <option key={scenario.id} value={scenario.id}>
          {scenario.name}
        </option>
      ))}
    </select>
  );

  return (
    <section className="mt-4 rounded-xl border border-teal-300/30 bg-[#0a1528] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-sm font-bold uppercase tracking-[0.18em] text-teal-100">Compare scenarios</h2>
        <button className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:border-slate-400" onClick={onClose} type="button">
          Back to editor
        </button>
      </div>
      {scenarios.length < 2 ? (
        <p className="text-xs text-slate-400">Save at least two scenarios to compare them.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            {picker(leftId, setLeftId, "Left scenario")}
            {left ? <Side layout={layout} scenario={left} series={series} /> : null}
          </div>
          <div className="space-y-2">
            {picker(rightId, setRightId, "Right scenario")}
            {right ? <Side layout={layout} scenario={right} series={series} /> : null}
          </div>
        </div>
      )}
      <p className="mt-3 text-[10px] text-slate-500">Shows each scenario as last saved, with its last stored run.</p>
    </section>
  );
}
