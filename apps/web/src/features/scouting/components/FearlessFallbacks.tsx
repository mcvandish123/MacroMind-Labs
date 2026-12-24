import type { FearlessFallbackAnalysis } from "@/services/api";

import ReportSection from "./ReportSection";
import { ArrowNarrowRightIcon, LockIcon } from "./ScoutIcons";
import TierBadge from "./TierBadge";

function SlotTile({ locked = false }: { locked?: boolean }) {
  return (
    <span
      className="flex h-[72px] w-[82px] shrink-0 items-center justify-center p-[2px]"
      style={{
        backgroundImage: locked
          ? "linear-gradient(122.74deg, #F0E6D2 0%, #5B5A56 55%, #F0E6D2 100%)"
          : "linear-gradient(122.74deg, #0AC8B9 0%, #0397AB 55%, #0AC8B9 100%)",
      }}
    >
      <span className="flex h-full w-full items-center justify-center bg-[#091428] text-[#5B5A56]">
        {locked ? <LockIcon size={24} /> : <span className="font-display text-lg font-bold">?</span>}
      </span>
    </span>
  );
}

/**
 * Figma Fearless Fallbacks layout. The backend marks fallbacks as unsupported because GRID does not establish
 * lock scope or availability, so this shows the empty slot structure and the backend message, never champions.
 */
export default function FearlessFallbacks({
  teamName,
  fallback,
  loading,
}: {
  teamName: string;
  fallback: FearlessFallbackAnalysis | null;
  loading: boolean;
}) {
  return (
    <ReportSection badge={<TierBadge label="Unsupported" tone="red" />} id="scout-fearless" title="Fearless fallbacks">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,398px)_minmax(0,1fr)]">
        <div aria-hidden="true" className="min-w-0 rounded-lg border-[0.5px] border-[#785A28] bg-[#010A13] p-[18px]">
          <p className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]">
            If a champion is locked
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 sm:gap-4">
            <SlotTile locked />
            <ArrowNarrowRightIcon className="shrink-0 text-[#C8AA6E]" size={24} />
            <SlotTile />
            <SlotTile />
          </div>
        </div>
        <div className="flex min-w-0 flex-col justify-center rounded-lg border-[0.5px] border-[#785A28] bg-[#010A13] p-[18px]">
          <p className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C7393B]">
            No fallback is inferred for {teamName}
          </p>
          <p aria-live="polite" className="mt-2 text-sm leading-[22px] text-[#F0E6D2]">
            {fallback?.message ?? (loading ? "Loading the Fearless analysis status…" : "Fearless analysis loads with the team report.")}
          </p>
          <p className="mt-2 text-xs leading-[18px] text-[#A09B8C]">
            Recommendations need Fearless lock scope, champion availability and role or player context. Series Planner still applies
            Fearless locks to the live series.
          </p>
        </div>
      </div>
    </ReportSection>
  );
}
