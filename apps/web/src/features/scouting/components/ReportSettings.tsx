import type { ReactNode } from "react";

import { ChevronDownIcon } from "./ScoutIcons";

/**
 * Collapsible home for the existing team selectors and report filters, which the Figma frame does not show.
 * The fields stay owned by the Scout Report; this component only handles the disclosure chrome.
 */
export default function ReportSettings({
  open,
  onToggle,
  summary,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  summary: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="Report settings"
      className="mb-3 rounded-lg border-[0.8px] border-[#785A28] bg-[#091428]/90"
    >
      <button
        aria-controls="scout-report-settings"
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-left transition-colors hover:bg-[#010A13]/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#C8AA6E] sm:px-5"
        onClick={onToggle}
        type="button"
      >
        <span className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]">
          Report settings
        </span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-3 text-xs leading-[18px] text-[#A09B8C]">
          <span className="min-w-0 truncate">{summary}</span>
          <ChevronDownIcon className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} size={16} />
        </span>
      </button>
      <div className="border-t-[0.8px] border-[#785A28]/60 px-4 pb-4 pt-4 sm:px-5" hidden={!open} id="scout-report-settings">
        {children}
      </div>
    </section>
  );
}
