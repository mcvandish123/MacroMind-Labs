"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import NavBar from "@/components/NavBar";
import PrepDayTabs from "@/components/PrepDayTabs";

import ChampionPicker from "./components/ChampionPicker";
import ChampionPoolsPanel, { type ChampionPoolContext } from "./components/ChampionPoolsPanel";
import ChampionGridDialog from "./components/ChampionGridDialog";
import LiveInsightsPanel from "./components/LiveInsightsPanel";
import PlayerProfileDialog from "./components/PlayerProfileDialog";
import PlayerStatsPopover from "./components/PlayerStatsPopover";
import SlotEditMenu from "./components/SlotEditMenu";
import DraftFeedbackToast, { type PlannerFeedback } from "./components/DraftFeedbackToast";
import { ChampionSquare, PlayerCard } from "@/features/champion-assets/ChampionArt";
import {
  createEmptyDraft,
  createEmptyScenarioSnapshots,
  createInitialSnapshot,
  createScenarioSnapshotAtBoundary,
  createSeriesConfig,
  DRAFT_ROLES,
  findSlotActionIndex,
  getRolePick,
  getTeamBanSlots,
  getTeamBanCount,
  getTeamPickCount,
  getFearlessLockedChampions,
  getChampionAvailability,
  getFirstOpenBanSlot,
  getOverflowCount,
  isCurrentDraftActionResponse,
  matchGridTeam,
  normalizeBanSlots,
  pushDraftHistory,
  removeDraftSlot,
  replaceDraftActionAt,
  restoreIglRoles,
  restorePlannerSnapshot,
  SCENARIO_BRANCHES,
  undoDraftActions,
  type DraftHistory,
  type DraftRole,
  type DraftSlot,
  type ScenarioBranch,
  type ScenarioSnapshots,
} from "./planner-state";
import type {
  ChampionCatalogItem,
  ChampionCatalogResponse,
  CompletedGame,
  DraftAction,
  DraftBranch,
  DraftState,
  GridTeam,
  PlannerDraft,
  Series,
  SeriesScore,
  TeamId,
  TeamPools,
  TeamSideAssignments,
} from "@/services/api";
import { api } from "@/services/api";

type PlannerBoardProps = {
  initialSeriesId: number | null;
};

type CatalogView = {
  response: ChampionCatalogResponse | null;
  loading: boolean;
  error: string | null;
};

type SelectionTarget =
  | { kind: "pick"; teamId: TeamId; role: DraftRole; mode: "add" | "replace" }
  | { kind: "ban"; teamId: TeamId; slot: number; mode: "add" | "replace" };

type SlotEditMenuState = {
  target: DraftSlot;
  action: DraftAction;
  anchor: HTMLElement;
};

type PlannerModalState =
  | { kind: "profile"; teamId: TeamId; role: DraftRole }
  | { kind: "fearless"; teamId: TeamId }
  | { kind: "pool"; context: ChampionPoolContext };

const TEAM_IDS: TeamId[] = ["team_a", "team_b"];
const SCENARIO_LABELS: Record<ScenarioBranch, string> = {
  scenario_a: "Scenario A",
  scenario_b: "Scenario B",
  scenario_c: "Scenario C",
};

function getWinsNeeded(bestOf: 3 | 5): number {
  return Math.floor(bestOf / 2) + 1;
}

function getTeamName(series: Series, teamId: TeamId): string {
  return teamId === "team_a" ? series.blue_team : series.red_team;
}

const FEARLESS_PREVIEW_SIZE = 5;

