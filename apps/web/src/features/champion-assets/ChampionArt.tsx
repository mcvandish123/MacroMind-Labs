import Image from "next/image";

import { FRAME_ASSETS, getChampionArt, LANE_ICONS, TEST_PLAYER_PORTRAIT } from "./champion-assets";

export type PoolTileState = "available" | "banned" | "picked" | "locked";

const POOL_FRAMES: Record<Exclude<PoolTileState, "available">, string> = {
  banned: FRAME_ASSETS.poolBanned,
  picked: FRAME_ASSETS.poolPicked,
  locked: FRAME_ASSETS.poolLocked,
};

const STATE_LABELS: Record<PoolTileState, string> = {
  available: "available",
  banned: "banned",
  picked: "picked",
  locked: "Fearless locked",
};

/** Square champion icon (Data Dragon "champion square") inside a MacroMind pool frame. */
export function ChampionSquare({
  name,
  state = "available",
  size = 64,
  showName = false,
  fallbackUrl = null,
}: {
  name: string;
  state?: PoolTileState;
  size?: number;
  showName?: boolean;
  fallbackUrl?: string | null;
}) {
  const art = getChampionArt(name);
  const src = art?.square ?? fallbackUrl;
  // Bans stay bright so their red frame and the champion remain readable.
  const dimmed = state === "locked" || state === "picked";
  return (
    <span
      className={`relative inline-block shrink-0 overflow-hidden ${state === "available" ? "rounded-[3px] border-2 border-teal-300/70 bg-[#091425]" : ""}`}
      style={{ width: size, height: Math.round(size * (state === "available" ? 1 : 72 / 82)) }}
      title={`${name} · ${STATE_LABELS[state]}`}
    >
      {state !== "available" && (
        <Image
          alt=""
          aria-hidden="true"
          className={`pointer-events-none select-none ${state === "banned" ? "brightness-[1.8] saturate-150" : ""}`}
          fill
          sizes={`${size}px`}
          src={POOL_FRAMES[state]}
        />
      )}
      <span className={`absolute ${state === "available" ? "inset-0" : "inset-[7%]"} overflow-hidden`}>
        {src ? (
          <Image
            alt={`${name} (${STATE_LABELS[state]})`}
            className={`object-cover ${dimmed ? "opacity-70 grayscale-[35%]" : ""}`}
            fill
            sizes={`${size}px`}
            src={src}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-slate-800 text-[9px] font-bold text-slate-400">
            {name.slice(0, 3).toUpperCase()}
          </span>
        )}
      </span>
      {showName && (
        <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/90 to-transparent px-1 pt-2 text-[10px] leading-4 text-white">
          {name}
        </span>
      )}
    </span>
  );
}

/** Champion loading-screen art with a gold border and the name underneath (the "hero picker" look). */
export function ChampionLoadingArt({ name, className = "" }: { name: string; className?: string }) {
  const art = getChampionArt(name);
  return (
    <span className={`flex flex-col ${className}`}>
      <span className="relative block aspect-[308/400] w-full overflow-hidden border border-amber-300/80 bg-[#0a1424]">
        {art ? (
          <Image alt={`${name} loading screen art`} className="object-cover object-top" fill sizes="80px" src={art.loading} />
        ) : (
          <span className="flex h-full items-center justify-center text-[9px] text-slate-400">No art</span>
        )}
      </span>
      <span
        className="mt-1 truncate font-display text-[clamp(10px,0.85vw,13px)] font-bold uppercase tracking-[0.1em] text-amber-200 [text-shadow:0_1px_2px_#000,0_0_6px_#000]"
        title={name}
      >
        {name}
      </span>
    </span>
  );
}

export function LaneIcon({ role, size = 14 }: { role: string; size?: number }) {
  const src = LANE_ICONS[role];
  if (!src) return null;
  return <Image alt="" aria-hidden="true" className="inline-block" height={size} src={src} width={size} />;
}

function LaneFill({ role }: { role: string }) {
  const src = LANE_ICONS[role];
  if (!src) return null;
  return <Image alt="" aria-hidden="true" className="object-contain" fill sizes="24px" src={src} />;
}

/**
 * Draft-board player card: player photo, vertical name, picked champion's loading art.
 * Only a picked slot shows the frame with the "PICKED" badge; an open slot uses the blank frame and a pick button.
 * Player stats are opened from the lane icon so the profile overlay doesn't block adjacent cards.
 */
