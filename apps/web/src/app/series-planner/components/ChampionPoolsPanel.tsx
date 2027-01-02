"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type {
  ChampionCatalogItem,
  ChampionCatalogResponse,
  CompletedGame,
  DraftState,
  GridTeam,
  TeamId,
  TeamPools,
} from "@/services/api";
import { api } from "@/services/api";
import { ChampionSquare, LaneIcon, type PoolTileState } from "@/features/champion-assets/ChampionArt";
import {
  DRAFT_ROLES,
  getChampionAvailability,
  getChampionRoles,
  getOverflowCount,
  getPoolWarning,
  getRolePick,
  hasChampionRoleData,
  matchesChampionFilter,
  type DraftRole,
} from "../planner-state";
import ChampionRoleFilter from "./ChampionRoleFilter";

export type ChampionPoolContext = { teamId: TeamId; teamName: string; role: string; playerName: string; query: string };

type ChampionPoolsPanelProps = {
  teamAName: string;
  teamBName: string;
  champions: ChampionCatalogItem[];
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
  bestOf: number;
  catalogLoading: boolean;
  catalogError: string | null;
  catalogStatus: ChampionCatalogResponse["status"] | null;
  catalogMessage: string | null;
  gridTeams: GridTeam[] | null;
  gridTeamsError: boolean;
  gridTeamIds: Record<TeamId, string | null>;
  /** Reports each team's loaded GRID lineup so the draft board can name players. */
  onPoolsChange?: (teamId: TeamId, pools: TeamPools | null) => void;
  onShowPool?: (context: ChampionPoolContext, trigger: HTMLElement) => void;
};

type ChampionEntry = {
  champion: ChampionCatalogItem;
  availability: ReturnType<typeof getChampionAvailability>;
};

const AVAILABILITY_PRESENTATION = {
  available: { label: "Available", icon: "✓", classes: "border-teal-300/50 bg-teal-950/40 text-teal-100" },
  banned: { label: "Banned this game", icon: "×", classes: "border-rose-400/50 bg-rose-950/40 text-rose-100" },
  picked: { label: "Picked this game", icon: "◆", classes: "border-slate-400/40 bg-slate-800/70 text-slate-200" },
  fearless_locked: { label: "Fearless locked", icon: "🔒", classes: "border-amber-300/50 bg-amber-950/30 text-amber-100" },
} as const;

const TILE_STATE: Record<ChampionEntry["availability"], PoolTileState> = {
  available: "available",
  banned: "banned",
  picked: "picked",
  fearless_locked: "locked",
};
const STATE_ORDER: Record<PoolTileState, number> = { available: 0, picked: 1, banned: 2, locked: 3 };

