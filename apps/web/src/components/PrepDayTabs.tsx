import Link from "next/link";

const TABS = [
  { key: "series-setup", label: "Series Setup", href: "/series-setup" },
  { key: "series-planner", label: "Series Planner", href: "/series-planner" },
  { key: "scouting", label: "Scout Report", href: "/scouting" },
] as const;

type PrepDayPage = (typeof TABS)[number]["key"];

/** Prep Day sub-navigation; every link keeps the current series. */
export default function PrepDayTabs({ current, seriesId }: { current: PrepDayPage; seriesId: number | null }) {
  return (
    <nav aria-label="Prep Day" className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {TABS.map((tab) => {
        const href = seriesId !== null ? `${tab.href}?seriesId=${seriesId}` : tab.href;
        return tab.key === current ? (
          <span
            aria-current="page"
            className="font-display text-sm font-bold leading-5 tracking-[0.4px] text-[#C8AA6E]"
            key={tab.key}
          >
            {tab.label}
          </span>
        ) : (
          <Link
            className="font-display text-sm font-bold leading-5 tracking-[0.4px] text-[#A09B8C] transition-colors hover:text-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
            href={href}
            key={tab.key}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}