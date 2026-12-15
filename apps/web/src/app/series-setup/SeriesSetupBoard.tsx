"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import {
  api,
  type MapElement,
  type MapLayout,
  type MapScenario,
  type ScenarioRunResult,
  type SeriesSetup,
  type SeriesSetupCreate,
  type TeamId,
} from "@/services/api";

import MapEditor from "./components/MapEditor";
import ResultsPanel from "./components/ResultsPanel";
import SeriesSettingsForm from "./components/SeriesSettingsForm";
import {
  clearPath,
  type EditorTool,
  errorMessage,
  findChampion,
  isDirty,
  MAP_ROLES,
  MAX_WARDS_PER_TEAM,
  removeElement,
  ROLE_SHORT,
  styleLabel,
  TEAM_COLORS,
  teamName,
} from "./setup-state";

type SeriesSetupBoardProps = {
  initialSeriesId: number | null;
};

type Feedback = { kind: "success" | "error"; message: string } | null;

const PLAYBACK_MS = 160;

const toolButton = (active: boolean) =>
  `rounded border px-2 py-1 text-[11px] font-semibold transition ${
    active
      ? "border-amber-300 bg-amber-300/20 text-amber-100"
      : "border-slate-700 bg-[#050d19] text-slate-300 hover:border-slate-500 hover:text-white"
  }`;

