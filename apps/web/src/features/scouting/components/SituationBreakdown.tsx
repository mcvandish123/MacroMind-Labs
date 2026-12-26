import type { ReactNode } from "react";

import type { ChampionObservation, ScoutingSituations, SituationDimension, SituationGroup } from "@/services/api";

import { observationName, situationSegments, tierLabel, type DraftKind } from "../report-view-model";
import ChampionPortrait from "./ChampionPortrait";
import ReportSection from "./ReportSection";
import SegmentedToggle from "./SegmentedToggle";
import TierBadge from "./TierBadge";

const TEAL = "bg-[#0AC8B9]";
const GOLD = "bg-[#C89B3C]";
const RED = "bg-[#C7393B]";

/**
 * Figma keys: blue/red sides are teal/red; games 1–3 and leading/tied/trailing are teal/gold/red.
 * Games 4 and 5 reuse the page's blue glow and muted text colours.
 */
const SEGMENT_COLORS: Record<SituationDimension, string[]> = {
  side: [TEAL, RED],
  game_number: [TEAL, GOLD, RED, "bg-[#4AA6E5]", "bg-[#A09B8C]"],
  series_standing: [TEAL, GOLD, RED],
};

function segmentColor(dimension: SituationDimension, index: number): string {
  const colors = SEGMENT_COLORS[dimension];
  return colors[index % colors.length];
}

function SegmentedBar({
  champion,
  kind,
  group,
}: {
  champion: ChampionObservation;
  kind: DraftKind;
  group: SituationGroup;
}) {
  const segments = situationSegments(champion.champion_id, kind, group);
  const verb = kind === "pick" ? "picked" : "banned";
  const description = segments
    .map((segment) => `${segment.label}: ${verb} in ${segment.count} of ${segment.denominator}`)
    .join("; ");
  const empty = segments.every((segment) => segment.widthPct === 0);
  return (
    <div className="flex w-[58%] max-w-[219px] shrink-0 items-center" title={description}>
      <span className="sr-only">{description}</span>
      <span
        aria-hidden="true"
        className="flex h-[19px] w-full overflow-hidden rounded-[10px] border-[0.3px] border-black bg-[#0A323C]"
      >
        {empty
          ? null
          : segments.map((segment, index) =>
              segment.widthPct > 0 ? (
                <span
                  className={`h-full ${segmentColor(group.dimension, index)}`}
                  key={segment.key}
                  style={{ width: `${segment.widthPct}%` }}
                  title={`${segment.label}: ${segment.count} of ${segment.denominator}`}
                />
              ) : null,
            )}
      </span>
    </div>
  );
}