function TeamDraftPanel({
  draft,
  teamId,
  teamName,
  championNames,
  completedGames,
  fearless,
  players,
  iglRole,
  statsRole,
  onToggleIgl,
  canChooseChampions,
  actionPending,
  editingSlot,
  onPick,
  onBan,
  onEditSlot,
  onPlayerFocus,
  onPlayerProfile,
  onFearlessOverflow,
}: {
  draft: DraftState;
  teamId: TeamId;
  teamName: string;
  championNames: Map<string, string>;
  completedGames: CompletedGame[];
  fearless: boolean;
  players: TeamPools | null;
  iglRole: DraftRole | null;
  statsRole: DraftRole | null;
  onToggleIgl: (teamId: TeamId, role: DraftRole) => void;
  canChooseChampions: boolean;
  actionPending: boolean;
  editingSlot: DraftSlot | null;
  onPick: (teamId: TeamId, role: DraftRole) => void;
  onBan: (teamId: TeamId, slot: number) => void;
  onEditSlot: (target: DraftSlot, action: DraftAction, trigger: HTMLElement) => void;
  onPlayerFocus: (teamId: TeamId, role: DraftRole, anchor: HTMLElement | null) => void;
  onPlayerProfile: (teamId: TeamId, role: DraftRole, trigger: HTMLElement) => void;
  onFearlessOverflow: (teamId: TeamId, trigger: HTMLElement) => void;
}) {
  const banSlots = getTeamBanSlots(draft, teamId);
  const picks = getTeamPickCount(draft, teamId);
  const bansRemaining = 5 - getTeamBanCount(draft, teamId);
  const firstOpenBanSlot = getFirstOpenBanSlot(draft, teamId);
  const side = draft.team_sides?.[teamId];
  const nameOf = (championId: string) => championNames.get(championId) ?? championId;
  const fearlessLocks = fearless ? getFearlessLockedChampions(completedGames) : [];
  const fearlessOverflow = getOverflowCount(fearlessLocks.length, FEARLESS_PREVIEW_SIZE);

  return (
    <section aria-label={`${teamName} draft`} className="min-w-0">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-bold uppercase tracking-[0.14em] text-teal-300" title={teamName}>
            {teamName}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[10px] uppercase tracking-wider text-slate-500">
            {side ? (
              <span
                className={`font-display text-base font-bold tracking-[0.14em] ${side === "blue" ? "text-sky-400" : "text-rose-400"}`}
              >
                {side} side
              </span>
            ) : null}
            <span>{picks}/5 picks</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1 text-[11px] uppercase tracking-wider text-slate-400">
            <span aria-hidden="true" className="text-rose-400">⊘</span> Bans
          </span>
          <ol aria-label={`${teamName} bans`} className="flex gap-1">
            {banSlots.map((ban, index) => {
              const isEditing = editingSlot?.kind === "ban" && editingSlot.teamId === teamId && editingSlot.slot === index;
              return (
                <li
                  className="focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
                  data-draft-slot={`ban:${teamId}:${index}`}
                  key={`ban-slot-${index}`}
                  tabIndex={-1}
                >
                  {ban ? (
                    <button
                      aria-haspopup="menu"
                      aria-label={`${ban.champion_id ? nameOf(ban.champion_id) : "Skipped"} ban in ${teamName} slot ${index + 1}; edit champion`}
                      className={`flex h-[35px] w-10 items-center justify-center rounded-[3px] transition focus-visible:outline-2 focus-visible:outline-[#C8AA6E] ${isEditing ? "ring-2 ring-[#C8AA6E]" : ""}`}
                      disabled={actionPending}
                      onClick={(event) => onEditSlot(
                        { kind: "ban", teamId, slot: index },
                        ban,
                        event.currentTarget,
                      )}
                      title={ban.champion_id ? `${nameOf(ban.champion_id)} · edit ban` : "Skipped ban · edit"}
                      type="button"
                    >
                      {ban.champion_id ? (
                        <ChampionSquare fallbackUrl={null} name={nameOf(ban.champion_id)} size={40} state="banned" />
                      ) : (
                        <span className="flex h-[35px] w-10 items-center justify-center rounded-[3px] border border-dashed border-rose-400/40 text-[8px] uppercase tracking-wide text-rose-200/70">
                          None
                        </span>
                      )}
                    </button>
                  ) : (
                    <button
                      aria-label={`Add a ban for ${teamName}`}
                      className="flex h-[35px] w-10 items-center justify-center rounded-[3px] border border-dashed border-rose-400/40 text-sm text-rose-200/70 transition hover:border-rose-300 hover:bg-rose-950/40 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-teal-300"
                      disabled={!canChooseChampions || actionPending || bansRemaining === 0 || index !== firstOpenBanSlot}
                      onClick={() => onBan(teamId, index)}
                      title={index === firstOpenBanSlot ? "Add ban" : "Empty ban slot"}
                      type="button"
                    >
                      {index === firstOpenBanSlot ? "+" : ""}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {DRAFT_ROLES.map((role) => {
          const pick = getRolePick(draft, teamId, role);
          const player = players?.players.find((candidate) => candidate.role === role);
          return (
            <PlayerCard
              canPick={canChooseChampions && !actionPending}
              championName={pick?.champion_id ? nameOf(pick.champion_id) : null}
              editing={editingSlot?.kind === "pick" && editingSlot.teamId === teamId && editingSlot.role === role}
              igl={iglRole === role}
              statsOpen={statsRole === role}
              key={role}
              slotFocusId={`pick:${teamId}:${role}`}
              onPick={() => onPick(teamId, role)}
              onEditChampion={pick && !actionPending
                ? (trigger) => onEditSlot({ kind: "pick", teamId, role }, pick, trigger)
                : undefined}
              onToggleIgl={() => onToggleIgl(teamId, role)}
              onOpenProfile={player ? (trigger) => onPlayerProfile(teamId, role, trigger) : undefined}
              onPointerFocus={player ? (anchor) => onPlayerFocus(teamId, role, anchor) : undefined}
              playerName={player?.name ?? null}
              role={role}
            />
          );
        })}
      </div>

      {fearless && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1 text-[11px] uppercase tracking-wider text-slate-400">
            <span aria-hidden="true">🔒</span> Fearless
          </span>
          {fearlessLocks.length === 0 ? (
            <span className="text-[11px] text-slate-500">No champions locked yet</span>
          ) : (
            <ol aria-label={`${teamName} Fearless locks`} className="flex flex-wrap gap-1">
              {fearlessLocks.slice(0, FEARLESS_PREVIEW_SIZE).map((championId) => (
                <li key={championId}>
                  <ChampionSquare name={nameOf(championId)} size={40} state="locked" />
                </li>
              ))}
              {fearlessOverflow > 0 ? (
                <li>
                  <button
                    aria-haspopup="dialog"
                    aria-label={`View ${fearlessOverflow} more ${teamName} Fearless locked champions`}
                    className="flex h-[35px] min-w-10 items-center justify-center rounded-[3px] border border-[#785A28] px-1 text-[11px] text-[#C8AA6E] hover:border-[#C8AA6E] focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
                    onClick={(event) => onFearlessOverflow(teamId, event.currentTarget)}
                    title={fearlessLocks.slice(FEARLESS_PREVIEW_SIZE).map(nameOf).join(", ")}
                    type="button"
                  >
                    +{fearlessOverflow}
                  </button>
                </li>
              ) : null}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

export default function PlannerBoard({ initialSeriesId }: PlannerBoardProps) {
  const initialSnapshot = createInitialSnapshot();
  const [series, setSeries] = useState<Series | null>(null);
  const [seriesIdInput, setSeriesIdInput] = useState(initialSeriesId?.toString() ?? "");
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState>(initialSnapshot.draft);
  const [mainDraft, setMainDraft] = useState<DraftState>(initialSnapshot.draft);
  const [scenarioSnapshots, setScenarioSnapshots] = useState<ScenarioSnapshots>(createEmptyScenarioSnapshots);
  const [activeBranch, setActiveBranch] = useState<DraftBranch>("main");
  const [forkBoundarySelection, setForkBoundarySelection] = useState<number | null>(null);
  const draftRef = useRef(draft);
  const draftRevision = useRef(0);
  const actionRequestId = useRef(0);
  const completionRequestId = useRef(0);
  const [completedGames, setCompletedGames] = useState<CompletedGame[]>(initialSnapshot.completedGames);
  const [score, setScore] = useState<SeriesScore>(initialSnapshot.score);
  const [seriesFinished, setSeriesFinished] = useState(false);
  const [catalog, setCatalog] = useState<CatalogView>({ response: null, loading: true, error: null });
  const [selectionTarget, setSelectionTarget] = useState<SelectionTarget | null>(null);
  const [slotEditMenu, setSlotEditMenu] = useState<SlotEditMenuState | null>(null);
  const [draftHistories, setDraftHistories] = useState<Record<DraftBranch, DraftHistory>>({
    main: [],
    scenario_a: [],
    scenario_b: [],
    scenario_c: [],
  });
  const [actionPending, setActionPending] = useState(false);
  const [completionPending, setCompletionPending] = useState(false);
  const [feedback, setFeedback] = useState<PlannerFeedback | null>(null);
  const [teamPools, setTeamPools] = useState<Record<TeamId, TeamPools | null>>({ team_a: null, team_b: null });
  const [gridTeams, setGridTeams] = useState<GridTeam[] | null>(null);
  const [gridTeamsError, setGridTeamsError] = useState(false);
  const [gridTeamOverrides, setGridTeamOverrides] = useState<Partial<Record<TeamId, string | null>>>({});
  const gridTeamSaveVersion = useRef(0);
  const seriesLoadVersion = useRef(0);
  const draftPersistenceSeriesId = useRef<number | null>(null);
  const draftSaveVersion = useRef(0);
  const draftSaveQueue = useRef<Promise<void>>(Promise.resolve());
  // In-game leader per team, chosen by the coach; kept for the whole series.
  const [iglRoles, setIglRoles] = useState<Record<TeamId, DraftRole | null>>({ team_a: null, team_b: null });
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [hoveredPlayer, setHoveredPlayer] = useState<{ teamId: TeamId; role: DraftRole; anchor: HTMLElement } | null>(null);
  const [activeModal, setActiveModal] = useState<PlannerModalState | null>(null);
  const modalTriggerRef = useRef<HTMLElement | null>(null);
  const hoverHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissFeedback = useCallback(() => setFeedback(null), []);
  const toggleIgl = useCallback((teamId: TeamId, role: DraftRole) => {
    setIglRoles((previous) => ({ ...previous, [teamId]: previous[teamId] === role ? null : role }));
  }, []);
  const handlePlayerFocus = useCallback((teamId: TeamId, role: DraftRole, anchor: HTMLElement | null) => {
    if (hoverHideTimer.current) clearTimeout(hoverHideTimer.current);
    hoverHideTimer.current = null;
    if (anchor) {
      setHoveredPlayer({ teamId, role, anchor });
    } else {
      hoverHideTimer.current = setTimeout(() => {
        setHoveredPlayer(null);
        hoverHideTimer.current = null;
      }, 140);
    }
  }, []);
  const dismissPlayerStats = useCallback(() => {
    if (hoverHideTimer.current) clearTimeout(hoverHideTimer.current);
    hoverHideTimer.current = null;
    setHoveredPlayer(null);
  }, []);
  const openPlayerProfile = useCallback((teamId: TeamId, role: DraftRole, trigger: HTMLElement) => {
    dismissPlayerStats();
    modalTriggerRef.current = trigger;
    setActiveModal({ kind: "profile", teamId, role });
  }, [dismissPlayerStats]);
  const openFearlessModal = useCallback((teamId: TeamId, trigger: HTMLElement) => {
    modalTriggerRef.current = trigger;
    setHoveredPlayer(null);
    setActiveModal({ kind: "fearless", teamId });
  }, []);
  const openPoolModal = useCallback((context: ChampionPoolContext, trigger: HTMLElement) => {
    modalTriggerRef.current = trigger;
    setHoveredPlayer(null);
    setActiveModal({ kind: "pool", context });
  }, []);
  useEffect(() => () => {
    if (hoverHideTimer.current) clearTimeout(hoverHideTimer.current);
  }, []);
  const handlePoolsChange = useCallback((teamId: TeamId, pools: TeamPools | null) => {
    setTeamPools((previous) => (previous[teamId] === pools ? previous : { ...previous, [teamId]: pools }));
  }, []);
  const persistGridTeamIds = useCallback((seriesId: number, ids: Record<TeamId, string | null>) => {
    const requestVersion = ++gridTeamSaveVersion.current;
    void api
      .setSeriesGridTeams(seriesId, {
        team_a_grid_id: ids.team_a,
        team_b_grid_id: ids.team_b,
      })
      .then((updated) => {
        if (requestVersion === gridTeamSaveVersion.current) {
          setSeries((current) => (current?.id === seriesId ? updated : current));
        }
      })
      .catch((error) => {
        if (requestVersion === gridTeamSaveVersion.current) {
          setFeedback({
            kind: "error",
            message: `GRID team selection is active for this view but could not be saved: ${error instanceof Error ? error.message : "the series migration may be unavailable"}`,
          });
        }
      });
  }, []);
  const forkBoundary = Math.min(forkBoundarySelection ?? mainDraft.actions.length, mainDraft.actions.length);
  const scenariosCreated = SCENARIO_BRANCHES.every((branch) => scenarioSnapshots[branch] !== null);
  const activeCompletedGames =
    activeBranch === "main" ? completedGames : scenarioSnapshots[activeBranch]?.completedGames ?? [];

  const commitDraft = useCallback((nextDraft: DraftState) => {
    draftRef.current = nextDraft;
    draftRevision.current += 1;
    if (nextDraft.branch === "main") {
      setMainDraft(nextDraft);
    } else {
      const scenarioBranch = nextDraft.branch;
      setScenarioSnapshots((previous) => {
        const snapshot = previous[scenarioBranch];
        return snapshot ? { ...previous, [scenarioBranch]: { ...snapshot, draft: nextDraft } } : previous;
      });
    }
    setDraft(nextDraft);
  }, []);

  const activateBranch = useCallback(
    (branch: DraftBranch) => {
      let nextDraft: DraftState | undefined;
      if (branch === "main") nextDraft = mainDraft;
      else nextDraft = scenarioSnapshots[branch]?.draft;
      if (!nextDraft) return;

      actionRequestId.current += 1;
      completionRequestId.current += 1;
      draftRevision.current += 1;
      draftRef.current = nextDraft;
      setActiveBranch(branch);
      setDraft(nextDraft);
      setSelectionTarget(null);
      setSlotEditMenu(null);
      setActionPending(false);
      setCompletionPending(false);
      setFeedback(null);
    },
    [mainDraft, scenarioSnapshots],
  );

  const cloneScenariosFromBoundary = useCallback(() => {
    const mainSnapshot = { draft: mainDraft, completedGames, score };
    const nextScenarios: ScenarioSnapshots = {
      scenario_a: createScenarioSnapshotAtBoundary(mainSnapshot, forkBoundary, "scenario_a"),
      scenario_b: createScenarioSnapshotAtBoundary(mainSnapshot, forkBoundary, "scenario_b"),
      scenario_c: createScenarioSnapshotAtBoundary(mainSnapshot, forkBoundary, "scenario_c"),
    };
    const firstScenario = nextScenarios.scenario_a;
    if (!firstScenario) return;

    setScenarioSnapshots(nextScenarios);
    actionRequestId.current += 1;
    completionRequestId.current += 1;
    draftRevision.current += 1;
    draftRef.current = firstScenario.draft;
    setActiveBranch("scenario_a");
    setDraft(firstScenario.draft);
    setSelectionTarget(null);
    setSlotEditMenu(null);
    setDraftHistories((previous) => ({
      ...previous,
      scenario_a: [],
      scenario_b: [],
      scenario_c: [],
    }));
    setActionPending(false);
    setCompletionPending(false);
    setFeedback({
      kind: "success",
      message: `Scenario A, B and C copied from the main draft after ${forkBoundary} actions.`,
    });
  }, [completedGames, forkBoundary, mainDraft, score]);

  const loadCatalog = useCallback(async () => {
    try {
      const response = await api.getChampions();
      setCatalog({ response, loading: false, error: null });
    } catch (error) {
      setCatalog({
        response: null,
        loading: false,
        error: error instanceof Error ? error.message : "Unable to contact the champion catalog.",
      });
    }
  }, []);

  const loadSeriesById = useCallback(
    async (rawId: string) => {
      const parsedId = Number(rawId.trim());
      if (!Number.isSafeInteger(parsedId) || parsedId < 1) {
        setSeriesError("Enter a valid existing series ID.");
        return;
      }

      const requestVersion = ++seriesLoadVersion.current;
      actionRequestId.current += 1;
      completionRequestId.current += 1;
      draftRevision.current += 1;
      gridTeamSaveVersion.current += 1;
      draftPersistenceSeriesId.current = null;
      setSeries(null);
      setSeriesError(null);
      setSeriesLoading(true);
      setFeedback(null);
      setInsightsOpen(false);
      setActiveModal(null);
      setHoveredPlayer(null);
      setSelectionTarget(null);
      setSlotEditMenu(null);
      setDraftHistories({ main: [], scenario_a: [], scenario_b: [], scenario_c: [] });
      setActiveBranch("main");
      setScenarioSnapshots(createEmptyScenarioSnapshots());
      setForkBoundarySelection(null);
      setIglRoles({ team_a: null, team_b: null });
      setGridTeamOverrides({});
      const nextSnapshot = createInitialSnapshot();
      commitDraft(nextSnapshot.draft);
      setCompletedGames(nextSnapshot.completedGames);
      setScore(nextSnapshot.score);
      setSeriesFinished(false);

      try {
        const loadedSeries = await api.getSeries(parsedId);
        if (requestVersion !== seriesLoadVersion.current) return;
        setSeries(loadedSeries);

        let savedDraft: PlannerDraft | null;
        try {
          savedDraft = await api.getPlannerDraft(parsedId);
        } catch (error) {
          if (requestVersion === seriesLoadVersion.current) {
            setFeedback({
              kind: "error",
              message: `Series loaded, but its saved Planner draft could not be read: ${error instanceof Error ? error.message : "draft storage is unavailable"}`,
            });
          }
          return;
        }
        if (requestVersion !== seriesLoadVersion.current) return;

        if (savedDraft) {
          const main = restorePlannerSnapshot(savedDraft.main);
          setIglRoles(restoreIglRoles(savedDraft.igl_roles));
          const nextScenarios: ScenarioSnapshots = {
            scenario_a: savedDraft.scenario_a ? restorePlannerSnapshot(savedDraft.scenario_a) : null,
            scenario_b: savedDraft.scenario_b ? restorePlannerSnapshot(savedDraft.scenario_b) : null,
            scenario_c: savedDraft.scenario_c ? restorePlannerSnapshot(savedDraft.scenario_c) : null,
          };
          setMainDraft(main.draft);
          setCompletedGames(main.completedGames);
          setScore(main.score);
          setScenarioSnapshots(nextScenarios);
          setSeriesFinished(
            main.score.team_a >= getWinsNeeded(loadedSeries.best_of) ||
              main.score.team_b >= getWinsNeeded(loadedSeries.best_of),
          );
          commitDraft(main.draft);
        }
        draftPersistenceSeriesId.current = parsedId;
      } catch (error) {
        if (requestVersion !== seriesLoadVersion.current) return;
        setSeriesError(
          error instanceof Error
            ? error.message
            : "Could not load this series. Confirm its ID in Series Setup and try again.",
        );
      } finally {
        if (requestVersion === seriesLoadVersion.current) setSeriesLoading(false);
      }
    },
    [commitDraft],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCatalog();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCatalog]);

  useEffect(() => {
    let active = true;
    api
      .getGridTeams()
      .then((teams) => active && setGridTeams(teams))
      .catch(() => active && setGridTeamsError(true));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialSeriesId === null) return;
    const timer = window.setTimeout(() => {
      void loadSeriesById(String(initialSeriesId));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialSeriesId, loadSeriesById]);

  const champions = useMemo(
    () => (catalog.response?.status === "available" ? catalog.response.champions : []),
    [catalog.response],
  );
  const canChooseChampions = champions.length > 0 && !catalog.loading;
  const championNames = useMemo(
    () => new Map(champions.map((champion) => [champion.id, champion.name])),
    [champions],
  );
  const winsNeeded = series ? getWinsNeeded(series.best_of) : 0;
  const teamAName = series ? getTeamName(series, "team_a") : "Team A";
  const teamBName = series ? getTeamName(series, "team_b") : "Team B";
  const autoMatchedGridTeamIds = useMemo(
    () => ({
      team_a: series?.team_a_grid_id ?? (gridTeams ? matchGridTeam(teamAName, gridTeams)?.team_id : null) ?? null,
      team_b: series?.team_b_grid_id ?? (gridTeams ? matchGridTeam(teamBName, gridTeams)?.team_id : null) ?? null,
    }),
    [gridTeams, series, teamAName, teamBName],
  );
  const gridTeamIds = useMemo(
    () => ({
      team_a: Object.prototype.hasOwnProperty.call(gridTeamOverrides, "team_a")
        ? gridTeamOverrides.team_a ?? null
        : autoMatchedGridTeamIds.team_a,
      team_b: Object.prototype.hasOwnProperty.call(gridTeamOverrides, "team_b")
        ? gridTeamOverrides.team_b ?? null
        : autoMatchedGridTeamIds.team_b,
    }),
    [autoMatchedGridTeamIds, gridTeamOverrides],
  );
  const currentBlueSideTeam = draft.team_sides
    ? TEAM_IDS.find((teamId) => draft.team_sides?.[teamId] === "blue") ?? ""
    : "";
  const completeDraft = TEAM_IDS.every(
    (teamId) => getTeamPickCount(draft, teamId) === 5 && getTeamBanCount(draft, teamId) === 5,
  );
  const activeSeriesId = series?.id ?? null;
  const activeBranchScore = activeBranch === "main" ? score : scenarioSnapshots[activeBranch]?.score ?? score;
  const draftLocked = activeBranch === "main"
    ? seriesFinished
    : activeBranchScore.team_a >= winsNeeded || activeBranchScore.team_b >= winsNeeded;
  const activeDraftHistory = draftHistories[activeBranch];
  const editingSlot: DraftSlot | null = selectionTarget?.mode === "replace"
    ? selectionTarget
    : slotEditMenu?.target ?? null;

  useEffect(() => {
    if (!series || !gridTeams) return;
    const resolved = autoMatchedGridTeamIds;
    if (
      (!series.team_a_grid_id && resolved.team_a) ||
      (!series.team_b_grid_id && resolved.team_b)
    ) {
      persistGridTeamIds(series.id, resolved);
    }
  }, [autoMatchedGridTeamIds, gridTeams, persistGridTeamIds, series]);

  useEffect(() => {
    if (activeSeriesId === null || draftPersistenceSeriesId.current !== activeSeriesId) return;
    const snapshot = (value: typeof scenarioSnapshots.scenario_a) =>
      value ? { draft: value.draft, completed_games: value.completedGames } : null;
    const savedDraft: PlannerDraft = {
      main: { draft: mainDraft, completed_games: completedGames },
      scenario_a: snapshot(scenarioSnapshots.scenario_a),
      scenario_b: snapshot(scenarioSnapshots.scenario_b),
      scenario_c: snapshot(scenarioSnapshots.scenario_c),
      igl_roles: iglRoles,
    };
    const timer = window.setTimeout(() => {
      const requestVersion = ++draftSaveVersion.current;
      draftSaveQueue.current = draftSaveQueue.current
        .catch(() => undefined)
        .then(async () => {
          try {
            await api.savePlannerDraft(activeSeriesId, savedDraft);
          } catch (error) {
            if (requestVersion === draftSaveVersion.current) {
              setFeedback({
                kind: "error",
                message: `Planner changes remain available in this session but could not be saved: ${error instanceof Error ? error.message : "draft storage is unavailable"}`,
              });
            }
          }
        });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [activeSeriesId, completedGames, iglRoles, mainDraft, scenarioSnapshots]);

  function setBlueSide(teamId: TeamId | "") {
    if (!teamId) {
      commitDraft({ ...draftRef.current, team_sides: null });
      return;
    }
    const teamSides: TeamSideAssignments =
      teamId === "team_a"
        ? { team_a: "blue", team_b: "red" }
        : { team_a: "red", team_b: "blue" };
    commitDraft({ ...draftRef.current, team_sides: teamSides });
  }

  function startPick(teamId: TeamId, role: DraftRole) {
    setSlotEditMenu(null);
    setSelectionTarget({ kind: "pick", teamId, role, mode: "add" });
  }

  function startBan(teamId: TeamId, slot: number) {
    setSlotEditMenu(null);
    setSelectionTarget({ kind: "ban", teamId, slot, mode: "add" });
  }

  function recordDraftHistory(branch: DraftBranch, actions: DraftAction[]) {
    setDraftHistories((previous) => ({
      ...previous,
      [branch]: pushDraftHistory(previous[branch], actions),
    }));
  }

  function openSlotEditMenu(target: DraftSlot, action: DraftAction, anchor: HTMLElement) {
    if (draftLocked || actionPending || completionPending) return;
    setSelectionTarget(null);
    setSlotEditMenu({ target, action, anchor });
  }

  function beginSlotReplacement() {
    if (!slotEditMenu) return;
    modalTriggerRef.current = slotEditMenu.anchor;
    setSelectionTarget({ ...slotEditMenu.target, mode: "replace" });
    setSlotEditMenu(null);
  }

  function removeSelectedSlot() {
    if (!slotEditMenu || !series || draftLocked || actionPending || completionPending) return;
    const { target, action } = slotEditMenu;
    const currentDraft = draftRef.current;
    const normalizedDraft = normalizeBanSlots(currentDraft);
    const updatedDraft = removeDraftSlot(normalizedDraft, target);
    if (updatedDraft === normalizedDraft) {
      setSlotEditMenu(null);
      return;
    }
    recordDraftHistory(currentDraft.branch, currentDraft.actions);
    commitDraft(updatedDraft);
    setSlotEditMenu(null);
    const focusSelector = target.kind === "pick"
      ? `[data-draft-slot="pick:${target.teamId}:${target.role}"]`
      : `[data-draft-slot="ban:${target.teamId}:${target.slot}"]`;
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(focusSelector)?.focus());
    setFeedback({
      kind: "success",
      message: `${action.champion_id ? championNames.get(action.champion_id) ?? action.champion_id : "Skipped ban"} removed from ${target.kind === "pick" ? `${target.role} pick` : "ban"} for ${getTeamName(series, target.teamId)}.`,
    });
  }

  async function validateAndApply(champion: ChampionCatalogItem | null) {
    if (!series || !selectionTarget || (champion === null && selectionTarget.kind !== "ban") || draftLocked || actionPending || completionPending) return;
    const currentDraft = draftRef.current;
    const baseDraft = normalizeBanSlots(currentDraft);
    const validationHistory =
      activeBranch === "main" ? completedGames : scenarioSnapshots[activeBranch]?.completedGames ?? [];
    const revisionAtStart = draftRevision.current;
    const requestId = ++actionRequestId.current;
    const target = selectionTarget;
    let replacedIndex: number | null = null;
    let validationDraft = baseDraft;
    if (target.mode === "replace") {
      replacedIndex = findSlotActionIndex(baseDraft, target);
      if (replacedIndex === null) {
        setSelectionTarget(null);
        return;
      }
      validationDraft = {
        ...baseDraft,
        actions: baseDraft.actions.filter((_, index) => index !== replacedIndex),
      };
    }
    const action: DraftAction = {
      kind: target.kind,
      team_id: target.teamId,
      champion_id: champion?.id ?? null,
      ...(target.kind === "pick"
        ? {
            role: target.role,
            player_id: replacedIndex === null ? undefined : baseDraft.actions[replacedIndex]?.player_id,
          }
        : {}),
      ...(target.kind === "ban" ? { slot: target.slot } : {}),
    };

    setActionPending(true);
    setFeedback(null);
    try {
      const result = await api.validatePlannerAction({
        series: createSeriesConfig(series),
        completed_games: validationHistory,
        draft: validationDraft,
        action,
      });
      if (!isCurrentDraftActionResponse(requestId, actionRequestId.current, revisionAtStart, draftRevision.current)) return;

      if (result.status === "rejected") {
        setFeedback({ kind: "error", message: result.rejection.message });
        return;
      }

      const acceptedAction = result.draft.actions[result.draft.actions.length - 1];
      if (replacedIndex !== null && !acceptedAction) {
        setFeedback({ kind: "error", message: "Champion replacement returned no validated action." });
        return;
      }
      const nextDraft = replacedIndex !== null && acceptedAction
        ? replaceDraftActionAt(baseDraft, replacedIndex, acceptedAction)
        : result.draft;
      recordDraftHistory(currentDraft.branch, currentDraft.actions);
      commitDraft(nextDraft);
      setSelectionTarget(null);
      setSlotEditMenu(null);
      setFeedback({
        kind: "success",
        message: target.mode === "replace"
          ? champion
            ? `${champion.name} replaced the ${target.kind === "pick" ? "pick" : "ban"} for ${getTeamName(series, target.teamId)}.`
            : `The ban was cleared for ${getTeamName(series, target.teamId)}.`
          : champion
            ? `${champion.name} ${target.kind === "pick" ? "picked" : "banned"} for ${getTeamName(series, target.teamId)}.`
            : `No ban recorded for ${getTeamName(series, target.teamId)}.`,
      });
    } catch (error) {
      if (requestId === actionRequestId.current) {
        setFeedback({
          kind: "error",
          message: error instanceof Error ? error.message : "Draft validation could not be reached.",
        });
      }
    } finally {
      if (requestId === actionRequestId.current) setActionPending(false);
    }
  }

  async function completeCurrentGame(winner: TeamId) {
    if (activeBranch !== "main" || !series || !completeDraft || seriesFinished || actionPending || completionPending) return;
    const baseDraft = draftRef.current;
    const revisionAtStart = draftRevision.current;
    const requestId = ++completionRequestId.current;

    setCompletionPending(true);
    setFeedback(null);
    try {
      const result = await api.completePlannerGame({
        series: createSeriesConfig(series),
        completed_games: completedGames,
        draft: baseDraft,
        winner,
      });
      if (requestId !== completionRequestId.current || revisionAtStart !== draftRevision.current) return;

      if (result.status === "rejected") {
        setFeedback({ kind: "error", message: result.rejection.message });
        return;
      }

      setCompletedGames((previous) => [...previous, result.completed_game]);
      setScore(result.score);
      setSeriesFinished(result.series_finished);
      setDraftHistories((previous) => ({ ...previous, main: [] }));
      if (!result.series_finished && result.next_game_number !== null) {
        commitDraft(createEmptyDraft(result.next_game_number));
      } else {
        commitDraft(baseDraft);
      }
      const completionMessage = result.series_finished
        ? `${getTeamName(series, winner)} wins the series. Fearless locks were derived from completed games.`
        : `Game ${result.completed_game.game_number} recorded. Game ${result.next_game_number} is ready.`;
      if (requestId === completionRequestId.current) {
        setFeedback({ kind: "success", message: completionMessage });
      }
    } catch (error) {
      if (requestId === completionRequestId.current) {
        setFeedback({
          kind: "error",
          message: error instanceof Error ? error.message : "Game completion could not be reached.",
        });
      }
    } finally {
      if (requestId === completionRequestId.current) setCompletionPending(false);
    }
  }

  const replacementIndex = selectionTarget?.mode === "replace"
    ? findSlotActionIndex(draft, selectionTarget)
    : null;
  const replacementAction = replacementIndex === null ? null : draft.actions[replacementIndex];
  const pickerSelectedId = selectionTarget?.mode === "replace" ? replacementAction?.champion_id ?? null : null;
  const pickerTeamName = selectionTarget
    ? selectionTarget.teamId === "team_a" ? teamAName : teamBName
    : "";
  const pickerTitle = selectionTarget
    ? selectionTarget.mode === "replace"
      ? replacementAction?.champion_id
        ? `Replace ${championNames.get(replacementAction.champion_id) ?? replacementAction.champion_id}`
        : `Replace ban for ${pickerTeamName}`
      : selectionTarget.kind === "pick"
        ? `Pick for ${selectionTarget.role}`
        : `Ban for ${pickerTeamName}`
    : "Select a champion";
  const teamNames = { team_a: teamAName, team_b: teamBName };
  const profileModal = activeModal?.kind === "profile" ? activeModal : null;
  const profilePlayer = profileModal
    ? teamPools[profileModal.teamId]?.players.find((player) => player.role === profileModal.role) ?? null
    : null;
  const profileChampion = profileModal
    ? getRolePick(draft, profileModal.teamId, profileModal.role)
    : undefined;
  const fearlessModal = activeModal?.kind === "fearless" ? activeModal : null;
  const fearlessModalItems = fearlessModal
    ? getFearlessLockedChampions(activeCompletedGames).map((id) => ({
        id,
        name: championNames.get(id) ?? id,
        state: "locked" as const,
      }))
    : [];
  const poolModal = activeModal?.kind === "pool" ? activeModal : null;
  const poolModalPlayer = poolModal
    ? teamPools[poolModal.context.teamId]?.players.find(
        (player) => player.role === poolModal.context.role && player.name === poolModal.context.playerName,
      ) ?? null
    : null;
  const poolModalItems = poolModalPlayer && poolModal
    ? poolModalPlayer.champions
        .filter(({ name }) => !poolModal.context.query.trim() || name.toLocaleLowerCase().includes(poolModal.context.query.trim().toLocaleLowerCase()))
        .map((champion) => {
          const availability = getChampionAvailability(champion.champion_id, draft, activeCompletedGames, Boolean(series?.fearless));
          return {
            id: champion.champion_id,
            name: champion.name,
            state: availability === "fearless_locked" ? "locked" as const : availability,
          };
        })
    : [];
  const hoveredPlayerData = hoveredPlayer
    ? teamPools[hoveredPlayer.teamId]?.players.find((player) => player.role === hoveredPlayer.role) ?? null
    : null;

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#0c1e2b_0%,_#010A13_62%)] text-[#F0E6D2]">
      <NavBar current="prep-day" seriesId={series?.id ?? null} />

      <div className="mx-auto max-w-[1344px] px-4 pb-8 pt-5 sm:px-6 lg:px-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="font-display text-[28px] font-bold uppercase leading-tight tracking-[0.12em] text-[#F0E6D2] sm:text-[32px]">
              Series Planner
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[#A09B8C]">{series ? `${teamAName} vs ${teamBName} · plan picks, bans, and alternate draft scenarios.` : "Draft workspace"}</p>
          </div>
          <PrepDayTabs current="series-planner" seriesId={series?.id ?? null} />
        </div>

        {!series ? (
          <section className="mx-auto max-w-2xl rounded-xl border border-amber-300/40 bg-[#091629] p-5 shadow-xl shadow-black/20 sm:p-7">
            <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-teal-300">Existing setup required</p>
            <h2 className="mt-2 font-display text-xl font-bold text-amber-100">Load a configured series</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Series Setup owns team names, format, and Fearless settings. Enter an existing series ID here; this page does not create or duplicate setup.
            </p>
            <form
              className="mt-5 flex flex-col gap-3 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                void loadSeriesById(seriesIdInput);
              }}
            >
              <label className="sr-only" htmlFor="series-id">Existing series ID</label>
              <input
                className="min-w-0 flex-1 rounded-md border border-slate-600 bg-[#050d19] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal-300 focus:ring-2 focus:ring-teal-300/20"
                id="series-id"
                inputMode="numeric"
                onChange={(event) => setSeriesIdInput(event.target.value)}
                placeholder="Series ID"
                value={seriesIdInput}
              />
              <button
                className="rounded-md bg-teal-400 px-5 py-2 text-sm font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-teal-300 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-amber-300"
                disabled={seriesLoading}
                type="submit"
              >
                {seriesLoading ? "Loading…" : "Load series"}
              </button>
            </form>
            {seriesError ? (
              <p aria-live="polite" className="mt-3 rounded border border-rose-400/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200" role="alert">
                {seriesError}
              </p>
            ) : null}
            <div className="mt-5 border-t border-slate-800 pt-4 text-xs text-slate-500" role="status">
              {catalog.loading
                ? "Loading the verified GRID champion catalog…"
                : catalog.error
                  ? `Champion catalog connection error: ${catalog.error}`
                  : catalog.response?.status === "unavailable"
                    ? catalog.response.message ?? "GRID champion metadata is unavailable in this checkout."
                    : catalog.response?.status === "empty"
                      ? "The verified GRID catalog returned no champion identities; this is not a complete playable-pool listing."
                      : `${catalog.response?.champions.length ?? 0} verified GRID champions available.`}
            </div>
          </section>
        ) : (
          <>
            <DraftFeedbackToast feedback={feedback} onDismiss={dismissFeedback} />
            {catalog.error ? (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-400/40 bg-rose-950/30 px-4 py-3">
                <p aria-live="polite" className="text-xs text-rose-200" role="alert">
                  Catalog request failed: {catalog.error}
                </p>
                <button
                  className="rounded border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:border-teal-300 focus-visible:outline-2 focus-visible:outline-teal-300"
                  onClick={() => {
                    setCatalog((current) => ({ ...current, loading: true, error: null }));
                    void loadCatalog();
                  }}
                  type="button"
                >
                  Retry catalog
                </button>
              </div>
            ) : null}

            <section aria-label="Draft branch" className="mb-4 rounded-md border border-[#785A28] bg-[#091428] px-4 py-3 shadow-lg shadow-black/20 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
                <div className="min-w-0">
                  <p className="font-display text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300/90">
                    Best of {series.best_of} <span className="px-1">/</span> {series.fearless ? "Fearless" : "Fearless off"}
                  </p>
                  <p className="mt-1 truncate font-display text-lg font-bold text-amber-50" title={`${teamAName} vs ${teamBName}`}>
                    {teamAName} <span className="px-1 text-base text-amber-100/80">vs</span> {teamBName}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-400">Series score</p>
                  <p
                    aria-label={`Series score: ${teamAName} ${score.team_a}, ${teamBName} ${score.team_b}`}
                    className="mt-1 font-display text-xl font-bold text-amber-50"
                  >
                    {score.team_a} <span className="text-slate-400">—</span> {score.team_b}
                  </p>
                </div>
                {activeBranch === "main" ? (
                  !seriesFinished ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Record G{draft.game_number} result</p>
                        {!completeDraft ? (
                          <p className="mt-1 text-[10px] text-slate-500">Complete the draft to record a result</p>
                        ) : null}
                      </div>
                      <button
                        className="rounded bg-teal-400 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-300"
                        disabled={!completeDraft || actionPending || completionPending || seriesFinished}
                        onClick={() => void completeCurrentGame("team_a")}
                        type="button"
                      >
                        {completionPending ? "Recording…" : `${teamAName} wins`}
                      </button>
                      <button
                        className="rounded bg-amber-300 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#211a08] transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-teal-300"
                        disabled={!completeDraft || actionPending || completionPending || seriesFinished}
                        onClick={() => void completeCurrentGame("team_b")}
                        type="button"
                      >
                        {completionPending ? "Recording…" : `${teamBName} wins`}
                      </button>
                    </div>
                  ) : null
                ) : (
                  <p className="text-[10px] text-slate-500">Scenario results aren&apos;t recorded.</p>
                )}
                <ol aria-label="Games in this series" className="flex flex-wrap gap-2">
                  {Array.from({ length: series.best_of }, (_, index) => {
                    const gameNumber = index + 1;
                    const finished = activeCompletedGames.some((game) => game.game_number === gameNumber);
                    const current = !finished && gameNumber === draft.game_number && !(activeBranch === "main" && seriesFinished);
                    return (
                      <li
                        aria-current={current ? "step" : undefined}
                        className={`flex h-10 min-w-12 items-center justify-center gap-1 rounded-sm border px-3 text-xs font-semibold ${
                          current
                            ? "border-amber-300 bg-[#c9a96b] text-[#1a1408]"
                            : finished
                              ? "border-amber-300/40 text-teal-300"
                              : "border-amber-300/40 text-slate-300"
                        }`}
                        key={gameNumber}
                        title={finished ? `Game ${gameNumber} finished` : current ? `Game ${gameNumber} in progress` : `Game ${gameNumber}`}
                      >
                        {finished ? <span aria-hidden="true">✓</span> : null}G{gameNumber}
                      </li>
                    );
                  })}
                </ol>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <button
                    className="rounded-sm bg-teal-400 px-6 py-3 font-display text-xs font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-300"
                    disabled={scenariosCreated}
                    onClick={cloneScenariosFromBoundary}
                    title={scenariosCreated ? "Scenarios have already been created for this series." : "Copy the main draft at the chosen point into Scenarios A–C."}
                    type="button"
                  >
                    {scenariosCreated ? "Draft cloned" : "Clone draft"}
                  </button>
                  <button
                    aria-controls="live-insights-panel"
                    aria-expanded={insightsOpen}
                    aria-label={insightsOpen ? "Close Live Insights" : "Open Live Insights"}
                    className={`flex h-10 w-10 items-center justify-center border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] ${insightsOpen ? "border-[#C8AA6E] bg-[#785A28] text-[#F0E6D2]" : "border-[#785A28] bg-[#010A13] text-[#C8AA6E] hover:bg-[#785A28]/40"}`}
                    onClick={() => setInsightsOpen((open) => !open)}
                    title="Toggle Live Insights"
                    type="button"
                  >
                    <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24">
                      <path d="M4 5.75h16v11H9l-5 3v-14Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.7" />
                    </svg>
                  </button>
                </div>
              </div>
            </section>

            <div className="grid gap-3 lg:grid-cols-[290px_minmax(0,1fr)]">
              <ChampionPoolsPanel
                bestOf={series.best_of}
                catalogError={catalog.error}
                catalogLoading={catalog.loading}
                catalogMessage={catalog.response?.message ?? null}
                catalogStatus={catalog.response?.status ?? null}
                champions={champions}
                completedGames={activeCompletedGames}
                draft={draft}
                fearless={series.fearless}
                gridTeams={gridTeams}
                gridTeamsError={gridTeamsError}
                gridTeamIds={gridTeamIds}
                onPoolsChange={handlePoolsChange}
                onShowPool={openPoolModal}
                teamAName={teamAName}
                teamBName={teamBName}
              />
              {/* One-column layouts show the draft board above the pools; side by side on xl keeps the source order. */}
              <section className="relative order-first min-w-0 overflow-visible rounded-md border border-[#785A28] bg-[#091428] p-3 shadow-xl shadow-black/20 sm:p-4 lg:order-none">
                <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.3em] text-[#C8AA6E]">
                      {activeBranch === "main" ? "Main draft" : SCENARIO_LABELS[activeBranch]}
                    </p>
                    <h2 className="mt-1 font-display text-base font-bold uppercase tracking-[0.1em] text-[#F0E6D2] sm:text-lg">
                      Game {draft.game_number} Draft Board
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p className="text-[10px] text-[#A09B8C]">{draft.team_sides?.team_a ?? "Side not assigned"} side · {draft.actions.filter((action) => action.kind === "pick").length} picks / {draft.actions.filter((action) => action.kind === "ban").length} bans complete</p>
                      <button
                        className="rounded border border-slate-600 px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-300 transition hover:border-rose-300 hover:text-rose-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-teal-300"
                        disabled={(draft.actions.length === 0 && activeDraftHistory.length === 0) || actionPending || completionPending || draftLocked}
                        onClick={() => {
                          const undone = undoDraftActions(draftRef.current.actions, activeDraftHistory);
                          setDraftHistories((previous) => ({ ...previous, [activeBranch]: undone.history }));
                          commitDraft({ ...draftRef.current, actions: undone.actions });
                          setFeedback({ kind: "success", message: activeDraftHistory.length > 0 ? "Last draft change undone." : `Last ${activeBranch === "main" ? "main draft" : "scenario"} action undone.` });
                        }}
                        type="button"
                      >
                        ↶ Undo
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border border-[#785A28] px-2 py-1 text-[9px] uppercase tracking-wider text-teal-300">
                      {activeBranch === "main" ? "Planning" : SCENARIO_LABELS[activeBranch]}
                    </span>
                    <label className="text-[10px] uppercase tracking-wider text-slate-400" htmlFor="blue-side-team">
                      Blue-side team
                    </label>
                    <select
                      className="rounded border border-slate-700 bg-[#050d19] px-2 py-1.5 text-xs text-slate-100 focus:border-teal-300 focus:outline-none"
                      id="blue-side-team"
                      onChange={(event) => setBlueSide(event.target.value as TeamId | "")}
                      value={currentBlueSideTeam}
                    >
                      <option value="">Not assigned</option>
                      <option value="team_a">{teamAName}</option>
                      <option value="team_b">{teamBName}</option>
                    </select>
                  </div>
                </header>

                <div aria-label="What-if branching" className="mb-5 flex flex-wrap items-center justify-between gap-3" role="region">
                  <div aria-label="Active draft branch" className="flex flex-wrap gap-2" role="group">
                    <button
                      aria-pressed={activeBranch === "main"}
                      className="rounded-sm border border-[#785A28] px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-teal-300 aria-pressed:border-teal-300 aria-pressed:text-teal-200 focus-visible:outline-2 focus-visible:outline-teal-300"
                      onClick={() => activateBranch("main")}
                      type="button"
                    >
                      Main Draft
                    </button>
                    {SCENARIO_BRANCHES.map((branch) => (
                      <button
                        aria-pressed={activeBranch === branch}
                        className="rounded-sm border border-[#785A28] px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-amber-300 aria-pressed:border-amber-300 aria-pressed:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-teal-300"
                        disabled={!scenariosCreated}
                        key={branch}
                        onClick={() => activateBranch(branch)}
                        title={scenariosCreated ? undefined : "Clone the draft first."}
                        type="button"
                      >
                        {SCENARIO_LABELS[branch]}
                      </button>
                    ))}
                  </div>
                  {!scenariosCreated ? (
                    <label className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400" htmlFor="scenario-fork-boundary">
                      Clone from
                      <select
                        className="max-w-64 rounded border border-slate-700 bg-[#050d19] px-2 py-1.5 text-xs normal-case tracking-normal text-slate-100 focus:border-teal-300 focus:outline-none"
                        id="scenario-fork-boundary"
                        onChange={(event) => setForkBoundarySelection(Number(event.target.value))}
                        value={forkBoundary}
                      >
                        {Array.from({ length: mainDraft.actions.length + 1 }, (_, boundary) => {
                          const action = mainDraft.actions[boundary - 1];
                          const label = action
                            ? `After ${boundary}: ${action.kind} ${action.champion_id ? championNames.get(action.champion_id) ?? action.champion_id : "No ban"} (${action.team_id === "team_a" ? teamAName : teamBName})`
                            : "Before any actions";
                          return <option key={boundary} value={boundary}>{label}</option>;
                        })}
                      </select>
                    </label>
                  ) : (
                    <p className="text-[10px] text-slate-500" role="status">
                      Each scenario keeps its own draft. Scenario actions never change the official score or completed games.
                    </p>
                  )}
                </div>

                {activeBranch === "main" && seriesFinished ? (
                  <p className="mb-4 rounded-lg border border-teal-300/40 bg-teal-950/30 px-4 py-3 text-sm text-teal-100" role="status">
                    This series has reached the required majority. No further game can be completed.
                  </p>
                ) : null}
                {activeBranch !== "main" ? (
                  <p className="mb-4 rounded-lg border border-amber-300/40 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-100" role="status">
                    What-if branch only: actions use the {activeCompletedGames.length} completed games captured at the fork. This scenario cannot change official scores, results, or Fearless locks.
                  </p>
                ) : null}

                <div className="space-y-5">
                  <TeamDraftPanel
                    actionPending={actionPending || completionPending || draftLocked}
                    canChooseChampions={canChooseChampions && Boolean(series)}
                    championNames={championNames}
                    completedGames={activeCompletedGames}
                    draft={draft}
                    editingSlot={editingSlot}
                    fearless={series.fearless}
                    onBan={startBan}
                    onEditSlot={openSlotEditMenu}
                    onFearlessOverflow={openFearlessModal}
                    onPick={startPick}
                    onPlayerFocus={handlePlayerFocus}
                    onPlayerProfile={openPlayerProfile}
                    iglRole={iglRoles.team_a}
                    onToggleIgl={toggleIgl}
                    players={teamPools.team_a}
                    statsRole={hoveredPlayer?.teamId === "team_a" ? hoveredPlayer.role : null}
                    teamId="team_a"
                    teamName={teamAName}
                  />
                  <div className="flex items-center gap-4">
                    <span aria-hidden="true" className="h-px flex-1 bg-slate-700" />
                    <div className="flex flex-col items-center gap-1 text-center">
                      <div
                        aria-label={`Series score: ${teamAName} ${score.team_a}, ${teamBName} ${score.team_b}`}
                        className="rounded-md border border-amber-300/50 bg-[#050d19] px-4 py-1.5 font-mono text-lg font-bold text-white"
                        role="status"
                      >
                        {score.team_a}<span className="px-2 text-slate-600">:</span>{score.team_b}
                      </div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
                        {activeBranch === "main" && seriesFinished ? "Series complete" : `Game ${draft.game_number}`} · Bo{series.best_of} · First to {winsNeeded}
                      </p>
                    </div>
                    <span aria-hidden="true" className="h-px flex-1 bg-slate-700" />
                  </div>
                  <TeamDraftPanel
                    actionPending={actionPending || completionPending || draftLocked}
                    canChooseChampions={canChooseChampions && Boolean(series)}
                    championNames={championNames}
                    completedGames={activeCompletedGames}
                    draft={draft}
                    editingSlot={editingSlot}
                    fearless={series.fearless}
                    onBan={startBan}
                    onEditSlot={openSlotEditMenu}
                    onFearlessOverflow={openFearlessModal}
                    onPick={startPick}
                    onPlayerFocus={handlePlayerFocus}
                    onPlayerProfile={openPlayerProfile}
                    iglRole={iglRoles.team_b}
                    onToggleIgl={toggleIgl}
                    players={teamPools.team_b}
                    statsRole={hoveredPlayer?.teamId === "team_b" ? hoveredPlayer.role : null}
                    teamId="team_b"
                    teamName={teamBName}
                  />
                </div>

                {!canChooseChampions ? (
                  <p className="mt-4 rounded border border-amber-300/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100" role="status">
                    Draft actions are unavailable until the GRID provider returns verified champion IDs. No placeholder identities are selectable.
                  </p>
                ) : null}

                <LiveInsightsPanel
                  bestOf={series.best_of}
                  champions={champions}
                  completedGames={activeCompletedGames}
                  draft={draft}
                  fearless={series.fearless}
                  gridTeamIds={gridTeamIds}
                  officialCompletedGames={completedGames}
                  onClose={() => setInsightsOpen(false)}
                  open={insightsOpen}
                  scenarioSnapshots={scenarioSnapshots}
                  seriesId={series.id}
                  teamNames={teamNames}
                  teamPools={teamPools}
                />
              </section>
            </div>
          </>
        )}
      </div>

      <footer className="border-t border-slate-800 px-4 py-4 text-center text-[10px] leading-4 text-slate-500 sm:px-6">
        <p>
          MacroMind isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone
          officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
          trademarks or registered trademarks of Riot Games, Inc.
        </p>
        <p className="mt-1">Champion art from Riot Games Data Dragon. Player photos are test placeholders.</p>
      </footer>

      <ChampionPicker
        key={
          selectionTarget
            ? `${selectionTarget.mode}-${selectionTarget.kind}-${selectionTarget.teamId}-${selectionTarget.kind === "pick" ? selectionTarget.role : selectionTarget.slot}`
            : "closed"
        }
        champions={champions}
        onClose={() => {
          if (!actionPending) setSelectionTarget(null);
        }}
        onSelect={(champion) => void validateAndApply(champion)}
        onSkip={selectionTarget?.kind === "ban" ? () => void validateAndApply(null) : undefined}
        open={selectionTarget !== null}
        returnFocusRef={modalTriggerRef}
        selectedId={pickerSelectedId}
        showRoleFilter
        title={pickerTitle}
      />
      {slotEditMenu ? (
        <SlotEditMenu
          anchor={slotEditMenu.anchor}
          canReplace={canChooseChampions && !draftLocked && !actionPending && !completionPending}
          championName={slotEditMenu.action.champion_id
            ? championNames.get(slotEditMenu.action.champion_id) ?? slotEditMenu.action.champion_id
            : "Skipped ban"}
          onClose={() => setSlotEditMenu(null)}
          onRemove={removeSelectedSlot}
          onReplace={beginSlotReplacement}
        />
      ) : null}
      {hoveredPlayer && hoveredPlayerData && !activeModal ? (
        <PlayerStatsPopover
          anchor={hoveredPlayer.anchor}
          onDismiss={dismissPlayerStats}
          onOpenProfile={() => openPlayerProfile(hoveredPlayer.teamId, hoveredPlayer.role, hoveredPlayer.anchor)}
          onPointerEnter={() => handlePlayerFocus(hoveredPlayer.teamId, hoveredPlayer.role, hoveredPlayer.anchor)}
          onPointerLeave={() => handlePlayerFocus(hoveredPlayer.teamId, hoveredPlayer.role, null)}
          player={hoveredPlayerData}
          role={hoveredPlayer.role}
          teamName={teamNames[hoveredPlayer.teamId]}
        />
      ) : null}
      {profileModal && profilePlayer ? (
        <PlayerProfileDialog
          championName={profileChampion?.champion_id
            ? championNames.get(profileChampion.champion_id) ?? profileChampion.champion_id
            : null}
          igl={iglRoles[profileModal.teamId] === profileModal.role}
          onClose={() => setActiveModal(null)}
          open
          player={profilePlayer}
          returnFocusRef={modalTriggerRef}
          role={profileModal.role}
          teamName={teamNames[profileModal.teamId]}
        />
      ) : null}
      {fearlessModal ? (
        <ChampionGridDialog
          items={fearlessModalItems}
          onClose={() => setActiveModal(null)}
          open
          returnFocusRef={modalTriggerRef}
          title="Fearless Lock"
          titleId="fearless-lock-title"
        />
      ) : null}
      {poolModal ? (
        <ChampionGridDialog
          items={poolModalItems}
          onClose={() => setActiveModal(null)}
          open
          returnFocusRef={modalTriggerRef}
          title={`${poolModal.context.teamName} · ${poolModal.context.role} Remaining Pool`}
          titleId="remaining-pool-title"
        />
      ) : null}
    </main>
  );
}