export default function SeriesSetupBoard({ initialSeriesId }: SeriesSetupBoardProps) {
  const [series, setSeries] = useState<SeriesSetup | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(initialSeriesId !== null);
  const [editingSettings, setEditingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [layout, setLayout] = useState<MapLayout | null>(null);

  const [scenarios, setScenarios] = useState<MapScenario[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [workingName, setWorkingName] = useState("");
  const [workingElements, setWorkingElements] = useState<MapElement[]>([]);
  const [tool, setTool] = useState<EditorTool>({ kind: "move" });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [result, setResult] = useState<ScenarioRunResult | null>(null);
  const [frameIndex, setFrameIndex] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [notesStatus, setNotesStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [busy, setBusy] = useState<"add" | "save" | "run" | "delete" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loadIdInput, setLoadIdInput] = useState("");

  const activeScenario = scenarios.find((scenario) => scenario.id === activeId) ?? null;
  const dirty = activeScenario ? isDirty(activeScenario, workingElements, workingName) : false;
  const playing = frameIndex !== null && result !== null;
  const currentFrame =
    frameIndex !== null && result ? result.frames[Math.min(frameIndex, result.frames.length - 1)] ?? null : null;
  const playbackTick = currentFrame ? currentFrame.tick : null;
  const visibleEvents = result
    ? result.events.filter((event) => playbackTick === null || event.tick <= playbackTick)
    : [];
  const selectedElement = workingElements.find((element) => element.id === selectedId) ?? null;

  const openScenario = useCallback((scenario: MapScenario | null) => {
    setActiveId(scenario?.id ?? null);
    setWorkingName(scenario?.name ?? "");
    setWorkingElements(scenario?.elements ?? []);
    setResult(scenario?.last_result ?? null);
    setNotes(scenario?.notes ?? "");
    setNotesStatus("idle");
    setFrameIndex(null);
    setSelectedId(null);
    setTool({ kind: "move" });
  }, []);

  const loadSeries = useCallback(
    async (id: number) => {
      setLoadingSeries(true);
      setFeedback(null);
      try {
        const [loaded, loadedScenarios] = await Promise.all([api.getSeriesSetup(id), api.listScenarios(id)]);
        setSeries(loaded);
        setScenarios(loadedScenarios);
        openScenario(null);
        window.history.replaceState(null, "", `/series-setup?seriesId=${loaded.id}`);
      } catch (error) {
        setFeedback({ kind: "error", message: errorMessage(error, "Could not load that series.") });
      } finally {
        setLoadingSeries(false);
      }
    },
    [openScenario],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      api.getMapLayout().then(setLayout).catch(() => setLayout(null));
      if (initialSeriesId !== null) void loadSeries(initialSeriesId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialSeriesId, loadSeries]);

  // Playback: step through the run's frames, then show the final result.
  useEffect(() => {
    if (frameIndex === null || !result) return;
    const timer = window.setTimeout(() => {
      setFrameIndex((index) => (index === null || index + 1 >= result.frames.length ? null : index + 1));
    }, PLAYBACK_MS);
    return () => window.clearTimeout(timer);
  }, [frameIndex, result]);

  function replaceScenario(updated: MapScenario) {
    setScenarios((list) => list.map((scenario) => (scenario.id === updated.id ? updated : scenario)));
  }

  async function handleSettingsSubmit(values: Required<SeriesSetupCreate>) {
    setSavingSettings(true);
    setFeedback(null);
    try {
      if (series) {
        const updated = await api.updateSeriesSetup(series.id, values);
        setSeries(updated);
        setEditingSettings(false);
        setFeedback({ kind: "success", message: "Series settings saved." });
      } else {
        const created = await api.createSeriesSetup(values);
        setSeries(created);
        setScenarios([]);
        openScenario(null);
        window.history.replaceState(null, "", `/series-setup?seriesId=${created.id}`);
        setFeedback({ kind: "success", message: `Series #${created.id} created. Add a scenario to start planning.` });
      }
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not save the series.") });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddScenario() {
    if (!series) return;
    setBusy("add");
    setFeedback(null);
    try {
      const created = await api.createScenario(series.id);
      setScenarios((list) => [...list, created]);
      openScenario(created);
      setSeries((current) => (current ? { ...current, scenario_count: current.scenario_count + 1 } : current));
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not add a scenario.") });
    } finally {
      setBusy(null);
    }
  }

  function handleSelectScenario(scenario: MapScenario) {
    if (scenario.id === activeId) return;
    if (dirty && activeScenario?.saved_at && !window.confirm("Discard unsaved changes to this scenario?")) return;
    openScenario(scenario);
  }

  async function handleSave() {
    if (!series || !activeScenario) return;
    const name = workingName.trim();
    if (!name) {
      setFeedback({ kind: "error", message: "Give the scenario a name before saving." });
      return;
    }
    setBusy("save");
    setFeedback(null);
    try {
      const saved = await api.saveScenario(series.id, activeScenario.id, {
        name,
        elements: workingElements,
        team_a_style: activeScenario.team_a_style,
        team_b_style: activeScenario.team_b_style,
      });
      setWorkingName(saved.name);
      setWorkingElements(saved.elements);
      if (result?.used_unsaved_elements && !saved.last_result) {
        // The coach was looking at a preview of exactly this plan: run the saved
        // plan (deterministic, same outcome) so the result is stored with it.
        const stored = await api.runScenario(series.id, saved.id);
        replaceScenario({ ...saved, last_result: stored });
        setResult(stored);
      } else {
        replaceScenario(saved);
        if (!saved.last_result) setResult(null);
      }
      setFeedback({ kind: "success", message: `“${saved.name}” saved.` });
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not save the scenario.") });
    } finally {
      setBusy(null);
    }
  }

  async function handleRun() {
    if (!series || !activeScenario) return;
    setBusy("run");
    setFeedback(null);
    setSelectedId(null);
    try {
      const run = await api.runScenario(series.id, activeScenario.id, dirty ? workingElements : undefined);
      setResult(run);
      setFrameIndex(run.frames.length > 1 ? 0 : null);
      if (!run.used_unsaved_elements) replaceScenario({ ...activeScenario, last_result: run });
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not run the scenario.") });
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteScenario() {
    if (!series || !activeScenario) return;
    if (!window.confirm(`Delete “${activeScenario.name}”?`)) return;
    setBusy("delete");
    try {
      await api.deleteScenario(series.id, activeScenario.id);
      setScenarios((list) => list.filter((scenario) => scenario.id !== activeScenario.id));
      setSeries((current) => (current ? { ...current, scenario_count: Math.max(0, current.scenario_count - 1) } : current));
      openScenario(null);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not delete the scenario.") });
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveNotes() {
    if (!series || !activeScenario || notes === activeScenario.notes) return;
    setNotesStatus("saving");
    try {
      const updated = await api.updateScenarioNotes(series.id, activeScenario.id, notes);
      replaceScenario({ ...activeScenario, notes: updated.notes, updated_at: updated.updated_at });
      setNotesStatus("saved");
    } catch {
      setNotesStatus("error");
    }
  }

  function handleElementsChange(elements: MapElement[]) {
    setWorkingElements(elements);
    if (result && frameIndex === null) setResult(null);
  }

  // --- render -----------------------------------------------------------------

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#0f2040_0%,_#050d19_60%)] text-slate-200">
      <header className="border-b border-slate-800 bg-[#071022]/90">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div aria-hidden="true" className="flex h-9 w-9 items-center justify-center border border-amber-300/70 text-sm font-black text-amber-300">
              M
            </div>
            <p className="text-xs font-bold tracking-[0.35em] text-amber-300">MACROMIND</p>
          </div>
          <nav aria-label="Primary navigation" className="flex items-center gap-5 text-xs">
            <Link className="text-slate-400 transition hover:text-white" href="/">
              Home
            </Link>
            <span aria-current="page" className="border-b border-amber-300 py-1 font-semibold text-amber-200">
              Series Setup
            </span>
            <Link
              className="text-slate-400 transition hover:text-white"
              href={series ? `/series-planner?seriesId=${series.id}` : "/series-planner"}
            >
              Series Planner
            </Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-2xl font-bold uppercase tracking-[0.12em] text-amber-50 sm:text-3xl">Series Setup</h1>
            <p className="mt-1 text-xs text-slate-400">
              Create the series, then sketch map scenarios and run them before draft prep.
            </p>
          </div>
          {series ? (
            <Link
              className="rounded-md border border-teal-400/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-teal-200 transition hover:bg-teal-400/10"
              href={`/series-planner?seriesId=${series.id}`}
            >
              Continue to Series Planner →
            </Link>
          ) : null}
        </div>

        {feedback ? (
          <p
            aria-live="polite"
            className={`mb-4 rounded border px-3 py-2 text-sm ${
              feedback.kind === "error"
                ? "border-rose-400/40 bg-rose-950/30 text-rose-200"
                : "border-teal-400/40 bg-teal-950/30 text-teal-100"
            }`}
            role={feedback.kind === "error" ? "alert" : "status"}
          >
            {feedback.message}
          </p>
        ) : null}

        {/* Series settings */}
        {loadingSeries ? (
          <p className="rounded-xl border border-slate-800 bg-[#091629] p-6 text-sm text-slate-400">Loading series…</p>
        ) : !series || editingSettings ? (
          <section className="rounded-xl border border-amber-200/30 bg-[#091629] p-5 sm:p-6">
            <h2 className="font-serif text-sm font-bold uppercase tracking-[0.18em] text-amber-100">
              {series ? "Edit series settings" : "New series"}
            </h2>
            <div className="mt-4">
              <SeriesSettingsForm
                initial={series}
                key={series?.updated_at ?? "new"}
                onCancel={series ? () => setEditingSettings(false) : undefined}
                onSubmit={(values) => void handleSettingsSubmit(values)}
                submitting={savingSettings}
              />
            </div>
            {!series ? (
              <form
                className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4 text-xs text-slate-400"
                onSubmit={(event) => {
                  event.preventDefault();
                  const id = Number(loadIdInput.trim());
                  if (Number.isSafeInteger(id) && id > 0) void loadSeries(id);
                  else setFeedback({ kind: "error", message: "Enter a valid series ID." });
                }}
              >
                <label htmlFor="load-series-id">Or open an existing series:</label>
                <input
                  className="w-28 rounded border border-slate-700 bg-[#050d19] px-2 py-1 text-white outline-none focus:border-amber-300"
                  id="load-series-id"
                  inputMode="numeric"
                  onChange={(event) => setLoadIdInput(event.target.value)}
                  placeholder="Series ID"
                  value={loadIdInput}
                />
                <button className="rounded border border-slate-600 px-3 py-1 text-slate-200 hover:border-slate-400" type="submit">
                  Open
                </button>
              </form>
            ) : null}
          </section>
        ) : (
          <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-amber-200/30 bg-[#091629] px-5 py-3 text-sm">
            <span className="text-[10px] font-semibold uppercase tracking-[0.3em] text-slate-500">Series #{series.id}</span>
            <span>
              <span className={TEAM_COLORS.team_a.text}>{series.blue_team}</span>
              <span className="px-2 text-slate-500">vs</span>
              <span className={TEAM_COLORS.team_b.text}>{series.red_team}</span>
            </span>
            <span className="text-slate-400">Best of {series.best_of}</span>
            <span className="text-slate-400">Fearless {series.fearless ? "on" : "off"}</span>
            <span className="text-slate-400">
              Styles: {styleLabel(series.team_a_style)} / {styleLabel(series.team_b_style)}
            </span>
            <button
              className="ml-auto text-xs font-semibold text-amber-200 underline-offset-4 hover:underline"
              onClick={() => setEditingSettings(true)}
              type="button"
            >
              Edit settings
            </button>
          </section>
        )}

        {series && !loadingSeries ? (
          <>
            {/* Scenario tabs */}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="mr-2 text-[10px] font-bold uppercase tracking-[0.3em] text-slate-400">Map scenarios</span>
              {scenarios.map((scenario) => (
                <button
                  aria-pressed={scenario.id === activeId}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    scenario.id === activeId
                      ? "border-amber-300 bg-amber-300/15 text-amber-100"
                      : "border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white"
                  }`}
                  key={scenario.id}
                  onClick={() => handleSelectScenario(scenario)}
                  type="button"
                >
                  {scenario.id === activeId ? workingName || scenario.name : scenario.name}
                  {scenario.saved_at === null ? <span className="ml-1 text-slate-500">(unsaved)</span> : null}
                </button>
              ))}
              <button
                className="ml-auto rounded-md bg-[#c9a961] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-[#d8bb78] disabled:cursor-wait disabled:opacity-60"
                disabled={busy !== null}
                onClick={() => void handleAddScenario()}
                type="button"
              >
                {busy === "add" ? "Adding…" : "+ Add new scenario"}
              </button>
            </div>

            <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-xl border border-amber-200/30 bg-[#0a1528] p-4">
                {activeScenario ? (
                  <EditorToolbar
                    busy={busy}
                    dirty={dirty}
                    elements={workingElements}
                    name={workingName}
                    onClearPath={() => selectedId && handleElementsChange(clearPath(workingElements, selectedId))}
                    onDelete={() => void handleDeleteScenario()}
                    onNameChange={setWorkingName}
                    onRemoveSelected={() => {
                      if (!selectedId) return;
                      handleElementsChange(removeElement(workingElements, selectedId));
                      setSelectedId(null);
                    }}
                    onRun={() => void handleRun()}
                    onSave={() => void handleSave()}
                    onToolChange={setTool}
                    playing={playing}
                    selected={selectedElement}
                    series={series}
                    tool={tool}
                  />
                ) : (
                  <p className="mb-3 text-xs text-slate-400">
                    {scenarios.length
                      ? "Select a scenario to edit it, or add a new one."
                      : "Add a scenario to place champions and wards on the map."}
                  </p>
                )}
                <div className="mx-auto max-w-[720px] rounded-md border border-slate-700/60 p-2">
                  <MapEditor
                    editable={activeScenario !== null}
                    elements={workingElements}
                    events={activeScenario ? visibleEvents : []}
                    frame={currentFrame}
                    layout={layout}
                    onChange={handleElementsChange}
                    onSelect={setSelectedId}
                    selectedId={selectedId}
                    series={series}
                    tool={tool}
                  />
                </div>
              </section>

              <ResultsPanel
                notes={notes}
                notesDisabled={!activeScenario}
                notesStatus={notesStatus}
                onNotesChange={(value) => {
                  setNotes(value);
                  setNotesStatus("idle");
                }}
                onSaveNotes={() => void handleSaveNotes()}
                playbackTick={playbackTick}
                result={activeScenario ? result : null}
                series={series}
              />
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}

// --- toolbar ------------------------------------------------------------------

type EditorToolbarProps = {
  series: SeriesSetup;
  name: string;
  elements: MapElement[];
  tool: EditorTool;
  selected: MapElement | null;
  dirty: boolean;
  playing: boolean;
  busy: "add" | "save" | "run" | "delete" | null;
  onNameChange: (name: string) => void;
  onToolChange: (tool: EditorTool) => void;
  onClearPath: () => void;
  onRemoveSelected: () => void;
  onSave: () => void;
  onRun: () => void;
  onDelete: () => void;
};

function EditorToolbar({
  series,
  name,
  elements,
  tool,
  selected,
  dirty,
  playing,
  busy,
  onNameChange,
  onToolChange,
  onClearPath,
  onRemoveSelected,
  onSave,
  onRun,
  onDelete,
}: EditorToolbarProps) {
  const disabled = playing || busy !== null;
  const hint =
    tool.kind === "place-champion"
      ? `Click the map to place ${teamName(series, tool.team)} ${ROLE_SHORT[tool.role]}.`
      : tool.kind === "place-ward"
        ? `Click the map to place a ${teamName(series, tool.team)} ward.`
        : tool.kind === "path"
          ? selected?.kind === "champion"
            ? "Click the map to add waypoints to the selected champion's path."
            : "Select a champion first, then click the map to add waypoints."
          : "Drag icons to move them. Click an icon to select it.";

  return (
    <div className="mb-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="scenario-name">Scenario name</label>
        <input
          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#050d19] px-3 py-1.5 text-sm text-white outline-none focus:border-amber-300"
          disabled={disabled}
          id="scenario-name"
          maxLength={60}
          onChange={(event) => onNameChange(event.target.value)}
          value={name}
        />
        <button
          className="rounded-md border border-amber-300/70 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-100 transition hover:bg-amber-300/10 disabled:opacity-50"
          disabled={disabled || !dirty}
          onClick={onSave}
          type="button"
        >
          {busy === "save" ? "Saving…" : dirty ? "Save scenario" : "Saved"}
        </button>
        <button
          className="rounded-md bg-teal-400 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-teal-300 disabled:opacity-50"
          disabled={disabled}
          onClick={onRun}
          title={dirty ? "Runs your unsaved changes as a preview" : "Runs the saved plan"}
          type="button"
        >
          {busy === "run" ? "Running…" : playing ? "Playing…" : "▶ Run scenario"}
        </button>
        <button
          className="rounded-md border border-rose-400/50 px-3 py-1.5 text-xs text-rose-200 transition hover:bg-rose-400/10 disabled:opacity-50"
          disabled={disabled}
          onClick={onDelete}
          type="button"
        >
          Delete
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button className={toolButton(tool.kind === "move")} disabled={disabled} onClick={() => onToolChange({ kind: "move" })} type="button">
          ✥ Move
        </button>
        <button className={toolButton(tool.kind === "path")} disabled={disabled} onClick={() => onToolChange({ kind: "path" })} type="button">
          ➝ Draw path
        </button>
        <span className="mx-1 h-5 w-px bg-slate-700" />
        {(["team_a", "team_b"] as TeamId[]).map((team) => {
          const wardCount = elements.filter((element) => element.kind === "ward" && element.team === team).length;
          return (
            <div className="flex flex-wrap items-center gap-1" key={team}>
              <span className={`mr-1 max-w-24 truncate text-[10px] font-bold uppercase ${TEAM_COLORS[team].text}`}>
                {teamName(series, team)}
              </span>
              {MAP_ROLES.map((role) => {
                const active = tool.kind === "place-champion" && tool.team === team && tool.role === role;
                const placed = Boolean(findChampion(elements, team, role));
                return (
                  <button
                    aria-label={`${placed ? "Move" : "Place"} ${teamName(series, team)} ${role}`}
                    className={`${toolButton(active)} ${placed && !active ? "opacity-60" : ""}`}
                    disabled={disabled}
                    key={role}
                    onClick={() => onToolChange({ kind: "place-champion", team, role })}
                    type="button"
                  >
                    {ROLE_SHORT[role]}
                  </button>
                );
              })}
              <button
                className={toolButton(tool.kind === "place-ward" && tool.team === team)}
                disabled={disabled || wardCount >= MAX_WARDS_PER_TEAM}
                onClick={() => onToolChange({ kind: "place-ward", team })}
                type="button"
              >
                ◆ Ward
              </button>
              <span className="mx-1 h-5 w-px bg-slate-700" />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
        <span>{hint}</span>
        {selected ? (
          <span className="ml-auto flex items-center gap-2">
            <span className={TEAM_COLORS[selected.team].text}>
              Selected: {selected.kind === "ward" ? "ward" : ROLE_SHORT[selected.role ?? "mid"]}
              {selected.kind === "champion" ? ` · ${selected.path.length} waypoint${selected.path.length === 1 ? "" : "s"}` : ""}
            </span>
            {selected.kind === "champion" && selected.path.length ? (
              <button className="text-amber-200 hover:underline" disabled={disabled} onClick={onClearPath} type="button">
                Clear path
              </button>
            ) : null}
            <button className="text-rose-300 hover:underline" disabled={disabled} onClick={onRemoveSelected} type="button">
              Remove
            </button>
          </span>
        ) : null}
      </div>
    </div>
  );
}