function AvailabilityBadge({ status }: { status: ChampionEntry["availability"] }) {
  const presentation = AVAILABILITY_PRESENTATION[status];
  return (
    <span
      aria-label={`Availability: ${presentation.label}`}
      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${presentation.classes}`}
      title={presentation.label}
    >
      <span aria-hidden="true">{presentation.icon}</span>
      {presentation.label}
    </span>
  );
}

function ChampionRow({ entry, expanded = false }: { entry: ChampionEntry; expanded?: boolean }) {
  const { champion, availability } = entry;
  const roles = getChampionRoles(champion);
  return (
    <li className={`flex min-w-0 items-center gap-2 rounded-md border border-slate-800 bg-[#050d19] ${expanded ? "p-2.5" : "p-2"}`}>
      <ChampionSquare fallbackUrl={champion.portrait_url} name={champion.name} size={expanded ? 44 : 32} state={TILE_STATE[availability]} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-slate-100">{champion.name}</span>
        <span className="block truncate text-[9px] text-slate-500">
          ID {champion.id} <span aria-hidden="true">·</span> {roles.length ? `Lanes: ${roles.join(" / ")}` : champion.role ? `Provider role: ${champion.role}` : "Role unknown"}
        </span>
      </span>
      <AvailabilityBadge status={availability} />
    </li>
  );
}

const POOL_PREVIEW_SIZE = 4;

function TeamRolePool({
  teamId,
  teamName,
  draft,
  completedGames,
  fearless,
  bestOf,
  championNames,
  gridTeams,
  gridTeamsError,
  gridTeamId,
  query,
  onPoolsChange,
  onShowPool,
}: {
  teamId: TeamId;
  teamName: string;
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
  bestOf: number;
  championNames: Map<string, string>;
  gridTeams: GridTeam[] | null;
  gridTeamsError: boolean;
  gridTeamId: string | null;
  query: string;
  onPoolsChange?: (teamId: TeamId, pools: TeamPools | null) => void;
  onShowPool?: (context: ChampionPoolContext, trigger: HTMLElement) => void;
}) {
  const [expandedRoles, setExpandedRoles] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{ gridTeamId: string; pools: TeamPools | null } | null>(null);
  const resolvedGridTeamId = gridTeamId ?? "";

  useEffect(() => {
    if (!resolvedGridTeamId) return;
    let active = true;
    api
      .getTeamPools(resolvedGridTeamId)
      .then((pools) => active && setResult({ gridTeamId: resolvedGridTeamId, pools }))
      .catch(() => active && setResult({ gridTeamId: resolvedGridTeamId, pools: null }));
    return () => {
      active = false;
    };
  }, [resolvedGridTeamId]);

  const current = result?.gridTeamId === resolvedGridTeamId ? result : null;
  const pools = current?.pools ?? null;
  const searchTerm = query.trim().toLocaleLowerCase();

  useEffect(() => {
    onPoolsChange?.(teamId, pools);
  }, [onPoolsChange, pools, teamId]);
  const message = gridTeamsError
    ? "Player pools could not be loaded. Check that the API and database are running."
    : !gridTeams
      ? "Loading GRID teams…"
      : !gridTeamId
        ? "No GRID team matches this team name, so player pools aren't available."
        : !current
          ? "Loading player pools…"
          : !pools
            ? "This team's player pools could not be loaded."
            : `Lineup from ${pools.lineup_date}. Champions seen in GRID games, not a complete pool.`;

  return (
    <section className="py-1">
      <h3 className="truncate font-display text-xs font-bold uppercase tracking-[0.22em] text-teal-300" title={teamName}>{teamName}</h3>
      <ul className="mt-2 space-y-1.5">
        {DRAFT_ROLES.map((role) => {
          const pick = getRolePick(draft, teamId, role);
          const championName = pick?.champion_id
            ? championNames.get(pick.champion_id) ?? `ID ${pick.champion_id}`
            : null;
          const player = pools?.players.find((candidate) => candidate.role === role);
          const remaining = player?.champions.filter(
            ({ champion_id }) => getChampionAvailability(champion_id, draft, completedGames, fearless) === "available",
          );
          const tiles = (player?.champions ?? [])
            .filter(({ name }) => !searchTerm || name.toLocaleLowerCase().includes(searchTerm))
            .map(({ champion_id, name, games }) => ({
              name,
              games,
              state: TILE_STATE[getChampionAvailability(champion_id, draft, completedGames, fearless)],
            }))
            .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
          const showAll = expandedRoles.has(role);
          const visibleTiles = showAll ? tiles : tiles.slice(0, POOL_PREVIEW_SIZE);
          const hiddenCount = getOverflowCount(tiles.length, visibleTiles.length);
          const warning = player && getPoolWarning(player, Boolean(pick), draft, completedGames, fearless, bestOf);
          const smallSample = player?.confidence === "insufficient_data" || player?.confidence === "low";
          return (
            <li className="pt-1.5 text-[10px]" key={role}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 truncate uppercase tracking-wider text-slate-300">
                  <LaneIcon role={role} size={12} />
                  {role}
                  {player && <span className="font-semibold text-slate-100"> · {player.name}</span>}
                </span>
                {player && remaining && (
                  <span className="shrink-0 text-teal-200" title={`${player.games} GRID games`}>
                    {remaining.length}/{player.champions.length} left
                  </span>
                )}
              </div>
              {championName && <p className="truncate text-amber-100" title={championName}>Current pick: {championName}</p>}
              {player && (
                tiles.length === 0 ? (
                  <p className="mt-1 text-slate-500">{searchTerm ? "No match in this pool." : "No observed champions."}</p>
                ) : (
                  <ul aria-label={`${player.name} champion pool`} className="mt-1.5 flex flex-wrap gap-1.5">
                    {visibleTiles.map((tile) => (
                      <li key={tile.name} title={`${tile.name}: ${tile.games} GRID games`}>
                        <ChampionSquare name={tile.name} showName size={48} state={tile.state} />
                      </li>
                    ))}
                    {(hiddenCount > 0 || showAll) && tiles.length > POOL_PREVIEW_SIZE && (
                      <li>
                        <button
                          aria-expanded={onShowPool ? undefined : showAll}
                          aria-haspopup={onShowPool ? "dialog" : undefined}
                          className="flex h-12 w-12 flex-col items-center justify-center rounded-[3px] border border-slate-600 text-[11px] leading-4 text-slate-200 hover:border-teal-300 focus-visible:outline-2 focus-visible:outline-teal-300"
                          onClick={(event) => {
                            if (onShowPool && player) {
                              onShowPool({ teamId, teamName, role, playerName: player.name, query }, event.currentTarget);
                              return;
                            }
                            setExpandedRoles((previous) => {
                              const next = new Set(previous);
                              if (next.has(role)) next.delete(role);
                              else next.add(role);
                              return next;
                            });
                          }}
                          type="button"
                        >
                          {onShowPool ? <>+{hiddenCount}<span className="text-[9px] text-slate-400">more</span></> : showAll ? "less" : <>+{hiddenCount}<span className="text-[9px] text-slate-400">more</span></>}
                        </button>
                      </li>
                    )}
                  </ul>
                )
              )}
              {warning && (
                <p
                  className={`mt-0.5 font-semibold ${warning.level === "short" ? "text-rose-300" : "text-amber-200"}`}
                  title="Comfort champions: 3 or more GRID games, not yet picked in this series"
                >
                  {warning.level === "short" ? "Not enough" : "Running low"}: {warning.comfortLeft} comfort{" "}
                  {warning.comfortLeft === 1 ? "champion" : "champions"} left for {warning.gamesToCover}{" "}
                  {warning.gamesToCover === 1 ? "game" : "games"}
                </p>
              )}
              {player && smallSample && <p className="text-amber-200/80">Small sample: {player.games} games</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[9px] leading-4 text-slate-500" role="status">{message}</p>
    </section>
  );
}

export default function ChampionPoolsPanel({
  teamAName,
  teamBName,
  champions,
  draft,
  completedGames,
  fearless,
  bestOf,
  catalogLoading,
  catalogError,
  catalogStatus,
  catalogMessage,
  gridTeams,
  gridTeamsError,
  gridTeamIds,
  onPoolsChange,
  onShowPool,
}: ChampionPoolsPanelProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [laneFilter, setLaneFilter] = useState<DraftRole | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const entries = useMemo(
    () =>
      champions.map((champion) => ({
        champion,
        availability: getChampionAvailability(champion.id, draft, completedGames, fearless),
      })),
    [champions, completedGames, draft, fearless],
  );
  const filteredEntries = useMemo(() => {
    return entries.filter(({ champion }) => matchesChampionFilter(champion, query, laneFilter));
  }, [entries, laneFilter, query]);
  const championNames = useMemo(
    () => new Map(champions.map((champion) => [champion.id, champion.name])),
    [champions],
  );
  const counts = useMemo(() => {
    const result = { available: 0, banned: 0, picked: 0, fearless_locked: 0 };
    for (const entry of entries) result[entry.availability] += 1;
    return result;
  }, [entries]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (expanded && !dialog.open) {
      setLaneFilter(null);
      dialog.showModal();
      searchRef.current?.focus();
    } else if (!expanded && dialog.open) {
      dialog.close();
    }
  }, [expanded]);

  return (
    <section aria-labelledby="remaining-pools-title" className="min-w-0 rounded-md border border-[#785A28] bg-[#091428] p-3 shadow-lg shadow-black/20">
      <header className="mb-3 pb-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xs font-bold uppercase tracking-[0.12em] text-[#F0E6D2]" id="remaining-pools-title">Remaining Pools</h2>
          <button
            aria-controls="expanded-pools-dialog"
            aria-expanded={expanded}
            aria-haspopup="dialog"
            className="shrink-0 rounded border border-teal-300/40 px-2 py-1 text-[9px] font-semibold text-teal-100 transition hover:bg-teal-950/40 focus-visible:outline-2 focus-visible:outline-teal-300"
            onClick={() => setExpanded(true)}
            type="button"
          >
            All champions
          </button>
        </div>
        <p className="mt-1 text-[9px] text-[#A09B8C]">Observed in GRID games · not a complete champion pool</p>
        <label className="sr-only" htmlFor="pool-champion-search">Search champions</label>
        <div className="mt-3 flex items-center gap-2 border border-[#785A28] bg-[#010A13] px-2">
          <span aria-hidden="true" className="text-xs text-[#A09B8C]">⌕</span>
          <input
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-2 text-xs text-white outline-none placeholder:text-slate-500 focus:ring-0"
            id="pool-champion-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search here"
            type="search"
            value={query}
          />
        </div>
      </header>

      <div className="space-y-2">
        {([["team_a", teamAName], ["team_b", teamBName]] as const).map(([teamId, teamName]) => (
          <TeamRolePool
            bestOf={bestOf}
            championNames={championNames}
            completedGames={completedGames}
            draft={draft}
            fearless={fearless}
            gridTeams={gridTeams}
            gridTeamsError={gridTeamsError}
            gridTeamId={gridTeamIds[teamId]}
            key={`${teamId}-${teamName}`}
            onPoolsChange={onPoolsChange}
            onShowPool={onShowPool}
            query={query}
            teamId={teamId}
            teamName={teamName}
          />
        ))}
      </div>

      <dialog
        aria-labelledby="expanded-pools-title"
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-xl border border-amber-300/50 bg-[#091629] p-0 text-slate-100 shadow-2xl backdrop:bg-black/80"
        id="expanded-pools-dialog"
        onCancel={(event) => {
          event.preventDefault();
          setExpanded(false);
        }}
        onClose={() => setExpanded(false)}
        ref={dialogRef}
      >
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3 sm:px-5">
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.28em] text-teal-300">Observed GRID catalog</p>
              <h2 className="mt-1 text-sm font-semibold text-amber-100" id="expanded-pools-title">Champion availability</h2>
            </div>
            <button
              className="rounded border border-slate-600 px-2.5 py-1.5 text-xs text-slate-200 hover:border-amber-300 focus-visible:outline-2 focus-visible:outline-teal-300"
              onClick={() => setExpanded(false)}
              type="button"
            >
              Close
            </button>
          </header>
          <div className="p-4">
            <label className="sr-only" htmlFor="expanded-pool-search">Search champion availability</label>
            <input
              autoComplete="off"
              className="w-full rounded-md border border-slate-600 bg-[#050d19] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal-300 focus:ring-2 focus:ring-teal-300/20"
              id="expanded-pool-search"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search verified champion names or IDs"
              ref={searchRef}
              type="search"
              value={query}
            />
            <ChampionRoleFilter available={hasChampionRoleData(champions)} onChange={setLaneFilter} value={laneFilter} />
            <p className="mt-2 text-xs text-slate-400" role="status">
              Statuses recalculate from this draft and completed-game Fearless locks.
            </p>
            {!catalogLoading && !catalogError && catalogStatus !== "unavailable" && catalogStatus !== "empty" && champions.length > 0 && filteredEntries.length > 0 ? (
              <p className="mt-2 text-[9px] text-slate-500" role="status">
                {filteredEntries.length} matches · {counts.available} available · {counts.banned} banned · {counts.picked} picked · {counts.fearless_locked} locked
              </p>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5">
            {catalogLoading ? (
              <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400" role="status">Loading verified GRID catalog…</p>
            ) : catalogError ? (
              <p className="rounded-lg border border-rose-400/40 bg-rose-950/30 px-4 py-8 text-center text-sm text-rose-200" role="alert">Catalog request failed: {catalogError}</p>
            ) : catalogStatus === "unavailable" ? (
              <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-amber-100" role="status">{catalogMessage ?? "GRID catalog is unavailable."}</p>
            ) : catalogStatus === "empty" || champions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400" role="status">No verified champion identities are available; this does not mean the playable pool is empty.</p>
            ) : filteredEntries.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400" role="status">
                {laneFilter ? `No observed ${laneFilter} champions match that search.` : "No observed champion matches that search."}
              </p>
            ) : (
              <ul aria-label="Expanded champion availability list" className="grid gap-2 sm:grid-cols-2">
                {filteredEntries.map((entry) => <ChampionRow entry={entry} expanded key={entry.champion.id} />)}
              </ul>
            )}
          </div>
        </div>
      </dialog>
    </section>
  );
}
