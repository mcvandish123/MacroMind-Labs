// Shared Series Setup styles, matching the Scout Report and Series Planner palette:
// gold #C8AA6E, bronze #785A28, navy #091428 / #010A13, cream #F0E6D2, muted #A09B8C, teal #0AC8B9.

export const PANEL = "rounded-md border border-[#785A28] bg-[#091428] shadow-xl shadow-black/20";
export const INSET = "rounded-md border border-[#785A28]/60 bg-[#010A13]";
export const HEADING = "font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C8AA6E]";
export const LABEL = "text-[11px] font-bold text-[#A09B8C]";
export const MUTED = "text-[#A09B8C]";
export const FIELD =
  "w-full rounded-md border border-[#785A28] bg-[#010A13] px-3 py-2 text-sm text-[#F0E6D2] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] focus:ring-2 focus:ring-[#C8AA6E]/30 disabled:opacity-50";
export const FIELD_SM =
  "rounded-md border border-[#785A28] bg-[#010A13] px-2 py-1 text-xs text-[#F0E6D2] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] disabled:opacity-50";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]";
export const BUTTON_GOLD = `rounded-sm bg-[#C8AA6E] px-5 py-2.5 font-display text-xs font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-[#F0E6D2] disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
export const BUTTON_TEAL = `rounded-sm bg-[#0AC8B9] px-5 py-2.5 font-display text-xs font-bold uppercase tracking-wider text-[#04202a] transition hover:bg-[#5ee3d8] disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
export const BUTTON_OUTLINE = `rounded-sm border border-[#785A28] bg-[#010A13] px-3 py-1.5 text-xs font-semibold text-[#F0E6D2] transition hover:border-[#C8AA6E] disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
export const BUTTON_DANGER = `rounded-sm border border-rose-400/50 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
export const LINK = "text-[#C8AA6E] underline-offset-4 hover:text-[#F0E6D2] hover:underline disabled:opacity-40";

/** Small toggle chip; pass `on` for the selected state. */
export function chip(on: boolean): string {
  return `rounded-sm border px-2.5 py-1 text-[11px] font-semibold transition ${FOCUS} ${
    on ? "border-[#C8AA6E] bg-[#785A28]/40 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#A09B8C] hover:border-[#C8AA6E] hover:text-[#F0E6D2]"
  }`;
}
