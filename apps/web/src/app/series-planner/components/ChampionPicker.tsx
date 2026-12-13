"use client";

import { useMemo, useState } from "react";

import type { ChampionCatalogItem } from "@/services/api";

type ChampionPickerProps = {
  open: boolean;
  title: string;
  champions: ChampionCatalogItem[];
  onClose: () => void;
  onSelect: (champion: ChampionCatalogItem) => void;
};

export default function ChampionPicker({
  open,
  title,
  champions,
  onClose,
  onSelect,
}: ChampionPickerProps) {
  const [query, setQuery] = useState("");

  const filteredChampions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return champions.filter(
      (champion) =>
        champion.name.toLocaleLowerCase().includes(normalizedQuery) ||
        champion.id.toLocaleLowerCase().includes(normalizedQuery),
    );
  }, [champions, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="champion-picker-title"
        aria-modal="true"
        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-amber-400/50 bg-[#091629] shadow-2xl shadow-black/60"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        role="dialog"
      >
        <header className="flex items-center justify-between border-b border-slate-700 px-5 py-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-teal-300">
              Verified GRID catalog
            </p>
            <h2 className="mt-1 text-lg font-semibold text-amber-100" id="champion-picker-title">
              {title}
            </h2>
          </div>
          <button
            aria-label="Close champion picker"
            className="rounded border border-slate-600 px-3 py-1 text-sm text-slate-300 transition hover:border-amber-300 hover:text-white focus-visible:outline-2 focus-visible:outline-teal-300"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </header>

        <div className="p-5">
          <label className="sr-only" htmlFor="champion-search">
            Search champions
          </label>
          <input
            autoComplete="off"
            autoFocus
            className="w-full rounded-md border border-slate-600 bg-[#050d19] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal-300 focus:ring-2 focus:ring-teal-300/20"
            id="champion-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search verified champion names or IDs"
            type="search"
            value={query}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {filteredChampions.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400" role="status">
              {champions.length === 0
                ? "No verified champion identities are currently available from GRID. This does not mean the playable pool is empty."
                : "No verified champion matches that search."}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="list">
              {filteredChampions.map((champion) => (
                <li key={champion.id}>
                  <button
                    aria-label={`Select ${champion.name}`}
                    className="flex min-h-16 w-full items-center gap-3 rounded-lg border border-slate-700 bg-[#0c1a2c] px-3 py-2 text-left transition hover:border-teal-300 hover:bg-teal-950/40 focus-visible:outline-2 focus-visible:outline-teal-300"
                    onClick={() => onSelect(champion)}
                    type="button"
                  >
                    {champion.portrait_url ? (
                      <span
                        aria-label={`${champion.name} portrait`}
                        className="h-10 w-10 shrink-0 rounded border border-teal-300/60 bg-cover bg-center"
                        role="img"
                        style={{ backgroundImage: `url("${champion.portrait_url}")` }}
                      />
                    ) : (
                      <span
                        aria-label="Portrait unavailable"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-slate-600 bg-slate-800 text-[10px] font-bold text-slate-400"
                        role="img"
                      >
                        GRID
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-100">
                        {champion.name}
                      </span>
                      <span className="block truncate text-[10px] text-slate-500">ID {champion.id}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
