"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";
import type { PlayerPool } from "@/services/api";
import { getObservedWinRate } from "../planner-state";

type PopoverPosition = { left: number; top: number };

function percentage(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

function RateBar({ value }: { value: number | null }) {
  const width = value === null ? 0 : Math.max(0, Math.min(100, value * 100));
  return (
    <span aria-label={value === null ? "Unavailable" : percentage(value)} className="relative h-2 w-24 overflow-hidden rounded-full bg-rose-500/80">
      {value !== null ? <span className="absolute inset-y-0 left-0 rounded-full bg-teal-400" style={{ width: `${width}%` }} /> : null}
    </span>
  );
}

export default function PlayerStatsPopover({
  anchor,
  player,
  teamName,
  role,
  onPointerEnter,
  onPointerLeave,
  onDismiss,
  onOpenProfile,
}: {
  anchor: HTMLElement;
  player: PlayerPool;
  teamName: string;
  role: string;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onDismiss?: () => void;
  onOpenProfile: (trigger: HTMLElement) => void;
}) {
  const popoverRef = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<PopoverPosition>({ left: 12, top: 12 });
  const observedWinRate = getObservedWinRate(player);
  const topChampions = [...player.champions].sort((a, b) => b.games - a.games).slice(0, 3);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss?.();
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) || anchor.contains(target)) return;
      onDismiss?.();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [anchor, onDismiss]);

  useEffect(() => {
    const updatePosition = () => {
      const rect = anchor.getBoundingClientRect();
      const popover = popoverRef.current;
      const width = popover?.offsetWidth ?? Math.min(320, window.innerWidth - 24);
      const height = popover?.offsetHeight ?? 360;
      const gap = 12;
      const margin = 8;
      const rightSide = rect.right + gap + width <= window.innerWidth - margin;
      const requestedLeft = rightSide ? rect.right + gap : rect.left - width - gap;
      const left = Math.max(margin, Math.min(requestedLeft, window.innerWidth - width - margin));
      const top = Math.max(margin, Math.min(rect.top, window.innerHeight - height - margin));
      setPosition({ left, top });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchor, player]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <aside
      aria-label={`${player.name} statistics`}
      className="fixed z-[70] max-h-[calc(100dvh-16px)] w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-md border border-[#C8AA6E] bg-[#091428] p-4 text-[#F0E6D2] shadow-[0_16px_50px_rgba(0,0,0,0.65)]"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onPointerLeave();
      }}
      onFocus={onPointerEnter}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
      ref={popoverRef}
      style={{ left: position.left, top: position.top }}
    >
      <header className="flex items-start justify-between gap-2 border-b border-[#785A28]/70 pb-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-sm font-bold uppercase tracking-[0.12em] text-[#C8AA6E]">
            {teamName} {player.name}
          </h2>
          <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-[#A09B8C]">{role} · {player.games} games analyzed</p>
        </div>
        <ConfidenceBadge sampleSize={player.games} tier={player.confidence} />
      </header>

      <section className="mt-3">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">General</h3>
        <dl className="mt-2 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-3"><dt>Observed win rate</dt><dd className="flex items-center gap-2 font-semibold">{percentage(observedWinRate)} <RateBar value={observedWinRate} /></dd></div>
          <div className="flex justify-between gap-3"><dt>KDA</dt><dd>{player.kda == null ? "—" : player.kda.toFixed(1)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Kill participation</dt><dd>{percentage(player.kill_participation)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Gold per minute</dt><dd>{player.gold_per_minute == null ? "—" : Math.round(player.gold_per_minute)}</dd></div>
        </dl>
        {observedWinRate === null ? <p className="mt-1 text-[9px] text-[#A09B8C]">Win rate unavailable: no champion game sample.</p> : null}
      </section>

      <section className="mt-3">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">Early game</h3>
        <dl className="mt-2 space-y-1.5 text-[11px]">
          <div className="flex justify-between gap-3"><dt>CS lead at 15</dt><dd>{percentage(player.cs_lead_at_15_rate)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Gold difference at 15</dt><dd>{player.gold_diff_at_15 == null ? "—" : `${player.gold_diff_at_15 > 0 ? "+" : ""}${Math.round(player.gold_diff_at_15)}`}</dd></div>
          <div className="flex justify-between gap-3"><dt>First blood participation</dt><dd>{percentage(player.first_blood_rate)}</dd></div>
        </dl>
      </section>

      <section className="mt-3 border-b border-[#785A28]/70 pb-3">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">Top champions</h3>
        {topChampions.length > 0 ? (
          <ul className="mt-2 space-y-1.5 text-[10px]">
            {topChampions.map((champion) => {
              const winRate = champion.games > 0 ? champion.wins / champion.games : null;
              return (
                <li className="flex items-center justify-between gap-2" key={champion.champion_id}>
                  <span className="min-w-0 truncate">{champion.name}</span>
                  <span className="shrink-0 text-[#A09B8C]">{champion.games} games · {percentage(winRate)}</span>
                </li>
              );
            })}
          </ul>
        ) : <p className="mt-2 text-[10px] text-[#A09B8C]">No champion records available.</p>}
      </section>

      <button
        className="mt-3 block w-full text-right text-[10px] font-semibold text-[#C8AA6E] hover:text-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
        onClick={(event) => onOpenProfile(event.currentTarget)}
        type="button"
      >
        Full stats →
      </button>
    </aside>,
    document.body,
  );
}