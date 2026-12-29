"use client";

import { useState } from "react";

import type { ScenarioStep } from "@/services/api";

import { formatClock, MAX_STEPS, type ObjectiveTimer, parseClock } from "../setup-state";

type TimelineBarProps = {
  steps: ScenarioStep[];
  /** null is the base plan (the one Run scenario uses by default). */
  activeStepId: string | null;
  onSelect: (stepId: string | null) => void;
  onAdd: (time: number, label: string) => void;
  onUpdate: (stepId: string, change: { time: number; label: string }) => void;
  onRemove: (stepId: string) => void;
  /** Playing through the steps, one after another. */
  playing: boolean;
  onPlay: () => void;
  onStop: () => void;
  timers: ObjectiveTimer[];
  onTimersChange: (timers: ObjectiveTimer[]) => void;
  disabled: boolean;
};

const input =
  "rounded border border-[#785A28]/70 bg-[#010A13] px-2 py-1 text-[11px] text-[#F0E6D2] outline-none focus:border-[#C8AA6E] disabled:opacity-50";

export default function TimelineBar({
  steps,
  activeStepId,
  onSelect,
  onAdd,
  onUpdate,
  onRemove,
  playing,
  onPlay,
  onStop,
  timers,
  onTimersChange,
  disabled,
}: TimelineBarProps) {
  const [newTime, setNewTime] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editingTimers, setEditingTimers] = useState(false);
  const active = steps.find((step) => step.id === activeStepId) ?? null;
  const [edit, setEdit] = useState<{ id: string; time: string; label: string } | null>(null);
  const editing = edit && active && edit.id === active.id ? edit : active ? { id: active.id, time: formatClock(active.time), label: active.label } : null;

  function add() {
    const time = parseClock(newTime);
    if (time === null) {
      setError("Enter a game time like 6:15.");
      return;
    }
    if (steps.some((step) => step.time === time)) {
      setError(`There is already a step at ${formatClock(time)}.`);
      return;
    }
    setError(null);
    onAdd(time, newLabel.trim());
    setNewTime("");
    setNewLabel("");
  }

  function commitEdit(next: { id: string; time: string; label: string }) {
    setEdit(next);
    const time = parseClock(next.time);
    if (time === null || steps.some((step) => step.id !== next.id && step.time === time)) return;
    onUpdate(next.id, { time, label: next.label.slice(0, 40) });
  }

  const at = active?.time ?? null;

  return (
    <div className="mt-3 rounded-md border border-[#785A28] bg-[#091428] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#A09B8C]">Timeline</span>
        <button
          aria-pressed={activeStepId === null}
          className={`rounded-sm border px-2.5 py-0.5 text-[11px] ${
            activeStepId === null ? "border-[#0AC8B9] bg-[#0AC8B9]/15 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#F0E6D2]/85 hover:border-[#C8AA6E]"
          }`}
          disabled={playing}
          onClick={() => onSelect(null)}
          type="button"
        >
          Base plan
        </button>
        {steps.map((step) => (
          <button
            aria-pressed={step.id === activeStepId}
            className={`rounded-sm border px-2.5 py-0.5 text-[11px] ${
              step.id === activeStepId ? "border-[#0AC8B9] bg-[#0AC8B9]/15 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#F0E6D2]/85 hover:border-[#C8AA6E]"
            }`}
            disabled={playing}
            key={step.id}
            onClick={() => onSelect(step.id)}
            type="button"
          >
            <span className="font-mono">{formatClock(step.time)}</span>
            {step.label ? ` ${step.label}` : ""}
          </button>
        ))}
        {steps.length ? (
          <button
            className="ml-auto rounded border border-[#0AC8B9]/60 px-2 py-0.5 text-[11px] text-[#0AC8B9] hover:bg-[#0AC8B9]/10"
            onClick={playing ? onStop : onPlay}
            type="button"
          >
            {playing ? "■ Stop" : "▶ Play steps"}
          </button>
        ) : null}
      </div>

      {active && editing ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-[#A09B8C]">Editing step</span>
          <input
            aria-label="Step time"
            className={`${input} w-16 font-mono`}
            disabled={disabled}
            onChange={(event) => commitEdit({ ...editing, time: event.target.value })}
            value={editing.time}
          />
          <input
            aria-label="Step label"
            className={`${input} min-w-0 flex-1`}
            disabled={disabled}
            maxLength={40}
            onChange={(event) => commitEdit({ ...editing, label: event.target.value })}
            placeholder="What happens here"
            value={editing.label}
          />
          <button
            className="text-rose-300 hover:underline disabled:opacity-40"
            disabled={disabled}
            onClick={() => {
              if (window.confirm(`Remove the ${formatClock(active.time)} step?`)) onRemove(active.id);
            }}
            type="button"
          >
            Remove step
          </button>
        </div>
      ) : null}

      {steps.length < MAX_STEPS ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2 text-[11px]"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <input
            aria-label="New step time"
            className={`${input} w-16 font-mono`}
            disabled={disabled}
            onChange={(event) => setNewTime(event.target.value)}
            placeholder="6:15"
            value={newTime}
          />
          <input
            aria-label="New step label"
            className={`${input} min-w-0 flex-1`}
            disabled={disabled}
            maxLength={40}
            onChange={(event) => setNewLabel(event.target.value)}
            placeholder="Label, e.g. First dragon"
            value={newLabel}
          />
          <button
            className="rounded border border-[#785A28] px-2 py-1 text-[#F0E6D2] hover:bg-[#785A28]/30 disabled:opacity-40"
            disabled={disabled}
            title="Copies the map you see now into a new step"
            type="submit"
          >
            + Add step
          </button>
          {error ? <span className="w-full text-rose-300">{error}</span> : null}
        </form>
      ) : (
        <p className="mt-2 text-[11px] text-[#A09B8C]">A scenario can have up to {MAX_STEPS} steps.</p>
      )}

      {/* Objective timers relative to the selected step's time. */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#785A28]/50 pt-2 text-[11px]">
        <span className="text-[#A09B8C]">{at === null ? "Objectives first spawn:" : `At ${formatClock(at)}:`}</span>
        {timers.map((timer) => (
          <span className={at !== null && at >= timer.spawn ? "text-[#C8AA6E]" : "text-[#F0E6D2]/85"} key={timer.name}>
            {timer.name}{" "}
            <span className="font-mono">
              {at === null ? formatClock(timer.spawn) : at >= timer.spawn ? "up" : `in ${formatClock(timer.spawn - at)}`}
            </span>
          </span>
        ))}
        <button className="ml-auto text-[#A09B8C] hover:text-[#F0E6D2] hover:underline" onClick={() => setEditingTimers((open) => !open)} type="button">
          {editingTimers ? "Done" : "Edit timers"}
        </button>
      </div>
      {editingTimers ? (
        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
          {timers.map((timer, index) => (
            <label className="flex items-center gap-1 text-[#F0E6D2]/85" key={timer.name}>
              {timer.name}
              <input
                className={`${input} w-14 font-mono`}
                defaultValue={formatClock(timer.spawn)}
                onBlur={(event) => {
                  const spawn = parseClock(event.target.value);
                  if (spawn === null) {
                    event.target.value = formatClock(timer.spawn);
                    return;
                  }
                  onTimersChange(timers.map((item, i) => (i === index ? { ...item, spawn } : item)));
                }}
              />
            </label>
          ))}
          <span className="w-full text-[#A09B8C]">Set these to the current patch. They are saved in this browser.</span>
        </div>
      ) : null}
    </div>
  );
}
