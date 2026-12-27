import Image from "next/image";
import Link from "next/link";

export type NavPage = "home" | "series-setup" | "series-planner" | "scouting" | "practice" | "prep-day";

export type NavLinkItem = { page: NavPage; label: string; href: string };

const NAV_LINKS: NavLinkItem[] = [
  { page: "home", label: "Home", href: "/" },
  { page: "prep-day", label: "Prep Day", href: "/series-setup" },
  { page: "practice", label: "AI Rival Coach", href: "/practice" },
];

/** Shared MacroMind header: brand logo and primary navigation. */
export default function NavBar({
  current,
  seriesId,
  hrefs = {},
  links = NAV_LINKS,
}: {
  current?: NavPage;
  /** Adds the current series ID to the Prep Day link. */
  seriesId?: number | null;
  /** Per-page link overrides for the shared navigation links. */
  hrefs?: Partial<Record<NavPage, string>>;
  /** Optional link set for pages with their own navigation design; defaults to the shared navigation links. */
  links?: NavLinkItem[];
}) {
  return (
    <header className="border-b border-[#785A28]/55 bg-[#071120]/95">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <Link aria-label="MacroMind home" className="shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300" href="/">
          {/* The artwork has empty space on the right; show only the logo and wordmark. */}
          <span className="relative block h-10 w-[214px] overflow-hidden sm:h-12 sm:w-[258px]">
            <Image
              alt="MacroMind"
              className="max-w-none object-contain object-left"
              height={60}
              priority
              src="/assets/brand/macromind-header.png"
              style={{ height: "100%", width: "auto" }}
              width={573}
            />
          </span>
        </Link>
        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {links.map(({ page, label, href }) =>
            page === current ? (
              <span aria-current="page" className="border-b border-amber-300 py-1 font-semibold text-amber-200" key={page}>
                {label}
              </span>
            ) : (
              <Link
                className="py-1 text-slate-300 transition hover:text-white focus-visible:outline-2 focus-visible:outline-amber-300"
                href={hrefs[page] ?? (page === "prep-day" && seriesId != null ? `${href}?seriesId=${seriesId}` : href)}
                key={page}
              >
                {label}
              </Link>
            ),
          )}
        </nav>
      </div>
    </header>
  );
}
