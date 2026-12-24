"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import NavBar from "@/components/NavBar";

import {
  api,
  type ChampionCatalogItem,
  type GameType,
  type MapElement,
  type MapLayout,
  type MapRole,
  type MapScenario,
  type NoteVersion,
  type PlannerDraft,
  type ScenarioRunResult,
  type ScenarioStep,
  type SeriesSetup,
  type SeriesSetupCreate,
  type TeamId,
} from "@/services/api";
import { getChampionArt } from "@/features/champion-assets/champion-assets";
import championManifest from "@/features/champion-assets/champion-manifest.json";

import { matchGridTeam } from "../series-planner/planner-state";
import CompareView from "./components/CompareView";
import MapEditor, { clampView, DEFAULT_VIEW, type MapOverlayLabel, type MapView } from "./components/MapEditor";
import MapToolbar from "./components/MapToolbar";
import NotesPanel, { type NotesDoc, type NotesSource, type NotesTab } from "./components/NotesPanel";
import ResultsPanel from "./components/ResultsPanel";
import SeriesSettingsForm from "./components/SeriesSettingsForm";
import StrategyPanel from "./components/StrategyPanel";
import TimelineBar from "./components/TimelineBar";
import { openGamePlan } from "./game-plan-export";
import { downloadMapPng } from "./map-export";
import { appendBlock } from "./notes-utils";
import { buildOverlay, draftGameOptions, fillFromDraft } from "./series-links";
import {
  clearPath,
  colorsFor,
  DEFAULT_OBJECTIVE_TIMERS,
  type EditorTool,
  errorMessage,
  formatClock,
  GAME_TYPE_OPTIONS,
  isDirty,
  newStepId,
  NOTE_PIN_MAX_LENGTH,
  type ObjectiveTimer,
  removeElement,
  ROLE_SHORT,
  setChampion,
  setLabel,
  sortSteps,
  teamName,
} from "./setup-state";
import { applyStrategy, type ExecutionStrategy, strategyNotes } from "./strategies";
import { useSeriesNotes } from "./use-series-notes";

type SeriesSetupBoardProps = {
  initialSeriesId: number | null;
};

type Feedback = { kind: "success" | "error"; message: string } | null;

const PLAYBACK_MS = 160;
const STEP_PLAYBACK_MS = 1500;
const UNDO_LIMIT = 50;
const ZOOM_STEP = 0.25;
const TIMERS_KEY = "series-setup-objective-timers";

const CHAMPION_NAMES = championManifest.champions.map((champion) => champion.name);

type OverlayState = {
  on: boolean;
  team: TeamId;
  labels: Partial<Record<TeamId, MapOverlayLabel[]>>;
  loading: boolean;
};

function loadTimers(): ObjectiveTimer[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(TIMERS_KEY) ?? "null") as ObjectiveTimer[] | null;
    if (Array.isArray(stored) && stored.every((timer) => typeof timer.name === "string" && Number.isFinite(timer.spawn))) {
      return DEFAULT_OBJECTIVE_TIMERS.map((timer) => stored.find((item) => item.name === timer.name) ?? timer);
    }
  } catch {
    // Ignore bad stored values.
  }
  return DEFAULT_OBJECTIVE_TIMERS;
}

