import type { ScoutingConfidence } from "@/services/api";

import { confidenceBadgeText, tierTone, type Tone } from "../report-view-model";

export const TONE_TEXT: Record<Tone, string> = {
  teal: "border-[#0AC8B9] text-[#0AC8B9]",
  gold: "border-[#C89B3C] text-[#C89B3C]",
  red: "border-[#C7393B] text-[#C7393B]",
  slate: "border-[#5B5A56] text-[#A09B8C]",
};

export const TONE_FILL: Record<Tone, string> = {
  teal: "bg-[#0AC8B9]",
  gold: "bg-[#C89B3C]",
  red: "bg-[#C7393B]",
  slate: "bg-[#5B5A56]",
};

/** Compact Figma pill, e.g. "HIGH · 12 GAMES"; tone defaults to the confidence tier colour. */
export default function TierBadge({
  confidence,
  label,
  tone,
  size = "md",
}: {
  confidence?: Pick<ScoutingConfidence, "tier" | "sample_size">;
  label?: string;
  tone?: Tone;
  size?: "sm" | "md";
}) {
  const text = label ?? (confidence ? confidenceBadgeText(confidence) : "");
  const resolvedTone = tone ?? (confidence ? tierTone(confidence.tier) : "slate");
  return (
    <span
      aria-label={
        confidence
          ? `${text}. Sample-size tier from ${confidence.sample_size} eligible games, not a probability.`
          : undefined
      }
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-[10px] border bg-[#010A13] uppercase ${
        size === "sm" ? "h-[22px] px-1.5 text-[10px] leading-4" : "h-[30px] px-2 text-xs leading-[18px]"
      } ${TONE_TEXT[resolvedTone]}`}
      title={confidence ? "Sample-size tier, not calibrated statistical certainty." : undefined}
    >
      {text}
    </span>
  );
}
