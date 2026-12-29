"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import NavBar from "@/components/NavBar";
import PrepDayTabs from "@/components/PrepDayTabs";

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
  type SeriesGridTeams,
  type SeriesSetupCreate,
  type TeamId,
} from "@/services/api";
import { ChampionSquare } from "@/features/champion-assets/ChampionArt";
import { getChampionArt } from "@/features/champion-assets/champion-assets";
import championManifest from "@/features/champion-assets/champion-manifest.json";

import ChampionPicker from "../series-planner/components/ChampionPicker";
import { matchGridTeam } from "../series-planner/planner-state";
import MapEditor, { clampView, DEFAULT_VIEW, type MapOverlayLabel, type MapView } from "./components/MapEditor";
import MapToolbar from "./components/MapToolbar";
import NotesPanel, { type NotesDoc, type NotesSource, type NotesTab } from "./components/NotesPanel";
import ResultsPanel from "./components/ResultsPanel";
import ScenariosModal from "./components/ScenariosModal";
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
import { BUTTON_GOLD, BUTTON_OUTLINE, BUTTON_TEAL, chip, FIELD, FIELD_SM, HEADING, INSET, PANEL } from "./theme";
import { useSeriesNotes } from "./use-series-notes";
import { lato } from "@/features/scouting/fonts";

type SeriesSetupBoardProps = {
  initialSeriesId: number | null;
};

type Feedback = { kind: "success" | "error"; message: string } | null;

const PLAYBACK_MS = 160;
const STEP_PLAYBACK_MS = 1500;
const UNDO_LIMIT = 50;
const ZOOM_STEP = 0.25;
const TIMERS_KEY = "series-setup-objective-timers";