export default function SeriesSetupBoard({ initialSeriesId }: SeriesSetupBoardProps) {
  const [series, setSeries] = useState<SeriesSetup | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(initialSeriesId !== null);
  const [editingSettings, setEditingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [layout, setLayout] = useState<MapLayout | null>(null);

  const [scenarios, setScenarios] = useState<MapScenario[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [workingName, setWorkingName] = useState("");
  const [workingGameType, setWorkingGameType] = useState<GameType>("early_game");
  const [workingElements, setWorkingElements] = useState<MapElement[]>([]);
  const [workingSteps, setWorkingSteps] = useState<ScenarioStep[]>([]);
  /** Timeline step being edited; null is the base plan. */
  const [activeStepId, setActiveStepId] = useState<string | null>(null);
  /** Playing through the timeline: 0 is the base plan, then each step. */
  const [stepPlayIndex, setStepPlayIndex] = useState<number | null>(null);
  const [timers, setTimers] = useState<ObjectiveTimer[]>(DEFAULT_OBJECTIVE_TIMERS);
  const [undoStack, setUndoStack] = useState<MapElement[][]>([]);
  const [redoStack, setRedoStack] = useState<MapElement[][]>([]);
  const [tool, setTool] = useState<EditorTool>({ kind: "move" });
  const [activeTeam, setActiveTeam] = useState<TeamId>("team_a");
  const [activeRole, setActiveRole] = useState<MapRole>("top");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<MapView>(DEFAULT_VIEW);

  const [result, setResult] = useState<ScenarioRunResult | null>(null);
  const [frameIndex, setFrameIndex] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [notesStatus, setNotesStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [notesHistory, setNotesHistory] = useState<NoteVersion[] | null>(null);
  const [notesTab, setNotesTab] = useState("scenario");
  const [runCaption, setRunCaption] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [overlay, setOverlay] = useState<OverlayState>({ on: false, team: "team_b", labels: {}, loading: false });
  const [plannerDraft, setPlannerDraft] = useState<PlannerDraft | null>(null);
  const [catalog, setCatalog] = useState<ChampionCatalogItem[]>([]);
  const [draftGameKey, setDraftGameKey] = useState("");

  const [busy, setBusy] = useState<"add" | "save" | "run" | "delete" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loadIdInput, setLoadIdInput] = useState("");

  const svgRef = useRef<SVGSVGElement | null>(null);
  const mapFrameRef = useRef<HTMLDivElement | null>(null);

  const seriesNotes = useSeriesNotes(series?.id ?? null);
  const activeScenario = scenarios.find((scenario) => scenario.id === activeId) ?? null;
  const dirty = activeScenario ? isDirty(activeScenario, workingElements, workingName, workingGameType, workingSteps) : false;
  const activeStep = workingSteps.find((step) => step.id === activeStepId) ?? null;
  const stepPlaying = stepPlayIndex !== null;
  const playedStep = stepPlayIndex !== null && stepPlayIndex > 0 ? (workingSteps[stepPlayIndex - 1] ?? null) : null;
  /** What the map shows: the step being played or edited, else the base plan. */
  const mapElements = stepPlaying ? (playedStep?.elements ?? workingElements) : (activeStep?.elements ?? workingElements);
  const draftOptions = draftGameOptions(plannerDraft);
  const notesDirty = activeScenario ? notes !== activeScenario.notes : false;
  const playing = frameIndex !== null && result !== null;
  const currentFrame =
    frameIndex !== null && result ? result.frames[Math.min(frameIndex, result.frames.length - 1)] ?? null : null;
  const playbackTick = currentFrame ? currentFrame.tick : null;
  const visibleEvents = result
    ? result.events.filter((event) => playbackTick === null || event.tick <= playbackTick)
    : [];
  const selectedElement = mapElements.find((element) => element.id === selectedId) ?? null;
  const editingLocked = !activeScenario || playing || busy !== null || stepPlaying;

  const loadNotesHistory = useCallback(async (seriesId: number, scenarioId: number) => {
    try {
      setNotesHistory(await api.listNoteVersions(seriesId, scenarioId));
    } catch {
      setNotesHistory([]);
    }
  }, []);

  const openScenario = useCallback(
    (scenario: MapScenario | null) => {
      setActiveId(scenario?.id ?? null);
      setWorkingName(scenario?.name ?? "");
      setWorkingGameType(scenario?.game_type ?? "early_game");
      setWorkingElements(scenario?.elements ?? []);
      setWorkingSteps(sortSteps(scenario?.steps ?? []));
      setActiveStepId(null);
      setStepPlayIndex(null);
      setRunCaption(null);
      setUndoStack([]);
      setRedoStack([]);
      setResult(scenario?.last_result ?? null);
      setNotes(scenario?.notes ?? "");
      setNotesStatus("idle");
      setNotesHistory(null);
      setFrameIndex(null);
      setSelectedId(null);
      setTool({ kind: "move" });
      if (scenario) void loadNotesHistory(scenario.series_id, scenario.id);
    },
    [loadNotesHistory],
  );

  const loadSeries = useCallback(
    async (id: number) => {
      setLoadingSeries(true);
      setFeedback(null);
      try {
        const [loaded, loadedScenarios] = await Promise.all([api.getSeriesSetup(id), api.listScenarios(id)]);
        setSeries(loaded);
        setScenarios(loadedScenarios);
        openScenario(null);
        setOverlay((current) => ({ ...current, on: false, labels: {} }));
        // Planner picks fill champion icons; both are optional.
        api.getPlannerDraft(id).then(setPlannerDraft).catch(() => setPlannerDraft(null));
        api
          .getChampions()
          .then((response) => setCatalog(response.champions))
          .catch(() => setCatalog([]));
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
      setTimers(loadTimers());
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

  // Timeline playback: show the base plan, then each step in turn.
  useEffect(() => {
    if (stepPlayIndex === null) return;
    const timer = window.setTimeout(() => {
      setStepPlayIndex((index) => (index === null || index >= workingSteps.length ? null : index + 1));
    }, STEP_PLAYBACK_MS);
    return () => window.clearTimeout(timer);
  }, [stepPlayIndex, workingSteps.length]);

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
    if (!confirmLeaveScenario()) return;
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

  /** Asks before throwing away unsaved map or notes changes. */
  function confirmLeaveScenario(): boolean {
    const unsavedMap = dirty && activeScenario?.saved_at;
    if (!unsavedMap && !notesDirty) return true;
    const what = unsavedMap && notesDirty ? "map and notes" : unsavedMap ? "map" : "notes";
    return window.confirm(`Discard unsaved ${what} changes to this scenario?`);
  }

  function handleSelectScenario(scenario: MapScenario) {
    if (scenario.id === activeId) return;
    if (!confirmLeaveScenario()) return;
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
        game_type: workingGameType,
        steps: workingSteps,
      });
      setWorkingName(saved.name);
      setWorkingElements(saved.elements);
      setWorkingSteps(sortSteps(saved.steps ?? []));
      // The saved scenario keeps the notes the server has; unsaved notes stay in the editor.
      if (result?.used_unsaved_elements && !saved.last_result && !runCaption) {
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
      // A timeline step runs as a preview of its own map; the base plan runs as before.
      const run = await api.runScenario(
        series.id,
        activeScenario.id,
        activeStep ? activeStep.elements : dirty ? workingElements : undefined,
      );
      setResult(run);
      setRunCaption(activeStep ? `Run of the ${formatClock(activeStep.time)} step${activeStep.label ? ` (${activeStep.label})` : ""}. Step runs are previews and aren't stored.` : null);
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
    if (!series || !activeScenario || !notesDirty) return;
    setNotesStatus("saving");
    try {
      const updated = await api.updateScenarioNotes(series.id, activeScenario.id, notes);
      replaceScenario({ ...activeScenario, notes: updated.notes, updated_at: updated.updated_at });
      setNotesStatus("saved");
      void loadNotesHistory(series.id, activeScenario.id);
    } catch {
      setNotesStatus("error");
    }
  }

  /** Every map edit goes through here so it can be undone. */
  /** Writes the map of whatever is being edited: a timeline step or the base plan. */
  function setLayerElements(elements: MapElement[]) {
    if (activeStepId) {
      setWorkingSteps((steps) => steps.map((step) => (step.id === activeStepId ? { ...step, elements } : step)));
    } else {
      setWorkingElements(elements);
    }
  }

  /** Every map edit goes through here so it can be undone. */
  function handleElementsChange(elements: MapElement[]) {
    setUndoStack((stack) => [...stack.slice(-(UNDO_LIMIT - 1)), mapElements]);
    setRedoStack([]);
    setLayerElements(elements);
    if (result && frameIndex === null) {
      setResult(null);
      setRunCaption(null);
    }
  }

  function handleUndo() {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack, mapElements]);
    setLayerElements(previous);
    setSelectedId(null);
  }

  function handleRedo() {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack, mapElements]);
    setLayerElements(next);
    setSelectedId(null);
  }

  // --- timeline -----------------------------------------------------------------

  function selectStep(stepId: string | null) {
    setActiveStepId(stepId);
    // Undo history belongs to one map, so start fresh on another step.
    setUndoStack([]);
    setRedoStack([]);
    setSelectedId(null);
  }

  function handleAddStep(time: number, label: string) {
    const step: ScenarioStep = { id: newStepId(workingSteps), time, label, elements: structuredClone(mapElements) };
    setWorkingSteps((steps) => sortSteps([...steps, step]));
    selectStep(step.id);
  }

  function handleUpdateStep(stepId: string, change: { time: number; label: string }) {
    setWorkingSteps((steps) => sortSteps(steps.map((step) => (step.id === stepId ? { ...step, ...change } : step))));
  }

  function handleRemoveStep(stepId: string) {
    setWorkingSteps((steps) => steps.filter((step) => step.id !== stepId));
    if (activeStepId === stepId) selectStep(null);
  }

  function handleTimersChange(next: ObjectiveTimer[]) {
    setTimers(next);
    try {
      window.localStorage.setItem(TIMERS_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the timers still apply until the page reloads.
    }
  }

  // --- duplicate, compare, overlay, planner link, export ---------------------------

  async function handleDuplicate() {
    if (!series || !activeScenario) return;
    if (dirty && activeScenario.saved_at && !window.confirm("The copy includes your unsaved changes. The original keeps its last save. Continue?")) {
      return;
    }
    setBusy("add");
    setFeedback(null);
    try {
      const body = {
        name: `${workingName.trim() || activeScenario.name} (copy)`.slice(0, 60),
        elements: workingElements,
        steps: workingSteps,
        game_type: workingGameType,
        team_a_style: activeScenario.team_a_style,
        team_b_style: activeScenario.team_b_style,
      };
      const created = await api.createScenario(series.id, body);
      // Save it straight away so the copy counts as saved (and can be compared).
      const copy = await api.saveScenario(series.id, created.id, body);
      const withNotes = notes.trim() ? await api.updateScenarioNotes(series.id, copy.id, notes) : copy;
      setScenarios((list) => [...list, withNotes]);
      setSeries((current) => (current ? { ...current, scenario_count: current.scenario_count + 1 } : current));
      openScenario(withNotes);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not duplicate the scenario.") });
    } finally {
      setBusy(null);
    }
  }

  async function loadOverlay(team: TeamId) {
    if (!series) return;
    setOverlay((current) => ({ ...current, on: true, team, loading: !current.labels[team] }));
    if (overlay.labels[team]) return;
    try {
      let gridId = team === "team_a" ? series.team_a_grid_id : series.team_b_grid_id;
      if (!gridId) gridId = matchGridTeam(teamName(series, team), await api.getGridTeams())?.team_id ?? null;
      if (!gridId) throw new Error(`No match data found for ${teamName(series, team)}. Pick the team in the Series Planner first.`);
      const pools = await api.getTeamPools(gridId);
      setOverlay((current) => ({ ...current, loading: false, labels: { ...current.labels, [team]: buildOverlay(pools, team) } }));
    } catch (error) {
      setOverlay((current) => ({ ...current, on: false, loading: false }));
      setFeedback({ kind: "error", message: errorMessage(error, "Could not load the opponent overlay.") });
    }
  }

  function handleFillFromDraft() {
    const option = draftOptions.find((item) => item.key === draftGameKey) ?? draftOptions[draftOptions.length - 1];
    if (!option) return;
    const filled = fillFromDraft(mapElements, option.actions, catalog);
    if (filled.filled) handleElementsChange(filled.elements);
    setFeedback(
      filled.filled
        ? null
        : {
            kind: "error",
            message: filled.missingIcons
              ? "Place the champion icons first; picks go on the icon with the same team and role."
              : `${option.label} has no picks with a role yet.`,
          },
    );
  }

  async function handleExportPlan() {
    if (!svgRef.current || !series || !activeScenario) {
      setFeedback({ kind: "error", message: "Open a scenario to export its game plan." });
      return;
    }
    const games = Array.from({ length: series.best_of }, (_, index) => index + 1);
    try {
      await openGamePlan(
        {
          series,
          scenario: { ...activeScenario, game_type: workingGameType },
          name: workingName || activeScenario.name,
          elements: mapElements,
          steps: workingSteps,
          result,
          scenarioNotes: notes,
          seriesNotes: [
            { title: "Series notes", notes: seriesNotes.value(0) },
            ...games.map((game) => ({ title: `Game ${game} notes`, notes: seriesNotes.value(game) })),
          ],
        },
        svgRef.current,
      );
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not export the game plan.") });
    }
  }

  function handleApplyStrategy(strategy: ExecutionStrategy, team: TeamId, copyToNotes: boolean) {
    if (!series) return;
    handleElementsChange(applyStrategy(mapElements, strategy, team));
    setSelectedId(null);
    setTool({ kind: "path" });
    if (copyToNotes) {
      const block = strategyNotes(strategy, teamName(series, team));
      setNotes((current) => appendBlock(current, block));
      setNotesStatus("idle");
      setNotesTab("scenario");
    }
  }

  async function handleDownload() {
    if (!svgRef.current || !series) return;
    try {
      const name = (workingName || "map").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
      await downloadMapPng(svgRef.current, `series-${series.id}-${name}.png`);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not export the map.") });
    }
  }

  function handleFullscreen() {
    const frame = mapFrameRef.current;
    if (!frame) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.requestFullscreen?.();
  }

  function zoomBy(step: number) {
    setView((current) => clampView({ ...current, zoom: current.zoom + step }));
  }

  // --- notes tabs -------------------------------------------------------------------

  async function handleLabelScenarioVersion(versionId: number, label: string | null) {
    if (!series || !activeScenario) return;
    try {
      const updated = await api.labelNoteVersion(series.id, activeScenario.id, versionId, label);
      setNotesHistory((list) => list?.map((version) => (version.id === updated.id ? updated : version)) ?? list);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error, "Could not name that version.") });
    }
  }

  function openNotesTab(key: string) {
    setNotesTab(key);
    const game = key === "series" ? 0 : key.startsWith("game-") ? Number(key.slice(5)) : null;
    if (game !== null && seriesNotes.history(game) === null) void seriesNotes.loadHistory(game);
  }

  const noteGame = notesTab === "series" ? 0 : notesTab.startsWith("game-") ? Number(notesTab.slice(5)) : null;
  const notesTabs: NotesTab[] = series
    ? [
        { key: "scenario", label: "Scenario", dirty: notesDirty },
        { key: "series", label: "Series", dirty: seriesNotes.dirty(0) },
        ...Array.from({ length: series.best_of }, (_, index) => ({
          key: `game-${index + 1}`,
          label: `Game ${index + 1}`,
          dirty: seriesNotes.dirty(index + 1),
        })),
      ]
    : [];
  const notesDoc: NotesDoc =
    noteGame === null
      ? {
          value: notes,
          dirty: notesDirty,
          status: notesStatus,
          disabled: !activeScenario,
          placeholder: activeScenario
            ? "How do we approach this game? Win conditions, timings, objectives, and what to change after the run…"
            : "Select a scenario to write its notes, or use the Series and Game tabs.",
          history: notesHistory,
          onChange: (value) => {
            setNotes(value);
            setNotesStatus("idle");
          },
          onSave: () => void handleSaveNotes(),
          onLabelVersion: handleLabelScenarioVersion,
        }
      : {
          value: seriesNotes.value(noteGame),
          dirty: seriesNotes.dirty(noteGame),
          status: seriesNotes.status(noteGame),
          disabled: !seriesNotes.loaded,
          placeholder:
            noteGame === 0
              ? "Notes for the whole series: opponent tendencies, fearless pool plans, what to adapt between games…"
              : `Notes for game ${noteGame}: side, draft plan, what happened, what to change next game…`,
          history: seriesNotes.history(noteGame),
          onChange: (value) => seriesNotes.change(noteGame, value),
          onSave: () => void seriesNotes.save(noteGame),
          onLabelVersion: async (versionId, label) => {
            try {
              await seriesNotes.labelVersion(noteGame, versionId, label);
            } catch (error) {
              setFeedback({ kind: "error", message: errorMessage(error, "Could not name that version.") });
            }
          },
        };
  const notesSources: NotesSource[] = series
    ? [
        ...scenarios.map((scenario) => ({
          key: `scenario-${scenario.id}`,
          title: `Scenario: ${scenario.id === activeId ? workingName || scenario.name : scenario.name}`,
          // Note pins on the map are searched too.
          notes: [
            scenario.id === activeId ? notes : scenario.notes,
            ...new Set((scenario.id === activeId ? [workingElements, ...workingSteps.map((step) => step.elements)] : [scenario.elements, ...(scenario.steps ?? []).map((step) => step.elements)])
              .flat()
              .filter((element) => element.kind === "note" && element.label)
              .map((element) => `📍 ${element.label}`)),
          ].join("\n"),
          onOpen: () => {
            setComparing(false);
            handleSelectScenario(scenario);
            setNotesTab("scenario");
          },
        })),
        ...[0, ...Array.from({ length: series.best_of }, (_, index) => index + 1)].map((game) => ({
          key: `game-${game}`,
          title: game === 0 ? "Series notes" : `Game ${game} notes`,
          notes: seriesNotes.value(game),
          onOpen: () => openNotesTab(game === 0 ? "series" : `game-${game}`),
        })),
      ]
    : [];

  // --- render -----------------------------------------------------------------

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#0f2040_0%,_#050d19_60%)] text-slate-200">
      <NavBar
        current="series-setup"
        hrefs={
          series
            ? {
                "series-planner": `/series-planner?seriesId=${series.id}`,
                scouting: `/scouting?seriesId=${series.id}`,
              }
            : undefined
        }
      />

      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-[0.12em] text-amber-100 sm:text-3xl">Series Setup</h1>
            <p className="mt-1 text-xs text-slate-400">
              Create the series, then sketch map scenarios and run them before draft prep.
            </p>
          </div>
          {series ? (
            <div className="flex flex-wrap items-center gap-2">
              {!editingSettings ? (
                <button
                  className="rounded-md border border-amber-300/50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-amber-200 transition hover:bg-amber-300/10"
                  onClick={() => setEditingSettings(true)}
                  type="button"
                >
                  Edit settings
                </button>
              ) : null}
              <Link
                className="rounded-md border border-teal-400/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-teal-200 transition hover:bg-teal-400/10"
                href={`/series-planner?seriesId=${series.id}`}
              >
                Continue to Series Planner →
              </Link>
            </div>
          ) : null}
        </div>

        {/* Only errors get a banner; successful saves show in the page itself. */}
        {feedback?.kind === "error" ? (
          <p aria-live="polite" className="mb-4 rounded border border-rose-400/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200" role="alert">
            {feedback.message}
          </p>
        ) : null}

        {/* Series settings */}
        {loadingSeries ? (
          <p className="rounded-xl border border-slate-800 bg-[#091629] p-6 text-sm text-slate-400">Loading series…</p>
        ) : !series || editingSettings ? (
          <section className="rounded-xl border border-amber-200/30 bg-[#091629] p-5 sm:p-6">
            <h2 className="font-display text-sm font-bold uppercase tracking-[0.18em] text-amber-100">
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
        ) : null}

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
                aria-pressed={comparing}
                className={`ml-auto rounded-md border px-4 py-2 text-xs font-bold uppercase tracking-wider transition ${
                  comparing ? "border-teal-300 bg-teal-400/15 text-teal-100" : "border-teal-400/60 text-teal-200 hover:bg-teal-400/10"
                }`}
                disabled={scenarios.length < 2}
                onClick={() => setComparing((open) => !open)}
                title={scenarios.length < 2 ? "Add a second scenario to compare" : "See two scenarios side by side"}
                type="button"
              >
                Compare
              </button>
              <button
                className="rounded-md bg-[#c9a961] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-[#d8bb78] disabled:cursor-wait disabled:opacity-60"
                disabled={busy !== null}
                onClick={() => void handleAddScenario()}
                type="button"
              >
                {busy === "add" ? "Adding…" : "+ Add new scenario"}
              </button>
            </div>

            <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
              {comparing ? (
                <div className="min-w-0">
                  <CompareView
                    initialLeftId={activeId}
                    layout={layout}
                    onClose={() => setComparing(false)}
                    scenarios={scenarios.filter((scenario) => scenario.saved_at !== null)}
                    series={series}
                  />
                </div>
              ) : (
              <section className="min-w-0 rounded-xl border border-amber-200/30 bg-[#0a1528] p-4">
                {activeScenario ? (
                  <ScenarioHeader
                    disabled={playing || busy !== null}
                    gameType={workingGameType}
                    name={workingName}
                    onDelete={() => void handleDeleteScenario()}
                    onDuplicate={() => void handleDuplicate()}
                    onGameTypeChange={setWorkingGameType}
                    onNameChange={setWorkingName}
                  />
                ) : (
                  <p className="mb-3 text-xs text-slate-400">
                    {scenarios.length
                      ? "Select a scenario to edit it, or add a new one."
                      : "Add a scenario to place champions, arrows, wards and drawings on the map."}
                  </p>
                )}

                <div className="mx-auto max-w-[760px] rounded-md border border-slate-700/60 bg-[#050b16] p-2 [&:fullscreen]:flex [&:fullscreen]:items-center [&:fullscreen]:justify-center" ref={mapFrameRef}>
                  <div className="w-full [:fullscreen_&]:max-w-[min(100vh,100vw)]">
                    <MapEditor
                      editable={activeScenario !== null && !stepPlaying}
                      elements={mapElements}
                      events={activeScenario ? visibleEvents : []}
                      frame={currentFrame}
                      layout={layout}
                      onChange={handleElementsChange}
                      onSelect={setSelectedId}
                      onViewChange={setView}
                      overlay={overlay.on ? (overlay.labels[overlay.team] ?? null) : null}
                      selectedId={selectedId}
                      series={series}
                      svgRef={svgRef}
                      tool={tool}
                      view={view}
                    />
                  </div>
                </div>

                <div className="mx-auto max-w-[760px]">
                  <MapToolbar
                    activeRole={activeRole}
                    activeTeam={activeTeam}
                    canRedo={redoStack.length > 0}
                    canReplay={Boolean(result && result.frames.length > 1) && !playing && busy === null}
                    canUndo={undoStack.length > 0}
                    editingLocked={editingLocked}
                    elements={mapElements}
                    onActiveRoleChange={setActiveRole}
                    onActiveTeamChange={setActiveTeam}
                    onDownload={() => void handleDownload()}
                    onExportPlan={() => void handleExportPlan()}
                    onToggleOverlay={() => (overlay.on ? setOverlay((current) => ({ ...current, on: false })) : void loadOverlay(overlay.team))}
                    overlayOn={overlay.on}
                    onFit={() => setView(DEFAULT_VIEW)}
                    onFullscreen={handleFullscreen}
                    onRedo={handleRedo}
                    onReplay={() => setFrameIndex(0)}
                    onToolChange={(next) => {
                      setTool(next);
                      if (next.kind !== "move" && next.kind !== "path") setSelectedId(null);
                    }}
                    onUndo={handleUndo}
                    onZoomIn={() => zoomBy(ZOOM_STEP)}
                    onZoomOut={() => zoomBy(-ZOOM_STEP)}
                    series={series}
                    tool={tool}
                    zoom={view.zoom}
                  />

                  {overlay.on ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-slate-500">Opponent overlay</span>
                      {(["team_a", "team_b"] as TeamId[]).map((team) => (
                        <button
                          aria-pressed={overlay.team === team}
                          className={`rounded-full border px-3 py-1 font-semibold ${
                            overlay.team === team ? "border-amber-300 bg-amber-300/15" : "border-slate-700 hover:border-slate-500"
                          }`}
                          key={team}
                          onClick={() => void loadOverlay(team)}
                          type="button"
                        >
                          <span className={colorsFor(team).text}>{teamName(series, team)}</span>
                        </button>
                      ))}
                      <span className="text-slate-500">
                        {overlay.loading
                          ? "Loading…"
                          : "Latest lineup from match data: most played champions, gold difference at 15, first blood and kill participation."}
                      </span>
                    </div>
                  ) : null}

                  {draftOptions.length && !editingLocked && (tool.kind === "place-champion" || selectedElement?.kind === "champion") ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-slate-500">Champions from the Series Planner</span>
                      <select
                        aria-label="Planner game"
                        className="rounded-md border border-slate-700 bg-[#050d19] px-2 py-1 text-[11px] text-slate-100"
                        onChange={(event) => setDraftGameKey(event.target.value)}
                        value={draftGameKey || draftOptions[draftOptions.length - 1].key}
                      >
                        {draftOptions.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <button
                        className="rounded border border-teal-400/50 px-2 py-1 text-teal-200 hover:bg-teal-400/10"
                        onClick={handleFillFromDraft}
                        type="button"
                      >
                        Put picks on icons
                      </button>
                    </div>
                  ) : null}

                  {selectedElement ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3 rounded-md border border-slate-700/70 bg-[#071122] px-3 py-2 text-[11px]">
                      <span className={colorsFor(selectedElement.team).text}>
                        Selected:{" "}
                        {selectedElement.kind === "champion"
                          ? `${selectedElement.team ? teamName(series, selectedElement.team) : ""} ${ROLE_SHORT[selectedElement.role ?? "mid"]} · ${selectedElement.path.length} waypoint${selectedElement.path.length === 1 ? "" : "s"}`
                          : selectedElement.kind === "ward"
                            ? `${selectedElement.team ? teamName(series, selectedElement.team) : ""} ward`
                            : selectedElement.kind === "fight"
                              ? "fight marker"
                              : selectedElement.kind === "note"
                                ? "note pin"
                                : "drawing"}
                      </span>
                      {selectedElement.kind === "champion" ? (
                        <ChampionField
                          disabled={editingLocked}
                          // Remount when the champion changes elsewhere (planner draft, undo).
                          key={`${selectedElement.id}-${selectedElement.champion ?? ""}`}
                          onChange={(champion) => handleElementsChange(setChampion(mapElements, selectedElement.id, champion))}
                          value={selectedElement.champion ?? null}
                        />
                      ) : null}
                      {selectedElement.kind === "note" ? (
                        <input
                          aria-label="Note text"
                          autoFocus
                          className="min-w-0 flex-1 rounded border border-slate-600 bg-[#050d19] px-2 py-1 text-[11px] text-white outline-none focus:border-amber-300"
                          disabled={editingLocked}
                          maxLength={NOTE_PIN_MAX_LENGTH}
                          onBlur={(event) => {
                            if (!event.target.value.trim()) setLayerElements(setLabel(mapElements, selectedElement.id, "Note"));
                          }}
                          onChange={(event) => setLayerElements(setLabel(mapElements, selectedElement.id, event.target.value))}
                          placeholder="Type the note"
                          value={selectedElement.label ?? ""}
                        />
                      ) : null}
                      {selectedElement.kind === "champion" && selectedElement.path.length ? (
                        <button
                          className="text-amber-200 hover:underline disabled:opacity-40"
                          disabled={editingLocked}
                          onClick={() => handleElementsChange(clearPath(mapElements, selectedElement.id))}
                          type="button"
                        >
                          Clear arrow
                        </button>
                      ) : null}
                      <button
                        className="text-rose-300 hover:underline disabled:opacity-40"
                        disabled={editingLocked}
                        onClick={() => {
                          handleElementsChange(removeElement(mapElements, selectedElement.id));
                          setSelectedId(null);
                        }}
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}

                  {activeScenario ? (
                    <TimelineBar
                      activeStepId={activeStepId}
                      disabled={editingLocked}
                      onAdd={handleAddStep}
                      onPlay={() => {
                        setSelectedId(null);
                        setStepPlayIndex(0);
                      }}
                      onRemove={handleRemoveStep}
                      onSelect={selectStep}
                      onStop={() => setStepPlayIndex(null)}
                      onTimersChange={handleTimersChange}
                      onUpdate={handleUpdateStep}
                      playing={stepPlaying}
                      steps={workingSteps}
                      timers={timers}
                    />
                  ) : null}
                  {stepPlaying ? (
                    <p className="mt-1 text-[11px] text-teal-200" role="status">
                      Showing {playedStep ? `${formatClock(playedStep.time)} ${playedStep.label}` : "the base plan"}…
                    </p>
                  ) : null}

                  {activeScenario ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        className="min-w-44 rounded-md bg-[#c9a961] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-[#d8bb78] disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={playing || busy !== null || !dirty || stepPlaying}
                        onClick={() => void handleSave()}
                        type="button"
                      >
                        {busy === "save" ? "Saving…" : dirty ? "Save scenario" : "Saved"}
                      </button>
                      <button
                        className="min-w-44 rounded-md bg-teal-400 px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={playing || busy !== null || stepPlaying}
                        onClick={() => void handleRun()}
                        title={activeStep ? "Runs this timeline step as a preview" : dirty ? "Runs your unsaved changes as a preview" : "Runs the saved plan"}
                        type="button"
                      >
                        {busy === "run" ? "Running…" : playing ? "Playing…" : activeStep ? `Run ${formatClock(activeStep.time)} step` : "Run scenario"}
                      </button>
                      {dirty && activeScenario.saved_at ? <span className="text-[11px] text-amber-200">Unsaved map changes</span> : null}
                    </div>
                  ) : null}

                  <StrategyPanel
                    disabled={editingLocked}
                    gameType={workingGameType}
                    onApply={handleApplyStrategy}
                    series={series}
                  />

                  <p className="mt-3 text-[10px] leading-4 text-slate-500">
                    Summoner&apos;s Rift minimap from Riot Games Data Dragon. MacroMind isn&apos;t endorsed by Riot Games and doesn&apos;t
                    reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games
                    properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
                  </p>
                </div>
              </section>
              )}

              <ResultsPanel
                caption={activeScenario ? runCaption : null}
                playbackTick={playbackTick}
                result={activeScenario ? result : null}
                series={series}
              >
                <NotesPanel activeTab={notesTab} doc={notesDoc} onTabChange={openNotesTab} sources={notesSources} tabs={notesTabs} />
              </ResultsPanel>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}

