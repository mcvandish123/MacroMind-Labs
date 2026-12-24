import type { ReactNode } from "react";

/** Full-width Figma panel: navy surface, bronze hairline border, gold Cinzel heading and a badge slot. */
export default function ReportSection({
  id,
  title,
  badge,
  children,
}: {
  id: string;
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="min-w-0 rounded-lg border-[0.8px] border-[#785A28] bg-[#091428] px-4 pb-6 pt-5 sm:px-5 sm:pb-7"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2
          className="font-display text-lg font-bold uppercase leading-7 tracking-[0.2px] text-[#C8AA6E] sm:text-xl"
          id={`${id}-title`}
        >
          {title}
        </h2>
        {badge}
      </header>
      <div className="mt-4">{children}</div>
    </section>
  );
}
