"use client";

import type { RefObject } from "react";

import { ChampionSquare, type PoolTileState } from "@/features/champion-assets/ChampionArt";

import PlannerDialog from "./PlannerDialog";

export type ChampionGridItem = { id: string; name: string; state: PoolTileState };

export default function ChampionGridDialog({
  title,
  titleId,
  items,
  open,
  onClose,
  returnFocusRef,
}: {
  title: string;
  titleId: string;
  items: ChampionGridItem[];
  open: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <PlannerDialog
      className="max-w-[900px]"
      onClose={onClose}
      open={open}
      returnFocusRef={returnFocusRef}
      title={title}
      titleId={titleId}
    >
      <div className="max-h-[calc(100dvh-8rem)] overflow-y-auto px-5 pb-6 sm:px-8 sm:pb-8">
        {items.length === 0 ? (
          <p className="rounded border border-dashed border-[#785A28] px-4 py-10 text-center text-sm text-[#A09B8C]" role="status">
            No champion records are available for this context.
          </p>
        ) : (
          <ul aria-label={title} className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 md:grid-cols-5">
            {items.map((item) => (
              <li className="flex min-w-0 flex-col items-center gap-1" key={item.id}>
                <ChampionSquare name={item.name} size={80} state={item.state} />
                <span className="max-w-full truncate font-display text-[11px] font-bold uppercase tracking-[0.12em] text-[#F0E6D2]" title={item.name}>
                  {item.name}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PlannerDialog>
  );
}