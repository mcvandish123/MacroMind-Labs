import type { ScoutingConfidenceTier } from "@/services/api";

function confidenceLabel(tier: ScoutingConfidenceTier): string {
  switch (tier) {
    case "high":
      return "High sample";
    case "medium":
      return "Medium sample";
    case "low":
      return "Low sample";
    default:
      return "Insufficient data";
  }
}

function confidenceClasses(tier: ScoutingConfidenceTier): string {
  switch (tier) {
    case "high":
      return "border-emerald-400/50 bg-emerald-400/10 text-emerald-200";
    case "medium":
      return "border-sky-400/50 bg-sky-400/10 text-sky-200";
    case "low":
      return "border-amber-300/50 bg-amber-300/10 text-amber-100";
    default:
      return "border-slate-500/60 bg-slate-700/40 text-slate-200";
  }
}

export default function ConfidenceBadge({
  tier,
  sampleSize,
}: {
  tier: ScoutingConfidenceTier;
  sampleSize: number;
}) {
  const label = confidenceLabel(tier);
  return (
    <span
      aria-label={`${label} based on ${sampleSize} eligible games; this is not a probability`}
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${confidenceClasses(tier)}`}
      title={`Sample-size tier, not calibrated statistical certainty. n=${sampleSize}`}
    >
      {label} · n={sampleSize}
    </span>
  );
}