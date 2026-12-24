import { useId, type ReactNode } from "react";

/** Gold-bordered box used for every section of the AI Rival Coach page. */
export default function Panel({
  title,
  aside,
  className = "",
  children,
}: {
  title: string;
  /** Short label shown on the right of the title. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className={`min-w-0 rounded-md border border-[#c8aa6e]/70 bg-[#091428]/85 p-4 sm:p-5 ${className}`}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-lg font-bold text-[#e7d5aa]" id={titleId}>
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
