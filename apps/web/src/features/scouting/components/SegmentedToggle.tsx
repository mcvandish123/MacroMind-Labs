export type ToggleOption<T extends string> = { value: T; label: string; title?: string };

/** Figma segmented control: gold active tab, navy inactive tabs, bronze outline. */
export default function SegmentedToggle<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  options: ToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      aria-label={label}
      className="inline-flex max-w-full shrink-0 overflow-hidden rounded-lg border border-[#785A28]"
      role="group"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            aria-pressed={active}
            className={`min-w-0 truncate px-5 py-3 font-display text-sm font-bold leading-5 tracking-[0.4px] transition-colors focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#F0E6D2] disabled:cursor-not-allowed disabled:opacity-50 sm:px-6 ${
              active ? "bg-[#C8AA6E] text-[#010A13]" : "bg-[#091428] text-[#A09B8C] hover:text-[#F0E6D2]"
            }`}
            disabled={disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            title={option.title ?? option.label}
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
