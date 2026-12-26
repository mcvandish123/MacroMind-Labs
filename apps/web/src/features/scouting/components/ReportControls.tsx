import Link from "next/link";
import type { Ref } from "react";

import SegmentedToggle from "./SegmentedToggle";
import { ArrowNarrowRightIcon, MessageIcon } from "./ScoutIcons";

export type FocusTeam = "primary" | "opponent";

/** Figma controls row: scouted-team toggle, data scope label, planner CTA and Game Summaries toggle. */
export default function ReportControls({
  focusTeam,
  onFocusTeamChange,
  primaryLabel,
  showingLabel,
  teamsReady,
  plannerHref,
  summariesOpen,
  summariesPanelId,
  summariesButtonRef,
  onToggleSummaries,
}: {
  focusTeam: FocusTeam;
  onFocusTeamChange: (team: FocusTeam) => void;
  primaryLabel: string;
  showingLabel: string;
  teamsReady: boolean;
  plannerHref: string;
  summariesOpen: boolean;
  summariesPanelId: string;
  summariesButtonRef: Ref<HTMLButtonElement>;
  onToggleSummaries: () => void;
}) {
  return (
    <section aria-label="Report controls" className="flex flex-wrap items-center gap-x-5 gap-y-3 py-3 lg:pb-6">
      <SegmentedToggle
        disabled={!teamsReady}
        label="Team shown in the situation, Fearless and recent-change sections"
        onChange={onFocusTeamChange}
        options={[
          { value: "primary", label: primaryLabel },
          { value: "opponent", label: "Opponent" },
        ]}
        value={focusTeam}
      />
      <p
        aria-live="polite"
        className="min-w-0 flex-1 basis-40 truncate font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]"
      >
        {showingLabel}
      </p>
      <div className="flex w-full items-center gap-5 sm:w-auto">
        <Link
          className="inline-flex h-14 min-w-0 flex-1 items-center justify-between gap-4 rounded bg-[#C8AA6E] px-6 font-display text-sm font-bold leading-5 tracking-[0.4px] text-[#010A13] transition-colors hover:bg-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F0E6D2] sm:w-[280px] sm:flex-none"
          href={plannerHref}
        >
          <span className="truncate">Go to Series Planner</span>
          <ArrowNarrowRightIcon size={20} />
        </Link>
        <button
          aria-controls={summariesPanelId}
          aria-expanded={summariesOpen}
          aria-label={summariesOpen ? "Close game summaries" : "Open game summaries"}
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center border text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] ${
            summariesOpen
              ? "border-[#C8AA6E] bg-[#785A28]"
              : "border-[#785A28] bg-[#091428] hover:border-[#C8AA6E]"
          }`}
          onClick={onToggleSummaries}
          ref={summariesButtonRef}
          title="Game summaries"
          type="button"
        >
          <MessageIcon size={24} />
        </button>
      </div>
    </section>
  );
}
