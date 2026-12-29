import { ChampionSquare } from "@/features/champion-assets/ChampionArt";
import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";
import type { GameNumberUsage, OpponentTendencies } from "@/services/api";

import LoadError from "./LoadError";
import Panel from "./Panel";
import type { Loaded } from "./use-load";

const GAME_NUMBERS = [1, 2, 3, 4, 5];

export default function TendenciesPanel({ tendencies }: { tendencies: Loaded<OpponentTendencies> }) {
  const { data, error, loading, retry } = tendencies;
  const bars = data?.status === "ok" ? data.by_game : [];
  const highest = Math.max(0, ...bars.filter(isReliable).map((bar) => bar.usage ?? 0));

  return (
    <Panel title="Opponent tendencies">
      <p className="mb-3 text-sm text-teal-300">
        Comfort-pick usage by game{data?.team_name ? ` · ${data.team_name}` : ""}
      </p>
      <ConfidenceBadge sampleSize={data?.sample_size ?? 0} tier={data?.confidence ?? "insufficient_data"} />
      <ol className="mt-6 grid grid-cols-5 gap-2 sm:gap-3">
        {GAME_NUMBERS.map((game) => (
          <UsageBar bar={bars.find((bar) => bar.game_number === game)} game={game} highest={highest} key={game} />
        ))}
      </ol>
      <div className="mt-4 space-y-3 text-sm leading-6 text-slate-400">
        {loading ? (
          <p role="status">Loading the opponent&apos;s past games…</p>
        ) : error ? (
          <LoadError message={error} onRetry={retry} />
        ) : data?.status === "unavailable" ? (
          <LoadError message={data.message ?? "Scouting data is unavailable right now."} onRetry={retry} />
        ) : data?.status === "insufficient_data" ? (
          <p>{data.message}</p>
        ) : data ? (
          <>
            <p>{data.insight ?? "There are not enough games to compare Game 1 to Game 5."}</p>
            {/* Says how many games were left out, when there are any. */}
            {data.message ? <p className="text-xs">{data.message}</p> : null}
            {data.comfort_picks.length > 0 ? (
              <ul aria-label="Comfort picks" className="flex flex-wrap gap-1.5">
                {data.comfort_picks.map((pick) => {
                  const name = pick.champion_name ?? pick.champion_id;
                  return (
                    <li key={pick.champion_id} title={`${name}${pick.player_name ? `, ${pick.player_name}` : ""}: ${pick.games} games`}>
                      <ChampionSquare name={name} size={32} />
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        ) : (
          <p>The opponent&apos;s habits in each game appear here.</p>
        )}
      </div>
    </Panel>
  );
}

function isReliable(bar: GameNumberUsage): boolean {
  return bar.usage !== null && bar.confidence !== "insufficient_data";
}

function UsageBar({ bar, game, highest }: { bar: GameNumberUsage | undefined; game: number; highest: number }) {
  const percent = bar?.usage == null ? null : Math.round(bar.usage * 100);
  // Bars are drawn relative to the highest one, because real usage rarely passes 30%.
  const height = bar && isReliable(bar) && highest > 0 ? ((bar.usage ?? 0) / highest) * 100 : null;

  return (
    <li className="text-center text-xs text-slate-300">
      <div className={`mb-2 flex h-40 flex-col justify-end rounded-sm ${height === null ? "border border-dashed border-[#785A28] pb-2 text-slate-400" : ""}`}>
        <span className={height === null ? "" : "mb-1 font-bold text-amber-100"}>{percent === null ? "–" : `${percent}%`}</span>
        {height !== null ? <span aria-hidden="true" className="block rounded-t-sm bg-teal-400" style={{ height: `${height * 0.85}%` }} /> : null}
      </div>
      Game {game}
      <span className="block text-[10px] text-slate-400">
        {bar && height === null && bar.sample_size > 0 ? "Too few · " : ""}n={bar?.sample_size ?? 0}
      </span>
    </li>
  );
}
