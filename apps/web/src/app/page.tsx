import Link from "next/link";

import NavBar from "@/components/NavBar";

import ApiStatus from "./ApiStatus";

export default function Home() {
  return (
    <>
      <NavBar current="home" />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-16 font-sans">
        <h1 className="text-3xl font-semibold">MacroMind-Labs</h1>
        <ApiStatus />
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            className="rounded-md border border-amber-600 px-5 py-2 text-sm font-semibold text-amber-800 transition hover:border-amber-500 hover:bg-amber-50"
            href="/series-setup"
          >
            Open Series Setup
          </Link>
          <Link
            className="rounded-md border border-teal-700 px-5 py-2 text-sm font-semibold text-teal-800 transition hover:border-teal-500 hover:bg-teal-50"
            href="/series-planner"
          >
            Open Series Planner
          </Link>
        </div>
      </main>
    </>
  );
}
