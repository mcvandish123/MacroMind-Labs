import { Suspense } from "react";

import SeriesSetupBoard from "./SeriesSetupBoard";

type SeriesSetupPageProps = {
  searchParams: Promise<{ seriesId?: string | string[] }>;
};

async function SeriesSetupContent({ searchParams }: SeriesSetupPageProps) {
  const params = await searchParams;
  const rawSeriesId = Array.isArray(params.seriesId) ? params.seriesId[0] : params.seriesId;
  const parsedSeriesId = rawSeriesId ? Number(rawSeriesId) : Number.NaN;
  const initialSeriesId = Number.isSafeInteger(parsedSeriesId) && parsedSeriesId > 0 ? parsedSeriesId : null;

  return <SeriesSetupBoard initialSeriesId={initialSeriesId} />;
}

export default function SeriesSetupPage({ searchParams }: SeriesSetupPageProps) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#050d19] p-8 text-slate-300">Loading Series Setup…</main>}>
      <SeriesSetupContent searchParams={searchParams} />
    </Suspense>
  );
}
