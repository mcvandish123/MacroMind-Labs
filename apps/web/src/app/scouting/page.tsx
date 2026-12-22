import { Suspense } from "react";

import ScoutReport from "@/features/scouting/ScoutReport";

type ScoutingPageProps = {
  searchParams: Promise<{ seriesId?: string | string[] }>;
};

async function ScoutingContent({ searchParams }: ScoutingPageProps) {
  const params = await searchParams;
  const rawSeriesId = Array.isArray(params.seriesId) ? params.seriesId[0] : params.seriesId;
  const parsedSeriesId = rawSeriesId ? Number(rawSeriesId) : Number.NaN;
  const isValidSeriesId = Number.isSafeInteger(parsedSeriesId) && parsedSeriesId > 0;
  const initialSeriesId = isValidSeriesId ? parsedSeriesId : null;
  const invalidSeriesId = params.seriesId !== undefined && !isValidSeriesId;

  return <ScoutReport initialSeriesId={initialSeriesId} invalidSeriesId={invalidSeriesId} />;
}

export default function ScoutingPage({ searchParams }: ScoutingPageProps) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#050d19] p-8 text-slate-300">Loading Scout Report…</main>}>
      <ScoutingContent searchParams={searchParams} />
    </Suspense>
  );
}