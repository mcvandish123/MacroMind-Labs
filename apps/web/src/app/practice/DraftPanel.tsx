"use client";

import { useState } from "react";

import { ChampionSquare, LaneIcon } from "@/features/champion-assets/ChampionArt";
import type { CritiqueRole } from "@/services/api";

import ChampionPicker from "../series-planner/components/ChampionPicker";
import LoadError from "./LoadError";
import Panel from "./Panel";
import {
  currentTurn,
  DRAFT_TURNS,
  openRoles,
  playCoachMove,
  PRACTICE_ROLES,
  suggestMove,
  undoCoachMove,
  usedChampionIds,
  type Drafter,
  type DraftContext,
  type Move,
} from "./practice-state";
import { EMPTY_BOX, GOLD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, TEAL_LABEL } from "./styles";

const BAN_SLOTS = [0, 1, 2, 3, 4];

export default function DraftPanel({
  context,
  error,
  moves,
  notice,
  onMovesChange,
  onRetry,
}: {
  /** Null until a match is chosen and its data has loaded. */
  context: DraftContext | null;
  /** Why the rival could not move, if it failed. */
  error: string | null;
  moves: Move[];
  /** What to show while there is no draft to play. */
  notice: React.ReactNode;
  onMovesChange: (moves: Move[]) => void;
  onRetry: () => void;
}) {
  const turn = context ? currentTurn(moves, context.coachSide) : null;
  const rivalSide = context?.coachSide === "blue" ? "red" : "blue";
  const status = !context
    ? "Not started"
    : turn
      ? `Turn ${moves.length + 1} of ${DRAFT_TURNS.length} · ${turn.drafter === "coach" ? "Your" : "Rival"} ${turn.kind}`
      : "Draft complete";

  return (
    <Panel aside={<span className={TEAL_LABEL}>{status}</span>} title="Draft scenario">
      <div className="grid gap-4 sm:grid-cols-2">
        <TeamDraft drafter="coach" moves={moves} title={context ? `Your team · ${context.coachSide} side` : "Your team"} />
        <TeamDraft drafter="rival" moves={moves} title={context ? `AI rival · ${rivalSide} side` : "Opponent · AI rival"} />
      </div>
      <div className="mt-4">
        {context ? (
          <DraftControls
            context={context}
            error={error}
            key={moves.length}
            moves={moves}
            onMovesChange={onMovesChange}
            onRetry={onRetry}
          />
        ) : (
          notice
        )}
      </div>
    </Panel>
  );
}

