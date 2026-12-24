import Image from "next/image";

import NavBar from "@/components/NavBar";
import { LaneIcon } from "@/features/champion-assets/ChampionArt";
import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";

import { DRAFT_ROLES } from "../series-planner/planner-state";
import { MAP_IMAGE } from "../series-setup/map-projection";
import Panel from "./Panel";

// Page shell only: every control is disabled until the step that makes it work.
const CARD_FILTERS = ["All cards", "Scenarios", "Lanes", "Items", "Analytics", "Docs"];
const STRATEGY_CARDS = ["Bot lane strategy", "Item strategy"];
const GAME_NUMBERS = [1, 2, 3, 4, 5];
const QUICK_PROMPTS = ["Show a safer bot lane option", "Plan around their jungle", "Explain this to my players"];

const FIELD_LABEL = "mb-2 block font-display text-xs font-bold uppercase tracking-[0.14em] text-amber-100";
const SELECT =
  "w-full border border-[#785A28] bg-[#091428] px-3 py-2.5 text-sm text-slate-300 disabled:opacity-80";
const EMPTY_BOX = "rounded bg-[#050b15] px-3 py-3 text-sm text-slate-400";
const TEAL_LABEL = "font-display text-xs font-bold uppercase tracking-[0.14em] text-teal-300";
const GOLD_LABEL = "font-display text-xs font-bold uppercase tracking-[0.14em] text-[#c8aa6e]";

export default function PracticeBoard() {
  return (
    <main
      className="min-h-screen bg-[#050d19] text-slate-200"
      style={{
        backgroundImage:
          "radial-gradient(circle at 60% 0%, rgba(74,166,229,0.2), transparent 38%), linear-gradient(160deg, #071525 0%, #050d19 62%, #091428 100%)",
      }}
    >
      <NavBar current="practice" />

      <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:py-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wide text-amber-100 sm:text-3xl">
              AI Rival Coach
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Practice a draft against an AI opponent, then review it with evidence from past matches.
            </p>
          </div>
          <span className="rounded border border-[#785A28]/60 bg-[#091428]/75 px-3 py-2 text-xs uppercase tracking-[0.14em] text-[#e7d5aa]">
            Sample data
          </span>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-[minmax(0,1fr)_210px]">
          <div>
            <label className={FIELD_LABEL} htmlFor="practice-match">
              Match to practice
            </label>
            <select className={SELECT} defaultValue="" disabled id="practice-match">
              <option value="">No match selected</option>
            </select>
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="practice-game">
              Game
            </label>
            <select className={SELECT} defaultValue="" disabled id="practice-game">
              <option value="">No game</option>
            </select>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-6">
            <DraftPanel />
            <StrategyBoard />
            <div className="grid gap-6 md:grid-cols-2">
              <LaningPanel />
              <TendenciesPanel />
            </div>
            <Panel title="Why this plan works">
              <p className="text-sm leading-6 text-slate-400">
                The reasons behind the plan appear here, with the past games they come from.
              </p>
            </Panel>
            <Panel aside={<span className={GOLD_LABEL}>After the draft</span>} title="Post-draft critique">
              <p className="text-sm leading-6 text-slate-400">
                Finish all picks to review your composition against the AI rival.
              </p>
            </Panel>
          </div>
          <CoachPanel />
        </div>
      </div>

      <footer className="border-t border-slate-800 px-4 py-4 text-center text-xs leading-5 text-slate-400 sm:px-6">
        <p className="mx-auto max-w-5xl">
          MacroMind isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone
          officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
          trademarks or registered trademarks of Riot Games, Inc.
        </p>
      </footer>
    </main>
  );
}

function DraftPanel() {
  return (
    <Panel aside={<span className={TEAL_LABEL}>Not started</span>} title="Draft scenario">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className={`mb-2 ${TEAL_LABEL}`}>Your team</h3>
          <p className={EMPTY_BOX}>No picks yet</p>
        </div>
        <div>
          <h3 className={`mb-2 ${GOLD_LABEL}`}>Opponent · AI rival</h3>
          <p className={EMPTY_BOX}>No picks yet</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">Suggested bans and picks appear here.</p>
        <button
          className="w-full rounded bg-teal-400 px-5 py-2.5 font-display text-sm font-bold text-[#04202a] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          disabled
          type="button"
        >
          Lock champion
        </button>
      </div>
    </Panel>
  );
}

