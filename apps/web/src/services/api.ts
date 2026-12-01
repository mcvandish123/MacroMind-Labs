const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type Series = {
  id: number;
  blue_team: string;
  red_team: string;
  best_of: 3 | 5;
  fearless: boolean;
};

export type SeriesCreate = Omit<Series, "id" | "fearless"> & { fearless?: boolean };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  createSeries: (body: SeriesCreate) =>
    request<Series>("/series", { method: "POST", body: JSON.stringify(body) }),
  getSeries: (id: number) => request<Series>(`/series/${id}`),
};