export function PlayerCard({
  playerName,
  role,
  championName,
  slotFocusId,
  igl = false,
  editing = false,
  statsOpen = false,
  canPick,
  onPick,
  onEditChampion,
  onToggleIgl,
  onOpenProfile,
  onPointerFocus,
  static: staticCard = false,
}: {
  playerName: string | null;
  role: string;
  championName: string | null;
  slotFocusId?: string;
  igl?: boolean;
  editing?: boolean;
  statsOpen?: boolean;
  canPick: boolean;
  onPick: () => void;
  onEditChampion?: (trigger: HTMLElement) => void;
  /** Makes this player the team's IGL, or clears it when they already are. */
  onToggleIgl?: () => void;
  onOpenProfile?: (trigger: HTMLElement) => void;
  onPointerFocus?: (anchor: HTMLElement | null) => void;
  /** Renders the card without its interactive draft controls, for read-only profile views. */
  static?: boolean;
}) {
  const displayName = playerName ?? role;
  return (
    <article
      aria-label={`${role}: ${playerName ?? "player unknown"}, ${championName ? `picked ${championName}` : "no pick yet"}`}
      className={`relative aspect-[162/278] w-full min-w-0 overflow-hidden focus-visible:outline-2 focus-visible:outline-[#C8AA6E] ${editing ? "ring-2 ring-inset ring-[#C8AA6E]" : ""}`}
      data-draft-slot={slotFocusId}
      tabIndex={slotFocusId ? -1 : undefined}
    >
      {/* Photo and art sit inside the frame's inner edge. */}
      <div className="absolute inset-[5%_6%_4%_6%] overflow-hidden bg-gradient-to-b from-[#121f33] to-[#050b15]">
        <Image
          alt={`${displayName} (test photo)`}
          className="object-cover object-top"
          fill
          sizes="170px"
          src={TEST_PLAYER_PORTRAIT}
          style={{ objectPosition: "70% 0%" }}
        />
        <div className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-[#050b15]/80 to-transparent" />
        <p
          className="absolute left-[6%] top-[4%] max-h-[56%] truncate font-display text-[clamp(11px,1.15vw,18px)] font-bold uppercase leading-none tracking-wide text-white [writing-mode:vertical-rl]"
          title={displayName}
        >
          {displayName}
        </p>
        <div className="absolute bottom-[17%] left-[5%] w-[34%]">
          {championName ? (
            onEditChampion && !staticCard ? (
              <button
                aria-label={`Edit ${championName} champion slot`}
                className="relative z-30 block w-full rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
                onClick={(event) => {
                  event.stopPropagation();
                  onEditChampion(event.currentTarget);
                }}
                type="button"
              >
                <ChampionLoadingArt name={championName} />
              </button>
            ) : (
              <ChampionLoadingArt name={championName} />
            )
          ) : (
            <span aria-hidden="true" className="block aspect-[308/400] w-full border border-dashed border-slate-500/70 bg-black/40" />
          )}
        </div>
      </div>
      <Image
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none"
        fill
        sizes="170px"
        src={
          igl
            ? championName
              ? FRAME_ASSETS.playerCardIgl
              : FRAME_ASSETS.playerCardIglBlank
            : championName
              ? FRAME_ASSETS.playerCard
              : FRAME_ASSETS.playerCardBlank
        }
      />
    {!staticCard && onOpenProfile ? (
      <button
        aria-label={`Open ${displayName} player profile`}
        className="absolute inset-0 z-10 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
        onClick={(event) => onOpenProfile(event.currentTarget)}
        type="button"
      />
    ) : null}
    {/* Lane box, top right, as in the prototype. */}
    {onPointerFocus && !staticCard ? (
      <button
        aria-label={`${role} · ${displayName} stats`}
        aria-expanded={statsOpen}
        className={`group absolute right-[9%] top-[8%] z-20 flex aspect-square w-[15%] items-center justify-center border-2 border-amber-300/80 bg-[#050b15]/90 cursor-help after:absolute after:-inset-1.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] focus-visible:ring-2 focus-visible:ring-[#C8AA6E] ${statsOpen ? "shadow-[0_0_12px_rgba(200,170,110,0.9)]" : "hover:shadow-[0_0_12px_rgba(200,170,110,0.75)]"}`}
        onBlur={() => {
          if (statsOpen) onPointerFocus(null);
        }}
        onClick={(event) => {
          const pointerType = event.currentTarget.dataset.statsPointerType;
          delete event.currentTarget.dataset.statsPointerType;
          if (pointerType === "mouse" || pointerType === "pen" || !statsOpen) {
            onPointerFocus(event.currentTarget);
          } else {
            onPointerFocus(null);
          }
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) onPointerFocus(event.currentTarget);
        }}
        onPointerDown={(event) => {
          event.currentTarget.dataset.statsPointerType = event.pointerType;
        }}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") onPointerFocus(event.currentTarget);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "touch") onPointerFocus(null);
        }}
        title={`${role} · ${displayName} stats`}
        type="button"
      >
        <span className="relative h-[70%] w-[70%]">
          <LaneFill role={role} />
        </span>
      </button>
    ) : (
      <span
        className="pointer-events-none absolute right-[9%] top-[8%] flex aspect-square w-[15%] items-center justify-center border-2 border-amber-300/80 bg-[#050b15]/90"
        title={role}
      >
        <span className="relative h-[70%] w-[70%]">
          <LaneFill role={role} />
        </span>
      </span>
    )}
      {!staticCard && onToggleIgl && (
        <button
          aria-label={igl ? `Remove ${displayName} as IGL` : `Make ${displayName} the IGL`}
          aria-pressed={igl}
          className={`absolute bottom-[4%] left-[8%] z-20 flex h-[13%] w-[22%] flex-col items-center justify-center rounded-sm transition focus-visible:outline-2 focus-visible:outline-amber-300 ${
            igl ? "hover:bg-black/30" : "text-amber-200/50 hover:bg-black/50 hover:text-amber-200"
          }`}
          onClick={onToggleIgl}
          title={igl ? "IGL · click to remove" : "Set as IGL"}
          type="button"
        >
          {/* The IGL frame already draws the crown and label. */}
          {!igl && (
            <>
              <span aria-hidden="true" className="text-[clamp(11px,1vw,16px)] leading-none">♛</span>
              <span className="text-[clamp(7px,0.55vw,9px)] font-bold uppercase leading-none tracking-wider">IGL</span>
            </>
          )}
        </button>
      )}
      {!staticCard && !championName && (
        <button
          aria-label={`Choose ${role} pick`}
          className="absolute bottom-[6.5%] right-[6%] z-20 w-[40%] border border-teal-300/70 bg-[#050b15] py-[3%] text-[clamp(8px,0.7vw,11px)] font-semibold uppercase tracking-wider text-teal-100 transition hover:bg-teal-900 disabled:cursor-not-allowed disabled:text-slate-500 focus-visible:outline-2 focus-visible:outline-teal-300"
          disabled={!canPick}
          onClick={onPick}
          type="button"
        >
          Pick
        </button>
      )}
    </article>
  );
}