function BreakdownCard({
  title,
  group,
  champions,
  kind,
  unknownLabel,
  emptyLabel,
}: {
  title: string;
  group: SituationGroup;
  champions: ChampionObservation[];
  kind: DraftKind;
  unknownLabel?: string;
  emptyLabel: string;
}) {
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border-[0.5px] border-[#785A28] bg-[#010A13] px-[18px] pb-5 pt-[18px]">
      <h3 className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]">{title}</h3>
      {group.slices.length > 0 ? (
        <ul aria-label={`${title} legend`} className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {group.slices.map((slice, index) => {
            const insufficient = slice.confidence.tier === "insufficient_data";
            return (
              <li
                className={`flex items-center gap-1.5 text-[10px] uppercase leading-4 tracking-wide text-white ${insufficient ? "opacity-60" : ""}`}
                key={slice.key}
                title={`${slice.complete_draft_games} complete drafts · ${tierLabel(slice.confidence.tier)} sample${insufficient ? " (fewer than 5 games)" : ""}`}
              >
                <span aria-hidden="true" className={`h-[7px] w-[7px] rounded-full ${segmentColor(group.dimension, index)}`} />
                {slice.label}
                <span className="normal-case tabular-nums text-[#A09B8C]">n={slice.complete_draft_games}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {group.slices.length === 0 ? (
        <p className="mt-4 text-xs leading-[18px] text-[#A09B8C]">{emptyLabel}</p>
      ) : champions.length === 0 ? (
        <p className="mt-4 text-xs leading-[18px] text-[#A09B8C]">
          No {kind === "pick" ? "picks" : "bans"} with complete draft coverage for this team.
        </p>
      ) : (
        <ol className="mt-4 space-y-3">
          {champions.map((champion) => {
            const name = observationName(champion);
            return (
              <li className="flex min-w-0 items-center gap-2.5" key={champion.champion_id}>
                <ChampionPortrait frame="teal" name={name} />
                <span className="min-w-0 flex-1 truncate text-sm leading-[22px] text-[#F0E6D2]">{name}</span>
                <SegmentedBar champion={champion} group={group} kind={kind} />
              </li>
            );
          })}
        </ol>
      )}
      {unknownLabel && group.unknown_games > 0 ? (
        <p className="mt-4 text-[11px] leading-4 text-[#A09B8C]">
          {group.unknown_games} {group.unknown_games === 1 ? "game" : "games"} {unknownLabel} excluded, not guessed.
        </p>
      ) : null}
    </section>
  );
}

function Message({ children, role }: { children: ReactNode; role?: "status" | "alert" }) {
  return (
    <p
      aria-live={role === "status" ? "polite" : undefined}
      className="rounded-lg border-[0.5px] border-[#785A28] bg-[#010A13] px-4 py-5 text-sm leading-[22px] text-[#A09B8C]"
      role={role}
    >
      {children}
    </p>
  );
}

/** Figma "Picks and bans by situation" section for the focused team. */
export default function SituationBreakdown({
  teamName,
  situations,
  loading,
  error,
  kind,
  onKindChange,
}: {
  teamName: string;
  situations: ScoutingSituations | null;
  loading: boolean;
  error: string | null;
  kind: DraftKind;
  onKindChange: (kind: DraftKind) => void;
}) {
  const champions = situations ? (kind === "pick" ? situations.overall.picks : situations.overall.bans) : [];
  const ready = situations !== null && situations.status !== "unavailable" && situations.status !== "empty";

  return (
    <ReportSection
      badge={situations && ready ? <TierBadge confidence={situations.overall.confidence} /> : null}
      id="scout-situations"
      title="Picks and bans by situation"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedToggle
          label="Situation statistic"
          onChange={onKindChange}
          options={[
            { value: "ban", label: "Bans" },
            { value: "pick", label: "Picks" },
          ]}
          value={kind}
        />
        <p className="max-w-xl text-xs leading-[18px] text-[#A09B8C]">
          {teamName}&apos;s top {kind === "pick" ? "picks" : "bans"} across all GRID games. Bar segments compare each
          situation&apos;s rate; hover a bar for exact counts. Report settings filters do not apply here.
        </p>
      </div>

      <div className="mt-8" aria-busy={loading}>
        {loading ? (
          <>
            <p className="sr-only" role="status">Loading situational breakdowns…</p>
            <div aria-hidden="true" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((item) => (
                <div className="h-[323px] animate-pulse rounded-lg border-[0.5px] border-[#785A28]/50 bg-[#010A13]" key={item} />
              ))}
            </div>
          </>
        ) : error ? (
          <Message role="alert">{error}</Message>
        ) : !situations ? (
          <Message>Choose two different GRID teams in Report settings to load situational breakdowns.</Message>
        ) : situations.status === "unavailable" ? (
          <Message role="status">
            Situational data unavailable. {situations.warnings[situations.warnings.length - 1] ?? "No valid GRID sessions were found."}
          </Message>
        ) : situations.status === "empty" ? (
          <Message role="status">No completed historical games are available for this team.</Message>
        ) : (
          <>
            {situations.status === "partial" ? (
              <p className="mb-3 text-xs leading-[18px] text-[#C89B3C]" role="status">
                Partial GRID coverage: incomplete drafts are excluded from rates, and unknown sides or scores are left out.
              </p>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <BreakdownCard
                champions={champions}
                emptyLabel="No side data is available."
                group={situations.by_side}
                kind={kind}
                title="By side"
                unknownLabel="with an unknown side"
              />
              <BreakdownCard
                champions={champions}
                emptyLabel="No game numbers are recorded for this team."
                group={situations.by_game_number}
                kind={kind}
                title="By game number"
              />
              <BreakdownCard
                champions={champions}
                emptyLabel="No series standings are available."
                group={situations.by_series_standing}
                kind={kind}
                title="By series standing"
                unknownLabel="with an unknown pre-game score"
              />
            </div>
          </>
        )}
      </div>
    </ReportSection>
  );
}
