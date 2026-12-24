import type { ReactNode } from "react";

import type { ChampionObservation, ScoutingConfidenceTier, ScoutingReportResponse } from "@/services/api";

import { observationName, tierLabel, tierTone } from "../report-view-model";
import ChampionPortrait from "./ChampionPortrait";
import TierBadge, { TONE_FILL } from "./TierBadge";

export type ComparisonVariant = "team" | "opponent";

const VARIANTS: Record<ComparisonVariant, { accent: string; fill: string }> = {
  team: { accent: "text-[#0AC8B9]", fill: "bg-[#0AC8B9]" },
  opponent: { accent: "text-[#C8AA6E]", fill: "bg-[#C7393B]" },
};

const LEGEND: { tier: ScoutingConfidenceTier; label: string }[] = [
  { tier: "high", label: "High confidence" },
  { tier: "medium", label: "Medium confidence" },
  { tier: "low", label: "Low confidence" },
];

function percent(value: number): number {
  return Math.round(value * 100);
}

function ObservationRow({ observation, variant }: { observation: ChampionObservation; variant: ComparisonVariant }) {
  const name = observationName(observation);
  const width = Math.min(100, Math.max(0, observation.rate * 100));
  return (
    <li
      className="flex h-[50px] min-w-0 items-center gap-2.5 rounded-lg border-[0.8px] border-[#785A28] bg-[#010A13] px-[5px]"
      title={`${name}: ${percent(observation.rate)}% (95% interval ${percent(observation.rate_low)}–${percent(observation.rate_high)}%) · n=${observation.sample_size}`}
    >
      <ChampionPortrait name={name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm leading-[22px] text-[#F0E6D2]">{name}</p>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="relative h-1 w-20 min-w-8 shrink overflow-hidden bg-[#0A323C]">
            <span className={`absolute inset-y-0 left-0 ${VARIANTS[variant].fill}`} style={{ width: `${width}%` }} />
          </span>
          <span className="whitespace-nowrap text-xs leading-[18px] tabular-nums text-[#A09B8C]">
            {observation.count} of {observation.denominator}
          </span>
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_FILL[tierTone(observation.confidence)]}`}
          />
          <span className="sr-only">
            , {percent(observation.rate)} percent, {tierLabel(observation.confidence)} sample confidence
          </span>
        </div>
      </div>
    </li>
  );
}

function ObservationColumn({
  title,
  observations,
  variant,
}: {
  title: string;
  observations: ChampionObservation[];
  variant: ComparisonVariant;
}) {
  const top = observations.slice(0, 5);
  return (
    <section aria-label={title} className="min-w-0">
      <h3 className={`mb-2 font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] ${VARIANTS[variant].accent}`}>
        {title}
      </h3>
      {top.length === 0 ? (
        <p className="rounded-lg border-[0.8px] border-[#785A28]/60 bg-[#010A13] px-3 py-4 text-xs leading-[18px] text-[#A09B8C]">
          No {title.toLowerCase()} with complete draft coverage in this sample.
        </p>
      ) : (
        <ol className="space-y-2">
          {top.map((observation) => (
            <ObservationRow key={observation.champion_id} observation={observation} variant={variant} />
          ))}
        </ol>
      )}
    </section>
  );
}

function StateMessage({ tone = "muted", role, children }: { tone?: "muted" | "warning" | "error"; role?: "status" | "alert"; children: ReactNode }) {
  const classes = {
    muted: "border-[#785A28]/60 text-[#A09B8C]",
    warning: "border-[#C89B3C]/70 text-[#F0E6D2]",
    error: "border-[#C7393B]/80 text-[#F0E6D2]",
  }[tone];
  return (
    <p aria-live={role === "status" ? "polite" : undefined} className={`rounded-lg border-[0.8px] bg-[#010A13] px-4 py-4 text-sm leading-[22px] ${classes}`} role={role}>
      {children}
    </p>
  );
}

function LoadingRows() {
  return (
    <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 sm:gap-[22px]">
      {[0, 1].map((column) => (
        <div className="space-y-2" key={column}>
          <div className="h-[18px] w-28 animate-pulse rounded bg-[#785A28]/30" />
          {[0, 1, 2, 3, 4].map((row) => (
            <div className="h-[50px] animate-pulse rounded-lg border-[0.8px] border-[#785A28]/40 bg-[#010A13]" key={row} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Figma team comparison card: name, tier badge, top five picks and bans with rate bars, and the legend. */
export default function TeamComparisonCard({
  variant,
  teamName,
  report,
  loading,
  error,
}: {
  variant: ComparisonVariant;
  teamName: string;
  report: ScoutingReportResponse | null;
  loading: boolean;
  error: string | null;
}) {
  const headingId = `scout-${variant}-heading`;
  const tiers = report ? new Set([...report.picks.slice(0, 5), ...report.bans.slice(0, 5)].map((item) => item.confidence)) : new Set();

  return (
    <article
      aria-busy={loading}
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-[#785A28] bg-[#091428] p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            className={`truncate font-display text-xl font-bold uppercase leading-7 tracking-[0.2px] ${VARIANTS[variant].accent}`}
            id={headingId}
            title={teamName}
          >
            {teamName}
          </h2>
          {report && report.status !== "unavailable" ? (
            <p className="text-xs leading-[18px] text-[#A09B8C]">
              {report.samples.pick_denominator} complete drafts analyzed · {report.samples.filter_matched_team_games} matched games
            </p>
          ) : null}
        </div>
        {report && report.status !== "unavailable" ? <TierBadge confidence={report.pick_confidence} /> : null}
      </header>

      {loading ? (
        <>
          <p className="sr-only" role="status">Loading historical scouting data…</p>
          <LoadingRows />
        </>
      ) : error ? (
        <StateMessage role="alert" tone="error">{error}</StateMessage>
      ) : !report ? (
        <StateMessage>Choose two different GRID teams in Report settings to compare historical drafts.</StateMessage>
      ) : report.status === "unavailable" ? (
        <StateMessage role="status" tone="warning">
          Historical data unavailable. {report.warnings[0] ?? "No valid GRID sessions were found for this team."}
        </StateMessage>
      ) : report.status === "empty" ? (
        <StateMessage role="status">No completed historical games are available for this team and filter set.</StateMessage>
      ) : (
        <>
          {report.status === "partial" ? (
            <p className="text-xs leading-[18px] text-[#C89B3C]" role="status">
              Partial GRID coverage: some series, drafts or filter fields are incomplete.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-[22px]">
            <ObservationColumn observations={report.picks} title="Most picked" variant={variant} />
            <ObservationColumn observations={report.bans} title="Most banned" variant={variant} />
          </div>
          <ul aria-label="Confidence legend" className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-[18px] text-[#A09B8C]">
            {[...LEGEND, ...(tiers.has("insufficient_data") ? [{ tier: "insufficient_data" as const, label: "Insufficient data" }] : [])].map((item) => (
              <li className="flex items-center gap-1.5" key={item.tier}>
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${TONE_FILL[tierTone(item.tier)]}`} />
                {item.label}
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}

/** Shared coverage and methodology notes for the two comparison reports. */
export function CoverageNotes({ reports }: { reports: { label: string; report: ScoutingReportResponse | null }[] }) {
  const available = reports.filter((item): item is { label: string; report: ScoutingReportResponse } => item.report !== null);
  if (available.length === 0) return null;
  return (
    <details className="group mt-3 rounded-lg border-[0.8px] border-[#785A28]/70 bg-[#091428]/80 px-4 py-3 sm:px-5">
      <summary className="cursor-pointer font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#A09B8C] hover:text-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]">
        Coverage and methodology
      </summary>
      <div className="mt-3 grid gap-4 text-xs leading-5 text-[#A09B8C] md:grid-cols-2">
        {available.map(({ label, report }) => (
          <div className="space-y-1.5" key={label}>
            <p className="font-bold text-[#F0E6D2]">{label}</p>
            <p>
              Pick denominator: {report.samples.pick_denominator}; ban denominator: {report.samples.ban_denominator}. Counts are distinct team-games, and rates use only complete draft coverage.
            </p>
            <p>
              Coverage: {report.coverage.partial_draft_games} partial drafts, {report.coverage.missing_draft_games} missing drafts, {report.coverage.games_without_dates} games without dates, {report.coverage.games_without_side} games without side, and {report.coverage.games_without_pre_game_score} without a pre-game score.
            </p>
            {report.unsupported_fields.length > 0 ? <p>Unsupported fields: {report.unsupported_fields.join(", ")}.</p> : null}
          </div>
        ))}
      </div>
      <ul className="mt-3 list-disc space-y-1 pl-4 text-xs leading-5 text-[#A09B8C]">
        {available[0].report.methodology.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </details>
  );
}
