import type { RecentChanges } from "@/services/api";

import {
  classifyRecentChanges,
  describeRecentChange,
  RECENT_CHANGE_CLASSES,
  type RecentChangeClass,
} from "../report-view-model";
import ReportSection from "./ReportSection";
import TierBadge from "./TierBadge";

const CLASS_LABELS: Record<RecentChangeClass, string> = { new: "New", shift: "Shift", dropped: "Dropped" };

const EMPTY_TEXT: Record<RecentChangeClass, string> = {
  new: "No champion appeared for the first time in the recent period.",
  shift: "No pick or ban rate changed for a champion seen in both periods.",
  dropped: "No champion from the previous period disappeared.",
};

function Message({ children, role }: { children: string; role?: "status" | "alert" }) {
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

function shortDate(value: string | null): string {
  return value ? value.slice(0, 10) : "—";
}

/** Figma Recent Changes cards, classified from the backend's latest-vs-previous comparison. */
export default function RecentChangesSection({
  teamName,
  recentChanges,
  loading,
  error,
}: {
  teamName: string;
  recentChanges: RecentChanges | null;
  loading: boolean;
  error: string | null;
}) {
  const badge = recentChanges && recentChanges.recent_games > 0
    ? <TierBadge label={`Last ${recentChanges.recent_games} games`} tone="gold" />
    : null;

  let body;
  if (loading) {
    body = (
      <>
        <p className="sr-only" role="status">Loading recent changes…</p>
        <div aria-hidden="true" className="grid gap-4 md:grid-cols-3 md:gap-[22px]">
          {RECENT_CHANGE_CLASSES.map((item) => (
            <div className="h-[119px] animate-pulse rounded-lg border-[0.5px] border-[#785A28]/50 bg-[#010A13]" key={item} />
          ))}
        </div>
      </>
    );
  } else if (error) {
    body = <Message role="alert">{error}</Message>;
  } else if (!recentChanges) {
    body = <Message>Choose two different GRID teams in Report settings to compare recent games.</Message>;
  } else if (recentChanges.status !== "available") {
    body = (
      <Message role="status">
        {`${recentChanges.message ?? "Recent comparisons are unavailable."} Both periods need at least five dated games before changes are shown.`}
      </Message>
    );
  } else {
    const classes = classifyRecentChanges(recentChanges.items);
    body = (
      <>
        <ul className="grid gap-4 md:grid-cols-3 md:gap-[22px]">
          {RECENT_CHANGE_CLASSES.map((changeClass) => {
            const change = classes[changeClass];
            const text = change ? describeRecentChange(changeClass, change) : null;
            return (
              <li
                className="flex min-w-0 flex-col gap-2.5 rounded-lg border-[0.5px] border-[#785A28] bg-[#010A13] p-5"
                key={changeClass}
              >
                <p className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]">
                  {CLASS_LABELS[changeClass]}
                  {change ? <span className="sr-only"> {change.kind}</span> : null}
                </p>
                {text ? (
                  <>
                    <p className="truncate font-display text-xl font-bold uppercase leading-7 tracking-[0.2px] text-[#F0E6D2]" title={text.title}>
                      {text.title}
                    </p>
                    <p className="text-xs leading-[18px] text-[#F0E6D2]">{text.description}</p>
                  </>
                ) : (
                  <p className="text-xs leading-[18px] text-[#A09B8C]">{EMPTY_TEXT[changeClass]}</p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-[11px] leading-4 text-[#A09B8C]">
          {teamName}: latest {recentChanges.recent_games} dated games ({shortDate(recentChanges.recent_start)} to {shortDate(recentChanges.recent_end)}) vs
          the previous {recentChanges.previous_games}. Uses the Report settings filters; each card shows the largest rate change in its class.
        </p>
      </>
    );
  }

  return (
    <ReportSection badge={badge} id="scout-recent" title="Recent changes">
      {body}
    </ReportSection>
  );
}
