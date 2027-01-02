"use client";

import { useMemo, useState, type RefObject } from "react";

import { ChampionSquare } from "@/features/champion-assets/ChampionArt";
import type { ChampionCatalogItem } from "@/services/api";

import { filterChampions, hasChampionRoleData, type DraftRole } from "../planner-state";
import ChampionRoleFilter from "./ChampionRoleFilter";
import PlannerDialog from "./PlannerDialog";

type ChampionPickerProps = {
  open: boolean;
  title: string;
  champions: ChampionCatalogItem[];
  onClose: () => void;
  onSelect: (champion: ChampionCatalogItem) => void;
  onSkip?: () => void;
  /** Highlights the champion already chosen, if any. */
  selectedId?: string | null;
  showRoleFilter?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Shown when there are no champions at all. */
  emptyMessage?: string;
};

export default function ChampionPicker({
  open,
  title,
  champions,
  onClose,
  onSelect,
  onSkip,
  selectedId = null,
  showRoleFilter = false,
  returnFocusRef,
  emptyMessage = "No verified champion identities are currently available from GRID. This does not mean the playable pool is empty.",
}: ChampionPickerProps) {
  const [query, setQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState<DraftRole | null>(null);
  const roleDataAvailable = hasChampionRoleData(champions);

  const filteredChampions = useMemo(() => {
    return filterChampions(champions, query, selectedRole);
  }, [champions, query, selectedRole]);

  // Unmounting while closed resets the search for the next opening.
  if (!open) return null;

  return (
    <PlannerDialog className="max-w-[900px]" onClose={onClose} open={open} returnFocusRef={returnFocusRef} title={title} titleId="champion-picker-title">
      <div className="px-5 pb-4 sm:px-8">
        <label className="sr-only" htmlFor="champion-search">
          Search champions
        </label>
        <input
          autoComplete="off"
          autoFocus
          className="w-full rounded-md border border-[#785A28] bg-[#010A13] px-3 py-2.5 text-sm text-[#F0E6D2] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] focus:ring-2 focus:ring-[#C8AA6E]/30"
          id="champion-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search champions"
          type="search"
          value={query}
        />
        {showRoleFilter ? <ChampionRoleFilter available={roleDataAvailable} onChange={setSelectedRole} value={selectedRole} /> : null}
      </div>

      <div className="max-h-[calc(100dvh-14rem)] overflow-y-auto px-5 pb-6 sm:px-8 sm:pb-8">
        {filteredChampions.length === 0 ? (
          <p className="rounded border border-dashed border-[#785A28] px-4 py-10 text-center text-sm text-[#A09B8C]" role="status">
            {champions.length === 0
              ? emptyMessage
              : selectedRole
                ? `No ${selectedRole} champions match that search.`
                : "No champion matches that search."}
          </p>
        ) : (
          <ul aria-label={title} className="grid grid-cols-3 gap-4 sm:grid-cols-4 sm:gap-6 md:grid-cols-6">
            {filteredChampions.map((champion) => {
              const selected = champion.id === selectedId;
              return (
                <li className="min-w-0" key={champion.id}>
                  <button
                    aria-label={`Select ${champion.name}`}
                    aria-pressed={selectedId === null ? undefined : selected}
                    className={`group flex w-full min-w-0 flex-col items-center gap-1 rounded-md p-1.5 transition hover:bg-[#785A28]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] ${
                      selected ? "bg-[#785A28]/40 ring-1 ring-[#C8AA6E]" : ""
                    }`}
                    onClick={() => onSelect(champion)}
                    type="button"
                  >
                    <span className="transition group-hover:scale-105">
                      <ChampionSquare fallbackUrl={champion.portrait_url} name={champion.name} size={80} />
                    </span>
                    <span
                      className="max-w-full truncate font-display text-[11px] font-bold uppercase tracking-[0.12em] text-[#F0E6D2] group-hover:text-[#C8AA6E]"
                      title={champion.name}
                    >
                      {champion.name}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {onSkip ? (
        <div className="border-t border-[#785A28] px-5 py-4 sm:px-8">
          <button
            className="rounded border border-rose-400/50 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:border-rose-300 hover:bg-rose-950/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
            onClick={onSkip}
            type="button"
          >
            Skip ban
          </button>
        </div>
      ) : null}
    </PlannerDialog>
  );
}