// Every champion, from the bundled Data Dragon list, so the picker works without GRID.
const ALL_CHAMPIONS: ChampionCatalogItem[] = championManifest.champions.map((champion) => ({
  id: champion.id,
  name: champion.name,
  portrait_url: null,
  role: null,
}));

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
  const [scenariosOpen, setScenariosOpen] = useState(false);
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
        // There is always a scenario open, so every map tool works straight away.
        const latest = [...loadedScenarios].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        if (latest) {
          setScenarios(loadedScenarios);
          openScenario(latest);
        } else {
          const created = await api.createScenario(loaded.id);
          setScenarios([created]);
          setSeries({ ...loaded, scenario_count: 1 });
          openScenario(created);
        }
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

  async function handleSettingsSubmit(values: Required<SeriesSetupCreate>, gridTeams: SeriesGridTeams) {
    setSavingSettings(true);
    setFeedback(null);
    try {
      let saved = series ? await api.updateSeriesSetup(series.id, values) : await api.createSeriesSetup(values);
      // Store the chosen GRID teams too, so the overlay and the Planner pools find them.
      if (saved.team_a_grid_id !== gridTeams.team_a_grid_id || saved.team_b_grid_id !== gridTeams.team_b_grid_id) {
        const withIds = await api.setSeriesGridTeams(saved.id, gridTeams);
        saved = { ...saved, team_a_grid_id: withIds.team_a_grid_id, team_b_grid_id: withIds.team_b_grid_id };
      }
      setOverlay((current) => ({ ...current, on: false, labels: {} }));
      if (series) {
        setSeries(saved);
        setEditingSettings(false);
      } else {
        // A new series opens with its first scenario, so the map tools work right away.
        const created = await api.createScenario(saved.id);
        setSeries({ ...saved, scenario_count: 1 });
        setScenarios([created]);
        openScenario(created);
        window.history.replaceState(null, "", `/series-setup?seriesId=${saved.id}`);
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
      setScenariosOpen(false);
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
    setScenariosOpen(false);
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

  async function handleDeleteScenario(target: MapScenario) {
    if (!series) return;
    if (!window.confirm(`Delete “${target.name}”? Its map, timeline and notes are removed.`)) return;
    setBusy("delete");
    try {
      await api.deleteScenario(series.id, target.id);
      const rest = scenarios.filter((scenario) => scenario.id !== target.id);
      if (rest.length === 0) {
        // Never leave the series without a scenario: start a fresh one.
        const created = await api.createScenario(series.id);
        setScenarios([created]);
        setSeries((current) => (current ? { ...current, scenario_count: 1 } : current));
        openScenario(created);
      } else {
        setScenarios(rest);
        setSeries((current) => (current ? { ...current, scenario_count: rest.length } : current));
        if (target.id === activeId) openScenario([...rest].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]);
      }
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

  async function handleDuplicate(source: MapScenario) {
    if (!series) return;
    const isOpen = source.id === activeId;
    // The open scenario is copied as it is on screen; any other one as last saved.
    if (isOpen && (dirty || notesDirty) && source.saved_at && !window.confirm("The copy includes your unsaved changes. The original keeps its last save. Continue?")) {
      return;
    }
    setBusy("add");
    setFeedback(null);
    try {
      const body = {
        name: `${(isOpen ? workingName.trim() : "") || source.name} (copy)`.slice(0, 60),
        elements: isOpen ? workingElements : source.elements,
        steps: isOpen ? workingSteps : (source.steps ?? []),
        game_type: isOpen ? workingGameType : source.game_type,
        team_a_style: source.team_a_style,
        team_b_style: source.team_b_style,
      };
      const created = await api.createScenario(series.id, body);
      // Save it straight away so the copy counts as saved.
      const copy = await api.saveScenario(series.id, created.id, body);
      const copiedNotes = isOpen ? notes : source.notes;
      const withNotes = copiedNotes.trim() ? await api.updateScenarioNotes(series.id, copy.id, copiedNotes) : copy;
      setScenarios((list) => [...list, withNotes]);
      setSeries((current) => (current ? { ...current, scenario_count: current.scenario_count + 1 } : current));
      openScenario(withNotes);
      setScenariosOpen(false);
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
    <main className={`${lato.className} min-h-screen bg-[radial-gradient(ellipse_at_top,_#0c1e2b_0%,_#010A13_62%)] text-[#F0E6D2]`}>
      <NavBar current="prep-day" seriesId={series?.id ?? null} />

      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[28px] font-bold uppercase leading-tight tracking-[0.12em] text-[#F0E6D2] sm:text-[32px]">Series Setup</h1>
            <p className="mt-1 text-xs text-[#A09B8C]">
              {series
                ? `${series.blue_team} vs ${series.red_team} · Best of ${series.best_of}${series.fearless ? " · Fearless" : ""}`
                : "Create the series, then sketch map scenarios and run them before draft prep."}
            </p>
          </div>
          <PrepDayTabs current="series-setup" seriesId={series?.id ?? null} />
          {series ? (
            <div className="flex flex-wrap items-center gap-2">
              {!editingSettings ? (
                <button
                  className={`${BUTTON_OUTLINE} !px-4 !py-2 font-display uppercase tracking-wider text-[#C8AA6E]`}
                  onClick={() => setEditingSettings(true)}
                  type="button"
                >
                  Edit settings
                </button>
              ) : null}
              <Link
                className={`${BUTTON_TEAL} !px-4 !py-2`}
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
          <p className={`${PANEL} p-6 text-sm text-[#A09B8C]`}>Loading series…</p>
        ) : !series || editingSettings ? (
          <section className={`${PANEL} p-5 sm:p-6`}>
            <h2 className={HEADING}>
              {series ? "Edit series settings" : "New series"}
            </h2>
            <div className="mt-4">
              <SeriesSettingsForm
                initial={series}
                key={series?.updated_at ?? "new"}
                onCancel={series ? () => setEditingSettings(false) : undefined}
                onSubmit={(values, gridTeams) => void handleSettingsSubmit(values, gridTeams)}
                submitting={savingSettings}
              />
            </div>
            {!series ? (
              <form
                className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#785A28]/60 pt-4 text-xs text-[#A09B8C]"
                onSubmit={(event) => {
                  event.preventDefault();
                  const id = Number(loadIdInput.trim());
                  if (Number.isSafeInteger(id) && id > 0) void loadSeries(id);
                  else setFeedback({ kind: "error", message: "Enter a valid series ID." });
                }}
              >
                <label htmlFor="load-series-id">Or open an existing series:</label>
                <input
                  className={`${FIELD_SM} w-28 py-1.5`}
                  id="load-series-id"
                  inputMode="numeric"
                  onChange={(event) => setLoadIdInput(event.target.value)}
                  placeholder="Series ID"
                  value={loadIdInput}
                />
                <button className={BUTTON_OUTLINE} type="submit">
                  Open
                </button>
              </form>
            ) : null}
          </section>
        ) : null}

        {series && !loadingSeries ? (
          <>
            <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
              <section className={`${PANEL} min-w-0 p-4`}>
                <ScenarioHeader
                  count={scenarios.length}
                  disabled={!activeScenario || playing || busy !== null}
                  gameType={workingGameType}
                  name={workingName}
                  onGameTypeChange={setWorkingGameType}
                  onNameChange={setWorkingName}
                  onOpenScenarios={() => setScenariosOpen(true)}
                />

                <div className="mx-auto max-w-[760px] rounded-sm border border-[#785A28]/60 bg-[#010A13] p-2 [&:fullscreen]:flex [&:fullscreen]:items-center [&:fullscreen]:justify-center" ref={mapFrameRef}>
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
                      <span className="text-[#A09B8C]">Opponent overlay</span>
                      {(["team_a", "team_b"] as TeamId[]).map((team) => (
                        <button
                          aria-pressed={overlay.team === team}
                          className={chip(overlay.team === team)}
                          key={team}
                          onClick={() => void loadOverlay(team)}
                          type="button"
                        >
                          <span className={colorsFor(team).text}>{teamName(series, team)}</span>
                        </button>
                      ))}
                      <span className="text-[#A09B8C]">
                        {overlay.loading
                          ? "Loading…"
                          : "Latest lineup from match data: most played champions, gold difference at 15, first blood and kill participation."}
                      </span>
                    </div>
                  ) : null}

                  {draftOptions.length && !editingLocked && (tool.kind === "place-champion" || selectedElement?.kind === "champion") ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-[#A09B8C]">Champions from the Series Planner</span>
                      <select
                        aria-label="Planner game"
                        className={FIELD_SM}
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
                        className={BUTTON_OUTLINE}
                        onClick={handleFillFromDraft}
                        type="button"
                      >
                        Put picks on icons
                      </button>
                    </div>
                  ) : null}

                  {selectedElement ? (
                    <div className={`${INSET} mt-2 flex flex-wrap items-center gap-3 px-3 py-2 text-[11px]`}>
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
                          key={selectedElement.id}
                          onChange={(champion) => handleElementsChange(setChampion(mapElements, selectedElement.id, champion))}
                          title={`${selectedElement.team ? teamName(series, selectedElement.team) : ""} ${ROLE_SHORT[selectedElement.role ?? "mid"]} champion`.trim()}
                          value={selectedElement.champion ?? null}
                        />
                      ) : null}
                      {selectedElement.kind === "note" ? (
                        <input
                          aria-label="Note text"
                          autoFocus
                          className={`${FIELD_SM} min-w-0 flex-1`}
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
                          className="text-[#C8AA6E] hover:underline disabled:opacity-40"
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
                    <p className="mt-1 text-[11px] text-[#0AC8B9]" role="status">
                      Showing {playedStep ? `${formatClock(playedStep.time)} ${playedStep.label}` : "the base plan"}…
                    </p>
                  ) : null}

                  {activeScenario ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        className={`${BUTTON_GOLD} min-w-44 !py-3 text-sm`}
                        disabled={playing || busy !== null || !dirty || stepPlaying}
                        onClick={() => void handleSave()}
                        type="button"
                      >
                        {busy === "save" ? "Saving…" : dirty ? "Save scenario" : "Saved"}
                      </button>
                      <button
                        className={`${BUTTON_TEAL} min-w-44 !py-3 text-sm`}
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
                    layout={layout}
                    onApply={handleApplyStrategy}
                    series={series}
                  />

                  <p className="mt-3 text-[10px] leading-4 text-[#A09B8C]/80">
                    Summoner&apos;s Rift minimap from Riot Games Data Dragon. MacroMind isn&apos;t endorsed by Riot Games and doesn&apos;t
                    reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games
                    properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
                  </p>
                </div>
              </section>

              <ResultsPanel
                caption={activeScenario ? runCaption : null}
                playbackTick={playbackTick}
                result={activeScenario ? result : null}
                series={series}
              >
                <NotesPanel activeTab={notesTab} doc={notesDoc} onTabChange={openNotesTab} sources={notesSources} tabs={notesTabs} />
              </ResultsPanel>
            </div>

            <ScenariosModal
              activeDirty={dirty || notesDirty}
              activeId={activeId}
              busy={busy !== null}
              layout={layout}
              onClose={() => setScenariosOpen(false)}
              onCreate={() => void handleAddScenario()}
              onDelete={(scenario) => void handleDeleteScenario(scenario)}
              onDuplicate={(scenario) => void handleDuplicate(scenario)}
              onOpen={handleSelectScenario}
              open={scenariosOpen}
              scenarios={scenarios}
              series={series}
            />
          </>
        ) : null}
      </div>
    </main>
  );
}

// --- scenario header ------------------------------------------------------------

function ScenarioHeader({
  count,
  name,
  gameType,
  disabled,
  onNameChange,
  onGameTypeChange,
  onOpenScenarios,
}: {
  count: number;
  name: string;
  gameType: GameType;
  disabled: boolean;
  onNameChange: (name: string) => void;
  onGameTypeChange: (gameType: GameType) => void;
  onOpenScenarios: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button
        aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-sm border border-[#C8AA6E] bg-[#785A28]/30 px-3 py-2 font-display text-[11px] font-bold uppercase tracking-[1.6px] text-[#F0E6D2] transition hover:bg-[#785A28]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
        onClick={onOpenScenarios}
        type="button"
      >
        <svg aria-hidden="true" fill="none" height="14" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" width="14">
          <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
        </svg>
        Scenarios ({count})
      </button>
      <label className="sr-only" htmlFor="scenario-name">Scenario name</label>
      <input
        className={`${FIELD} min-w-0 flex-1 !w-auto`}
        disabled={disabled}
        id="scenario-name"
        maxLength={60}
        onChange={(event) => onNameChange(event.target.value)}
        value={name}
      />
      <label className="sr-only" htmlFor="scenario-game-type">Game phase</label>
      <select
        className={`${FIELD} !w-auto`}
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
    </div>
  );
}

// --- champion on an icon ------------------------------------------------------------

function ChampionField({
  value,
  title,
  disabled,
  onChange,
}: {
  value: string | null;
  title: string;
  disabled: boolean;
  onChange: (champion: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const name = value ? (getChampionArt(value)?.displayName ?? value) : null;
  return (
    <span className="flex items-center gap-2">
      <button
        aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-sm border border-[#785A28] bg-[#010A13] py-0.5 pl-0.5 pr-2.5 text-[11px] font-semibold text-[#F0E6D2] transition hover:border-[#C8AA6E] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
        disabled={disabled}
        onClick={() => setOpen(true)}
        type="button"
      >
        {name ? (
          <ChampionSquare name={name} size={24} />
        ) : (
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-[3px] border border-dashed border-[#785A28] text-[#A09B8C]">+</span>
        )}
        {name ?? "Choose champion"}
      </button>
      {value ? (
        <button
          className="text-[#A09B8C] hover:text-[#F0E6D2] hover:underline"
          disabled={disabled}
          onClick={() => onChange(null)}
          type="button"
        >
          Clear
        </button>
      ) : null}
      <ChampionPicker
        champions={ALL_CHAMPIONS}
        onClose={() => setOpen(false)}
        onSelect={(champion) => {
          onChange(champion.id);
          setOpen(false);
        }}
        open={open}
        selectedId={value}
        title={title}
      />
    </span>
  );
}