function TeamDraft({ drafter, moves, title }: { drafter: Drafter; moves: Move[]; title: string }) {
  const own = moves.filter((move) => move.drafter === drafter);
  const bans = own.filter((move) => move.kind === "ban");
  const picks = own.filter((move) => move.kind === "pick");

  return (
    <div className="min-w-0">
      <h3 className={`mb-2 ${drafter === "coach" ? TEAL_LABEL : GOLD_LABEL}`}>{title}</h3>
      {own.length === 0 ? (
        <p className={EMPTY_BOX}>No picks yet</p>
      ) : (
        <div className="space-y-3 rounded bg-[#050b15] p-3">
          <ol aria-label="Bans" className="flex flex-wrap gap-1.5">
            {BAN_SLOTS.map((slot) => {
              const ban = bans[slot];
              return (
                <li key={slot} title={ban?.reason}>
                  {ban ? (
                    <ChampionSquare name={ban.champion.name} size={34} state="banned" />
                  ) : (
                    <span className="flex h-[30px] w-[34px] items-center justify-center border border-dashed border-slate-600 text-xs text-slate-400">
                      <span className="sr-only">Ban not made yet</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <ul aria-label="Picks" className="space-y-1.5">
            {PRACTICE_ROLES.map((role) => {
              const pick = picks.find((move) => move.role === role);
              return (
                <li className="flex min-h-9 items-center gap-2 text-sm" key={role} title={pick?.reason}>
                  <LaneIcon role={role} size={16} />
                  <span className="w-14 shrink-0 text-xs text-slate-400">{role}</span>
                  {pick ? (
                    <>
                      <ChampionSquare name={pick.champion.name} size={34} />
                      <span className="truncate text-slate-100">{pick.champion.name}</span>
                    </>
                  ) : (
                    <span className="text-slate-500">Open</span>
                  )}
                </li>
              );
            })}
          </ul>
          {drafter === "rival" && picks.length > 0 ? (
            <p className="text-xs text-slate-400">Roles are estimated and can change as the rival picks.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** The current turn. Remounted every turn, so the role choice and picker start fresh. */
function DraftControls({
  context,
  error,
  moves,
  onMovesChange,
  onRetry,
}: {
  context: DraftContext;
  error: string | null;
  moves: Move[];
  onMovesChange: (moves: Move[]) => void;
  onRetry: () => void;
}) {
  const [chosenRole, setChosenRole] = useState<CritiqueRole | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const current = currentTurn(moves, context.coachSide);
  // Null while the rival is choosing and once the draft is finished.
  const turn = current?.drafter === "coach" ? current : null;
  const suggestion = turn ? suggestMove(moves, context, turn.kind, chosenRole) : null;
  const roles = openRoles(moves, "coach");
  const role = turn?.kind === "pick" ? (chosenRole ?? suggestion?.role ?? roles[0] ?? null) : null;
  const used = usedChampionIds(moves);
  const lastRivalMove = moves.findLast((move) => move.drafter === "rival");
  const hasCoachMove = moves.some((move) => move.drafter === "coach");

  function play(move: Move) {
    onMovesChange(playCoachMove(moves, move, context));
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="space-y-1 text-sm leading-6 text-slate-400">
        {lastRivalMove ? (
          <p>
            <span className="text-[#c8aa6e]">
              AI rival {lastRivalMove.kind === "ban" ? "banned" : "picked"} {lastRivalMove.champion.name}.
            </span>{" "}
            {lastRivalMove.reason}
          </p>
        ) : null}
        {!current ? (
          <p>All picks are in. Ask for the critique below.</p>
        ) : !turn ? (
          error ? null : <p>The AI rival is choosing its {current.kind}…</p>
        ) : suggestion ? (
          <p>
            <span className="text-teal-300">
              Suggested {turn.kind}: {suggestion.champion.name}
              {suggestion.role ? ` (${suggestion.role})` : ""}.
            </span>{" "}
            {suggestion.reason}
          </p>
        ) : (
          <p>There is no player data for a suggestion. Choose a champion yourself.</p>
        )}
      </div>
      {error ? <LoadError message={error} onRetry={onRetry} /> : null}

      <div className="flex flex-wrap items-center gap-2">
        {turn?.kind === "pick" ? (
          <label className="flex items-center gap-2 text-xs text-slate-300">
            Role
            <select
              className="border border-[#785A28] bg-[#091428] px-2 py-2 text-xs text-slate-200"
              onChange={(event) => setChosenRole(event.target.value as CritiqueRole)}
              value={role ?? ""}
            >
              {roles.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {turn ? (
          <button className={SECONDARY_BUTTON} onClick={() => setPickerOpen(true)} type="button">
            Choose another
          </button>
        ) : null}
        <button className={SECONDARY_BUTTON} disabled={!hasCoachMove} onClick={() => onMovesChange(undoCoachMove(moves))} type="button">
          Undo
        </button>
        <button className={SECONDARY_BUTTON} disabled={!hasCoachMove} onClick={() => onMovesChange([])} type="button">
          Restart
        </button>
        {turn ? (
          <button
            className={`${PRIMARY_BUTTON} w-full sm:ml-auto sm:w-auto`}
            disabled={!suggestion}
            onClick={() => suggestion && play(suggestion)}
            type="button"
          >
            {turn.kind === "ban" ? "Lock ban" : "Lock champion"}
          </button>
        ) : null}
      </div>

      {turn ? (
        <ChampionPicker
          champions={context.catalog.filter((champion) => !used.has(champion.id))}
          onClose={() => setPickerOpen(false)}
          onSelect={(champion) =>
            play({
              drafter: "coach",
              kind: turn.kind,
              champion: { id: champion.id, name: champion.name },
              role,
              reason: "Your choice.",
            })
          }
          open={pickerOpen}
          title={turn.kind === "ban" ? "Choose a ban" : `Choose your ${role ?? ""} pick`}
        />
      ) : null}
    </div>
  );
}
