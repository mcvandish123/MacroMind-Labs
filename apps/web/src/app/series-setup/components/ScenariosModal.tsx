"use client";

import { useRef } from "react";

import type { MapElement, MapLayout, MapScenario, SeriesSetup } from "@/services/api";

import PlannerDialog from "../../series-planner/components/PlannerDialog";
import { GAME_TYPE_OPTIONS } from "../setup-state";
import { BUTTON_DANGER, BUTTON_GOLD, BUTTON_OUTLINE } from "../theme";
import MapEditor, { DEFAULT_VIEW } from "./MapEditor";

const NO_TOOL = { kind: "move" } as const;

/** A small read-only map, e.g. a scenario as last saved or what a strat would place. */
export function MapPreview({
  series,
  layout,
  elements,
  label,
}: {
  series: SeriesSetup;
  layout: MapLayout | null;
  elements: MapElement[];
  label: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  return (
    <MapEditor
      editable={false}
      elements={elements}
      events={[]}
      frame={null}
      label={label}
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
  );
}

function edited(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function ScenariosModal({
  open,
  onClose,
  series,
  layout,
  scenarios,
  activeId,
  activeDirty,
  busy,
  onOpen,
  onCreate,
  onDuplicate,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  series: SeriesSetup;
  layout: MapLayout | null;
  scenarios: MapScenario[];
  activeId: number | null;
  /** The open scenario has unsaved changes (its preview shows the last save). */
  activeDirty: boolean;
  busy: boolean;
  onOpen: (scenario: MapScenario) => void;
  onCreate: () => void;
  onDuplicate: (scenario: MapScenario) => void;
  onDelete: (scenario: MapScenario) => void;
}) {
  return (
    <PlannerDialog className="max-w-5xl" onClose={onClose} open={open} title={`Scenarios (${scenarios.length})`} titleId="scenarios-modal-title">
      <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto px-5 pb-6 sm:px-8">
        <p className="mb-4 text-xs text-[#A09B8C]">Each map shows the scenario as last saved.</p>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {scenarios.map((scenario) => {
            const current = scenario.id === activeId;
            return (
              <li
                className={`flex flex-col rounded-md border bg-[#010A13] p-3 ${current ? "border-[#C8AA6E]" : "border-[#785A28]"}`}
                key={scenario.id}
              >
                <button
                  aria-label={`Open ${scenario.name}`}
                  className="block overflow-hidden rounded-sm border border-[#785A28]/60 transition hover:border-[#C8AA6E] focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
                  onClick={() => onOpen(scenario)}
                  type="button"
                >
                  <MapPreview elements={scenario.elements} label={`Preview of ${scenario.name}`} layout={layout} series={series} />
                </button>
                <div className="mt-3 flex items-start justify-between gap-2">
                  <p className="min-w-0 truncate font-display text-sm font-bold text-[#F0E6D2]" title={scenario.name}>
                    {scenario.name}
                  </p>
                  {current ? (
                    <span className="shrink-0 rounded-sm border border-[#C8AA6E] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#C8AA6E]">
                      Open
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] text-[#A09B8C]">
                  {GAME_TYPE_OPTIONS.find((option) => option.value === scenario.game_type)?.label}
                  {scenario.steps?.length ? ` · ${scenario.steps.length} timeline step${scenario.steps.length === 1 ? "" : "s"}` : ""}
                  {" · "}
                  {scenario.saved_at ? `edited ${edited(scenario.updated_at)}` : "not saved yet"}
                </p>
                <p className="mt-1 line-clamp-2 min-h-8 text-[11px] text-[#F0E6D2]/80">
                  {scenario.last_result ? scenario.last_result.headline : "Not run yet"}
                </p>
                {current && activeDirty ? <p className="mt-1 text-[11px] text-amber-200">Has unsaved changes</p> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={BUTTON_OUTLINE} disabled={busy || current} onClick={() => onOpen(scenario)} type="button">
                    {current ? "Opened" : "Open"}
                  </button>
                  <button className={BUTTON_OUTLINE} disabled={busy} onClick={() => onDuplicate(scenario)} type="button">
                    Duplicate
                  </button>
                  <button className={`${BUTTON_DANGER} ml-auto`} disabled={busy} onClick={() => onDelete(scenario)} type="button">
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
          <li>
            <button
              className="flex h-full min-h-60 w-full flex-col items-center justify-center gap-3 rounded-md border border-dashed border-[#785A28] bg-[#010A13]/40 text-[#C8AA6E] transition hover:border-[#C8AA6E] hover:bg-[#010A13] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
              disabled={busy}
              onClick={onCreate}
              type="button"
            >
              <span aria-hidden="true" className="text-3xl leading-none">+</span>
              <span className="font-display text-xs font-bold uppercase tracking-[1.6px]">New scenario</span>
            </button>
          </li>
        </ul>
        <div className="mt-5 flex justify-end">
          <button className={BUTTON_GOLD} onClick={onClose} type="button">
            Done
          </button>
        </div>
      </div>
    </PlannerDialog>
  );
}
