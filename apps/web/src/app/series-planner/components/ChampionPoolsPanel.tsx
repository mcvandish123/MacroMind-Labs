"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type {
  ChampionCatalogItem,
  ChampionCatalogResponse,
  CompletedGame,
  DraftState,
  TeamId,
} from "@/services/api";
import { DRAFT_ROLES, getChampionAvailability, getRolePick } from "../planner-state";

type ChampionPoolsPanelProps = {
  teamAName: string;
  teamBName: string;
  champions: ChampionCatalogItem[];
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
  catalogLoading: boolean;
  catalogError: string | null;
  catalogStatus: ChampionCatalogResponse["status"] | null;
  catalogMessage: string | null;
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
  return (
    <li className={`flex min-w-0 items-center gap-2 rounded-md border border-slate-800 bg-[#050d19] ${expanded ? "p-2.5" : "p-2"}`}>
      {champion.portrait_url ? (
        <span
          aria-label={`${champion.name} portrait`}
          className={`${expanded ? "h-11 w-11" : "h-8 w-8"} shrink-0 rounded border border-teal-300/40 bg-cover bg-center`}
          role="img"
          style={{ backgroundImage: `url("${champion.portrait_url}")` }}
        />
      ) : (
        <span
          aria-label="Portrait unavailable"
          className={`${expanded ? "h-11 w-11" : "h-8 w-8"} flex shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-800 text-[8px] font-bold text-slate-400`}
          role="img"
        >
          GRID
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-slate-100">{champion.name}</span>
        <span className="block truncate text-[9px] text-slate-500">
          ID {champion.id} <span aria-hidden="true">·</span> {champion.role ? `Provider role: ${champion.role}` : "Role unknown"}
        </span>
      </span>
      <AvailabilityBadge status={availability} />
    </li>
  );
}

function TeamRolePool({
  teamId,
  teamName,
  draft,
  championNames,
}: {
  teamId: TeamId;
  teamName: string;
  draft: DraftState;
  championNames: Map<string, string>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#071120] p-2.5">
      <h3 className="truncate text-xs font-semibold text-amber-100" title={teamName}>{teamName}</h3>
      <p className="mt-1 text-[9px] uppercase tracking-wider text-amber-200/80">Player pools unavailable</p>
      <ul className="mt-2 space-y-1.5">
        {DRAFT_ROLES.map((role) => {
          const pick = getRolePick(draft, teamId, role);
          const championName = pick ? championNames.get(pick.champion_id) ?? `ID ${pick.champion_id}` : null;
          return (
            <li className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px]" key={role}>
              <span className="shrink-0 text-slate-300">{role}</span>
              <span className="min-w-0 truncate text-right text-slate-400" title={championName ?? undefined}>
                {championName ? `Current pick: ${championName}` : "No pick assigned"}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[9px] leading-4 text-slate-500">
        No verified player-to-role pool assignments are available. Historical picks are not a complete pool.
      </p>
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
  catalogLoading,
  catalogError,
  catalogStatus,
  catalogMessage,
}: ChampionPoolsPanelProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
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
    const searchTerm = query.trim().toLocaleLowerCase();
    if (!searchTerm) return entries;
    return entries.filter(
      ({ champion }) =>
        champion.name.toLocaleLowerCase().includes(searchTerm) ||
        champion.id.toLocaleLowerCase().includes(searchTerm),
    );
  }, [entries, query]);
  const previewEntries = filteredEntries.slice(0, 4);
  const moreCount = filteredEntries.length - previewEntries.length;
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
      dialog.showModal();
      searchRef.current?.focus();
    } else if (!expanded && dialog.open) {
      dialog.close();
    }
  }, [expanded]);

  return (
    <section aria-labelledby="remaining-pools-title" className="min-w-0 rounded-xl border border-amber-300/35 bg-[#071321] p-3 shadow-lg shadow-black/20">
      <header className="mb-3 border-b border-slate-800 pb-3">
        <p className="text-[9px] font-semibold uppercase tracking-[0.28em] text-teal-300">Verified assignments only</p>
        <h2 className="mt-1 text-sm font-bold uppercase tracking-wider text-amber-100" id="remaining-pools-title">Remaining pools</h2>
      </header>

      <div className="space-y-2">
        <TeamRolePool teamId="team_a" teamName={teamAName} draft={draft} championNames={championNames} />
        <TeamRolePool teamId="team_b" teamName={teamBName} draft={draft} championNames={championNames} />
      </div>

      <section aria-labelledby="observed-catalog-title" className="mt-3 rounded-lg border border-teal-300/25 bg-[#091629] p-2.5">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-teal-100" id="observed-catalog-title">GRID observed champions</h3>
        <p className="mt-1 text-[9px] leading-4 text-slate-500">
          Catalog availability is global; it is not a team or player pool.
        </p>
        <label className="sr-only" htmlFor="pool-champion-search">Search observed champions</label>
        <input
          autoComplete="off"
          className="mt-2 w-full rounded border border-slate-700 bg-[#050d19] px-2 py-1.5 text-[10px] text-white outline-none placeholder:text-slate-500 focus:border-teal-300 focus:ring-2 focus:ring-teal-300/20"
          id="pool-champion-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name or ID"
          type="search"
          value={query}
        />

        {catalogLoading ? (
          <p className="mt-2 text-[10px] text-slate-400" role="status">Loading verified GRID catalog…</p>
        ) : catalogError ? (
          <p className="mt-2 text-[10px] text-rose-200" role="alert">Catalog request failed: {catalogError}</p>
        ) : catalogStatus === "unavailable" ? (
          <p className="mt-2 text-[10px] leading-4 text-amber-100" role="status">{catalogMessage ?? "GRID catalog is unavailable."}</p>
        ) : catalogStatus === "empty" || champions.length === 0 ? (
          <p className="mt-2 text-[10px] leading-4 text-slate-400" role="status">No verified champion identities are available; this does not mean the playable pool is empty.</p>
        ) : filteredEntries.length === 0 ? (
          <p className="mt-2 text-[10px] text-slate-400" role="status">No observed champion matches that search.</p>
        ) : (
          <>
            <p className="mt-2 text-[9px] text-slate-500" role="status">
              {filteredEntries.length} matches · {counts.available} available · {counts.banned} banned · {counts.picked} picked · {counts.fearless_locked} locked
            </p>
            <ul aria-label="Champion availability preview" className="mt-2 space-y-1.5">
              {previewEntries.map((entry) => <ChampionRow entry={entry} key={entry.champion.id} />)}
            </ul>
            <button
              aria-haspopup="dialog"
              className="mt-2 w-full rounded border border-teal-300/40 px-2 py-1.5 text-[10px] font-semibold text-teal-100 transition hover:bg-teal-950/40 focus-visible:outline-2 focus-visible:outline-teal-300"
              onClick={() => setExpanded(true)}
              type="button"
            >
              {moreCount > 0 ? `+${moreCount} more · expand catalog` : "Expand catalog"}
            </button>
          </>
        )}
      </section>

      <dialog
        aria-labelledby="expanded-pools-title"
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-xl border border-amber-300/50 bg-[#091629] p-0 text-slate-100 shadow-2xl backdrop:bg-black/80"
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
            <p className="mt-2 text-xs text-slate-400" role="status">
              Statuses recalculate from this draft and completed-game Fearless locks. Unknown roles and team pools remain unassigned.
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5">
            {filteredEntries.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400" role="status">
                {entries.length === 0 ? "No verified GRID champion identities are available." : "No observed champion matches that search."}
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
