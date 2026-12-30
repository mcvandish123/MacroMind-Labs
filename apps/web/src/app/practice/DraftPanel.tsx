"use client";

import { useState } from "react";

import { ChampionSquare, LaneIcon } from "@/features/champion-assets/ChampionArt";
import TierBadge from "@/features/scouting/components/TierBadge";
import type { ChampionCatalogItem, CritiqueRole, TeamPools } from "@/services/api";

import ChampionPicker from "../series-planner/components/ChampionPicker";
import LoadError from "./LoadError";
import Panel from "./Panel";
import {
  currentTurn,
  DRAFT_TURNS,
  openRoles,
  pickWithoutRole,
  playCoachMove,
  playForRival,
  PRACTICE_ROLES,
  setRivalRole,
  suggestMove,
  teamPicks,
  unavailableChampionIds,
  undoCoachMove,
  type Drafter,
  type DraftContext,
  type Move,
} from "./practice-state";
import { EMPTY_BOX, GOLD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, TEAL_LABEL } from "./styles";
import type { Draft } from "./use-draft";
import type { Loaded } from "./use-load";

const BAN_SLOTS = [0, 1, 2, 3, 4];

/** A team and its players' champions. The data is null when the team has no recorded games. */
type TeamData = { name: string; pools: Loaded<TeamPools | null> };

export default function DraftPanel({
  coach,
  context,
  draft,
  notice,
  rival,
}: {
  coach: TeamData;
  /** Null until a match is chosen and its data has loaded. */
  context: DraftContext | null;
  draft: Draft;
  /** What to show while there is no draft to play. */
  notice: React.ReactNode;
  rival: TeamData;
}) {
  const { moves, setMoves } = draft;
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
        <TeamDraft
          drafter="rival"
          moves={moves}
          onRoleChange={(championId, role) => setMoves(setRivalRole(moves, championId, role))}
          title={context ? `AI rival · ${rivalSide} side` : "Opponent · AI rival"}
        />
      </div>
      <div className="mt-4 space-y-4">
        {context ? (
          <>
            <LockedChampions context={context} />
            <PlayerDataNotice teams={[coach, rival]} />
            <DraftControls coach={coach} context={context} draft={draft} key={moves.length} rival={rival} />
          </>
        ) : (
          notice
        )}
      </div>
    </Panel>
  );
}