function StrategyBoard() {
  return (
    <section aria-labelledby="strategy-board-title">
      <h2 className="font-display text-lg font-bold text-[#c8aa6e]" id="strategy-board-title">
        Your strategy board
      </h2>
      <div aria-label="Filter cards" className="mt-3 flex flex-wrap gap-2" role="group">
        {CARD_FILTERS.map((filter, index) => (
          <button
            aria-pressed={index === 0}
            className={`rounded-md border border-[#c8aa6e]/70 px-3 py-1.5 text-xs disabled:cursor-not-allowed ${
              index === 0 ? "bg-teal-950 text-white" : "text-slate-300"
            }`}
            disabled
            key={filter}
            type="button"
          >
            {filter}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-4 rounded-md border border-[#c8aa6e]/70 p-4 sm:grid-cols-2">
        {STRATEGY_CARDS.map((title) => (
          <article className="min-h-44 rounded-md bg-[#f1e6d2] p-5 text-[#091428]" key={title}>
            <h3 className="font-display text-base font-bold">{title}</h3>
            <p className="mt-2 text-sm leading-6">No plan yet.</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function LaningPanel() {
  return (
    <Panel title="Suggested laning">
      <div className="bg-[#050b15] px-4">
        <Image
          alt="Summoner's Rift minimap"
          className="mx-auto h-auto w-full max-w-[280px]"
          height={512}
          src={MAP_IMAGE.src}
          width={512}
        />
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300">
        {DRAFT_ROLES.map((role) => (
          <li className="flex items-center gap-1.5" key={role}>
            <LaneIcon role={role} />
            {role}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-slate-400">Each role&apos;s position appears on the map.</p>
    </Panel>
  );
}

function TendenciesPanel() {
  return (
    <Panel title="Opponent tendencies">
      <p className="mb-3 text-sm text-teal-300">Comfort-pick usage by game</p>
      <ConfidenceBadge sampleSize={0} tier="insufficient_data" />
      <ol className="mt-6 grid grid-cols-5 gap-2 sm:gap-3">
        {GAME_NUMBERS.map((game) => (
          <li className="text-center text-xs text-slate-300" key={game}>
            <div
              aria-hidden="true"
              className="mb-2 flex h-40 items-end justify-center rounded-sm border border-dashed border-[#785A28] pb-2 text-slate-400"
            >
              –
            </div>
            <span className="sr-only">No data for </span>Game {game}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm leading-6 text-slate-400">The opponent&apos;s habits in each game appear here.</p>
    </Panel>
  );
}

function CoachPanel() {
  return (
    <Panel className="flex flex-col" title="AI Coach">
      <p className={TEAL_LABEL}>Opponent-aware practice</p>
      <p className="mt-2 text-sm leading-6 text-slate-400">Answers will use evidence from the selected match.</p>
      <p className={`mt-5 ${EMPTY_BOX}`}>No messages yet</p>

      <div className="mt-8 lg:mt-auto lg:pt-8">
        <h3 className={GOLD_LABEL}>AI chatbox</h3>
        <ul className="mt-3 space-y-3">
          {QUICK_PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                className="flex w-full items-center justify-between gap-3 border border-[#785A28] px-3 py-2.5 text-left text-sm text-slate-300 disabled:cursor-not-allowed"
                disabled
                type="button"
              >
                {prompt}
                <span aria-hidden="true" className="text-[#c8aa6e]">
                  +
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 border border-teal-400/70 bg-[#050b15] p-3">
          <label className="sr-only" htmlFor="coach-question">
            Ask about this match
          </label>
          <textarea
            className="block w-full resize-none bg-transparent text-sm text-slate-200 placeholder:text-slate-400 disabled:cursor-not-allowed"
            disabled
            id="coach-question"
            placeholder="Ask about this match…"
            rows={2}
          />
          <div className="mt-2 flex justify-end">
            <button
              className="rounded bg-teal-400 px-4 py-1.5 text-sm font-bold text-[#04202a] disabled:cursor-not-allowed disabled:opacity-50"
              disabled
              type="button"
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </Panel>
  );
}
