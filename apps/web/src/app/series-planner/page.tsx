import { Suspense } from "react";

import PlannerBoard from "./PlannerBoard";

type SeriesPlannerPageProps = {
  searchParams: Promise<{ seriesId?: string | string[] }>;
};

async function SeriesPlannerContent({ searchParams }: SeriesPlannerPageProps) {
  const params = await searchParams;
  const rawSeriesId = Array.isArray(params.seriesId) ? params.seriesId[0] : params.seriesId;
  const parsedSeriesId = rawSeriesId ? Number(rawSeriesId) : Number.NaN;
  const initialSeriesId = Number.isSafeInteger(parsedSeriesId) && parsedSeriesId > 0 ? parsedSeriesId : null;

  return <PlannerBoard initialSeriesId={initialSeriesId} />;
}

export default function SeriesPlannerPage({ searchParams }: SeriesPlannerPageProps) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#050d19] p-8 text-slate-300">Loading Series Planner…</main>}>
      <SeriesPlannerContent searchParams={searchParams} />
    </Suspense>
  );
}