// --- scenario header ------------------------------------------------------------

function ScenarioHeader({
  name,
  gameType,
  disabled,
  onNameChange,
  onGameTypeChange,
  onDelete,
  onDuplicate,
}: {
  name: string;
  gameType: GameType;
  disabled: boolean;
  onNameChange: (name: string) => void;
  onGameTypeChange: (gameType: GameType) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="scenario-name">Scenario name</label>
      <input
        className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#050d19] px-3 py-1.5 text-sm text-white outline-none focus:border-amber-300"
        disabled={disabled}
        id="scenario-name"
        maxLength={60}
        onChange={(event) => onNameChange(event.target.value)}
        value={name}
      />
      <label className="sr-only" htmlFor="scenario-game-type">Game phase</label>
      <select
        className="rounded-md border border-slate-700 bg-[#050d19] px-3 py-1.5 text-xs text-slate-100 focus:border-amber-300 focus:outline-none"
        disabled={disabled}
        id="scenario-game-type"
        onChange={(event) => onGameTypeChange(event.target.value as GameType)}
        value={gameType}
      >
        {GAME_TYPE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <button
        className="rounded-md border border-slate-600 px-3 py-1.5 text-xs text-slate-200 transition hover:border-slate-400 disabled:opacity-50"
        disabled={disabled}
        onClick={onDuplicate}
        title="Make a copy of this scenario, notes and timeline included"
        type="button"
      >
        Duplicate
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
  );
}

// --- champion on an icon ------------------------------------------------------------

function ChampionField({
  value,
  disabled,
  onChange,
}: {
  value: string | null;
  disabled: boolean;
  onChange: (champion: string | null) => void;
}) {
  const [text, setText] = useState(value ? (getChampionArt(value)?.displayName ?? value) : "");
  const art = getChampionArt(text);
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (art) onChange(art.ddragonId);
      }}
    >
      <label className="sr-only" htmlFor="icon-champion">Champion</label>
      <input
        className="w-32 rounded border border-slate-600 bg-[#050d19] px-2 py-1 text-[11px] text-white outline-none focus:border-amber-300"
        disabled={disabled}
        id="icon-champion"
        list="champion-names"
        onChange={(event) => {
          setText(event.target.value);
          const match = getChampionArt(event.target.value);
          if (match && match.ddragonId !== value) onChange(match.ddragonId);
        }}
        placeholder="Champion…"
        value={text}
      />
      <datalist id="champion-names">
        {CHAMPION_NAMES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {value ? (
        <button
          className="text-slate-400 hover:text-white hover:underline"
          disabled={disabled}
          onClick={() => {
            setText("");
            onChange(null);
          }}
          type="button"
        >
          Clear
        </button>
      ) : null}
    </form>
  );
}