function TeamDraft({
  drafter,
  moves,
  onRoleChange,
  title,
}: {
  drafter: Drafter;
  moves: Move[];
  /** Only for the rival, whose roles are estimates the coach can correct. */
  onRoleChange?: (championId: string, role: CritiqueRole) => void;
  title: string;
}) {
  const own = moves.filter((move) => move.drafter === drafter);
  const bans = own.filter((move) => move.kind === "ban");
  const picks = teamPicks(moves, drafter);
  const open = openRoles(moves, drafter);
  // One row for each role, then the picks whose role is unclear.
  const rows = [
    ...PRACTICE_ROLES.map((role) => ({ role, pick: picks.find((pick) => pick.role === role) })),
    ...picks.filter((pick) => !pick.role).map((pick) => ({ role: null, pick })),
  ];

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
            {rows.map(({ role, pick }) => (
              <li className="flex min-h-9 items-center gap-2 text-sm" key={pick?.champion.id ?? role} title={pick?.reason}>
                <span className="w-4 shrink-0">{role ? <LaneIcon role={role} size={16} /> : null}</span>
                {pick && onRoleChange ? (
                  <select
                    aria-label={`Role of ${pick.champion.name}`}
                    className={`w-26 shrink-0 border bg-[#091428] py-1.5 pl-1.5 pr-2! text-xs text-slate-200 ${role ? "border-slate-700" : "border-amber-300"}`}
                    onChange={(event) => onRoleChange(pick.champion.id, event.target.value as CritiqueRole)}
                    value={role ?? ""}
                  >
                    {role ? null : (
                      <option disabled value="">
                        Role unclear
                      </option>
                    )}
                    {/* A known role can be corrected to any other. The pick that had it becomes unclear. */}
                    {(role ? PRACTICE_ROLES : open).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={`shrink-0 text-xs text-slate-400 ${onRoleChange ? "w-26" : "w-14"}`}>{role}</span>
                )}
                {pick ? (
                  <>
                    <ChampionSquare name={pick.champion.name} size={34} />
                    <span className="truncate text-slate-100">{pick.champion.name}</span>
                  </>
                ) : (
                  <span className="text-slate-500">Open</span>
                )}
              </li>
            ))}
          </ul>
          {onRoleChange && picks.length > 0 ? (
            <p className="text-xs text-slate-400">Rival roles are estimates. Change one if it looks wrong.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** What the earlier games of the match lock. Game 1 has none. */
function LockedChampions({ context }: { context: DraftContext }) {
  const { earlierGames, repeatedPick } = context;
  if (earlierGames.length === 0) return null;
  if (repeatedPick) {
    return (
      <p className={EMPTY_BOX}>
        Nothing is locked. {repeatedPick.name} was picked in Games {repeatedPick.gameNumbers.join(" and ")}, so this match
        was not Fearless.
      </p>
    );
  }
  return (
    <section className="rounded bg-[#050b15] p-3">
      <h3 className={GOLD_LABEL}>Locked by Fearless</h3>
      <p className="mt-1 text-xs text-slate-400">Picked in earlier games, so neither team can use them.</p>
      <ul className="mt-3 space-y-2">
        {earlierGames.map(({ gameNumber, picks, gap }) => (
          <li className="flex items-center gap-1.5 text-xs" key={gameNumber}>
            <span className="w-14 shrink-0 text-slate-400">Game {gameNumber}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {picks.map((champion) => (
                <ChampionSquare key={champion.id} name={champion.name} size={34} state="locked" />
              ))}
              {gap ? <span className="text-amber-200">{gap}</span> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Says when suggestions are missing because of a team's player data. The draft works without it. */
function PlayerDataNotice({ teams }: { teams: TeamData[] }) {
  const failed = teams.filter(({ pools }) => pools.error);
  const empty = teams.filter(({ pools }) => !pools.loading && !pools.error && !pools.data);
  const names = (list: TeamData[]) => list.map((team) => team.name).join(" and ");

  return (
    <>
      {failed.length > 0 ? (
        <LoadError
          message={`Player data for ${names(failed)} did not load. You can still draft, but with fewer suggestions.`}
          onRetry={() => failed.forEach(({ pools }) => pools.retry())}
        />
      ) : null}
      {empty.length > 0 ? (
        <p className="text-sm text-slate-400">
          No games are recorded for {names(empty)}, so there are no suggestions from those players.
        </p>
      ) : null}
    </>
  );
}

/** The current turn. Remounted every turn, so the role choice and picker start fresh. */
function DraftControls({
  coach,
  context,
  draft,
  rival,
}: {
  coach: TeamData;
  context: DraftContext;
  draft: Draft;
  rival: TeamData;
}) {
  const [chosenRole, setChosenRole] = useState<CritiqueRole | null>(null);
  const [pendingSelection, setPendingSelection] = useState<ChampionCatalogItem | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const { failure, moves, retry, setMoves } = draft;
  const current = currentTurn(moves, context.coachSide);
  // Null while the rival is choosing and once the draft is finished.
  const turn = current?.drafter === "coach" ? current : null;
  const players = { coach: coach.pools.data, rival: rival.pools.data };
  const suggestion = turn ? suggestMove(moves, context, players, turn.kind, chosenRole) : null;
  // A pick is suggested from the coach's players, and a ban from the rival's.
  const suggestionLoading = turn?.kind === "ban" ? rival.pools.loading : coach.pools.loading;
  const roles = openRoles(moves, "coach");
  const role = turn?.kind === "pick" ? (chosenRole ?? suggestion?.role ?? roles[0] ?? null) : null;
  const unavailable = unavailableChampionIds(moves, context);
  const lastRivalMove = moves.findLast((move) => move.drafter === "rival");
  const unclearPick = current ? null : pickWithoutRole(moves);
  const canUndo = undoCoachMove(moves) !== moves;
  const canLockSelection = pendingSelection !== null && !unavailable.has(pendingSelection.id);
  const canLock = pendingSelection ? canLockSelection : Boolean(turn && suggestion);

  function play(move: Move) {
    setMoves(playCoachMove(moves, move, context));
  }

  function choose(champion: ChampionCatalogItem) {
    setPendingSelection(champion);
    setPickerOpen(false);
  }

  function lockSelection() {
    if (pendingSelection) {
      if (!canLockSelection) return;

      const champion = { id: pendingSelection.id, name: pendingSelection.name };
      if (turn) {
        play({ drafter: "coach", kind: turn.kind, champion, role, reason: "Your choice." });
      } else if (failure && current?.drafter === "rival") {
        setMoves(playForRival(moves, champion, context));
      }
      setPendingSelection(null);
      return;
    }

    if (turn && suggestion) play(suggestion);
  }

  function retryRival() {
    setPendingSelection(null);
    setPickerOpen(false);
    retry();
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="space-y-1 text-sm leading-6 text-slate-400">
        {lastRivalMove ? <RivalMove move={lastRivalMove} /> : null}
        {pendingSelection && current ? (
          <p>
            <span className="text-teal-300">
              Selected {turn ? `your ${turn.kind}` : `the rival's ${current.kind}`}: {pendingSelection.name}
              {turn?.kind === "pick" && role ? ` (${role})` : ""}.
            </span>{" "}
            Lock this choice to add it to the draft.
          </p>
        ) : !current ? (
          <p>
            {unclearPick
              ? `Set the role of ${unclearPick.champion.name} to get the critique.`
              : "All picks are in. Ask for the critique below."}
          </p>
        ) : !turn ? (
          failure ? null : <p>The AI rival is choosing its {current.kind}…</p>
        ) : suggestion ? (
          <p>
            <span className="text-teal-300">
              Suggested {turn.kind}: {suggestion.champion.name}
              {suggestion.role ? ` (${suggestion.role})` : ""}.
            </span>{" "}
            {suggestion.reason}
          </p>
        ) : suggestionLoading ? (
          <p>Loading player data for a suggestion…</p>
        ) : (
          <p>There is no suggestion for this turn. Choose a champion yourself.</p>
        )}
      </div>
      {failure?.canRetry ? <LoadError message={failure.message} onRetry={retryRival} /> : null}
      {failure && !failure.canRetry ? (
        <p className="rounded border border-rose-400/40 bg-rose-950/30 px-3 py-3 text-sm text-rose-100" role="alert">
          The rival has no move: {failure.message} Choose its champion yourself{canUndo ? ", or undo" : ""}.
        </p>
      ) : null}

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
        {turn || failure ? (
          <button className={SECONDARY_BUTTON} onClick={() => setPickerOpen(true)} type="button">
            {!turn
              ? pendingSelection
                ? "Choose another"
                : "Choose for the rival"
              : suggestion || pendingSelection
                ? "Choose another"
                : "Choose a champion"}
          </button>
        ) : null}
        <button className={SECONDARY_BUTTON} disabled={!canUndo} onClick={() => setMoves(undoCoachMove(moves))} type="button">
          Undo
        </button>
        <button className={SECONDARY_BUTTON} disabled={!canUndo} onClick={() => setMoves([])} type="button">
          Restart
        </button>
        {turn || (failure && current?.drafter === "rival") ? (
          <button
            className={`${PRIMARY_BUTTON} w-full sm:ml-auto sm:w-auto`}
            disabled={!canLock}
            onClick={lockSelection}
            type="button"
          >
            {current?.kind === "ban" ? "Lock ban" : "Lock champion"}
          </button>
        ) : null}
      </div>

      {turn || failure ? (
        <ChampionPicker
          champions={context.catalog.filter((champion) => !unavailable.has(champion.id))}
          onClose={() => setPickerOpen(false)}
          onSelect={choose}
          open={pickerOpen}
          title={
            !turn ? `Choose the rival's ${current?.kind}` : turn.kind === "ban" ? "Choose a ban" : `Choose your ${role ?? ""} pick`
          }
        />
      ) : null}
    </div>
  );
}

function RivalMove({ move }: { move: Move }) {
  const verb = move.kind === "ban" ? "banned" : "picked";
  return (
    <p>
      <span className="text-[#c8aa6e]">
        {move.chosenByCoach ? `You ${verb} ${move.champion.name} for the rival.` : `AI rival ${verb} ${move.champion.name}.`}
      </span>{" "}
      {move.reason} {move.limited ? <TierBadge label="Limited data" size="sm" tone="gold" /> : null}
    </p>
  );
}
