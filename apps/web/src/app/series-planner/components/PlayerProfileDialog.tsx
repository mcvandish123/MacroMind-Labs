"use client";

import type { RefObject } from "react";

import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";
import { ChampionSquare, PlayerCard } from "@/features/champion-assets/ChampionArt";
import type { PlayerPool } from "@/services/api";
import { getObservedWinRate } from "../planner-state";

import PlannerDialog from "./PlannerDialog";

function percentage(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-[#785A28]/80 bg-[#010A13] p-3">
      <p className="truncate text-[9px] font-bold uppercase tracking-[0.12em] text-[#C8AA6E]">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums text-[#F0E6D2]">{value}</p>
    </div>
  );
}

export default function PlayerProfileDialog({
  player,
  teamName,
  role,
  championName,
  igl,
  open,
  onClose,
  returnFocusRef,
}: {
  player: PlayerPool;
  teamName: string;
  role: string;
  championName: string | null;
  igl: boolean;
  open: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const winRate = getObservedWinRate(player);
  const topChampions = [...player.champions].sort((a, b) => b.games - a.games).slice(0, 6);

  return (
    <PlannerDialog
      className="max-w-[1000px]"
      onClose={onClose}
      open={open}
      returnFocusRef={returnFocusRef}
      title={`${player.name} · Profile`}
      titleId="player-profile-title"
    >
      <div className="max-h-[calc(100dvh-7rem)] overflow-y-auto px-5 pb-6 sm:px-8 sm:pb-8">
        <div className="grid gap-6 md:grid-cols-[170px_minmax(0,1fr)] md:items-start">
          <div className="mx-auto w-36 md:mx-0 md:w-[162px]">
            <PlayerCard
              canPick={false}
              championName={championName}
              igl={igl}
              onPick={() => undefined}
              playerName={player.name}
              role={role}
              static
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#785A28]/70 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold uppercase tracking-[0.1em] text-[#C8AA6E]">{teamName} {player.name}</h3>
                <p className="mt-1 text-sm text-[#F0E6D2]">{player.name} / {teamName}</p>
                <p className="mt-2 text-[10px] uppercase tracking-[0.16em] text-[#A09B8C]">{role}{igl ? " · In-game leader" : ""}</p>
              </div>
              <ConfidenceBadge sampleSize={player.games} tier={player.confidence} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatTile label="Observed win rate" value={percentage(winRate)} />
              <StatTile label="KDA" value={player.kda == null ? "—" : player.kda.toFixed(1)} />
              <StatTile label="Kill participation" value={percentage(player.kill_participation)} />
              <StatTile label="Gold per minute" value={player.gold_per_minute == null ? "—" : `${Math.round(player.gold_per_minute)}`} />
              <StatTile label="Ahead in CS at 15" value={percentage(player.cs_lead_at_15_rate)} />
              <StatTile label="First blood participation" value={percentage(player.first_blood_rate)} />
            </dl>
            <p className="mt-2 text-[9px] leading-4 text-[#A09B8C]">
              Win rate is calculated from the champion-game records available for this player; missing metrics are unavailable, not estimated.
            </p>
          </div>
        </div>

        <section aria-labelledby="profile-champions-title" className="mt-7">
          <h3 className="font-display text-sm font-bold uppercase tracking-[0.12em] text-[#C8AA6E]" id="profile-champions-title">
            Most picked champions
          </h3>
          {topChampions.length === 0 ? (
            <p className="mt-3 rounded border border-dashed border-[#785A28] p-4 text-sm text-[#A09B8C]" role="status">
              No champion performance records are available for this player.
            </p>
          ) : (
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {topChampions.map((champion) => {
                const pickShare = player.games > 0 ? champion.games / player.games : null;
                const championWinRate = champion.games > 0 ? champion.wins / champion.games : null;
                return (
                  <li className="min-w-0 rounded-md border border-[#785A28]/80 bg-[#010A13] p-2" key={champion.champion_id}>
                    <div className="flex justify-center">
                      <ChampionSquare name={champion.name} size={72} />
                    </div>
                    <p className="mt-2 truncate font-display text-[10px] font-bold uppercase tracking-[0.12em] text-[#F0E6D2]" title={champion.name}>
                      {champion.name}
                    </p>
                    <dl className="mt-2 space-y-1 text-[9px] text-[#A09B8C]">
                      <div className="flex justify-between gap-1"><dt>Observed games</dt><dd>{champion.games}</dd></div>
                      <div className="flex justify-between gap-1"><dt>Sample share</dt><dd>{percentage(pickShare)}</dd></div>
                      <div className="flex justify-between gap-1"><dt>Win rate</dt><dd>{percentage(championWinRate)}</dd></div>
                      <div className="flex justify-between gap-1"><dt>KDA</dt><dd>{champion.kda == null ? "—" : champion.kda.toFixed(1)}</dd></div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </PlannerDialog>
  );
}