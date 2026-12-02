import ApiStatus from "./ApiStatus";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-16 font-sans">
      <h1 className="text-3xl font-semibold">MacroMind-Labs</h1>
      <ApiStatus />
    </main>
  );
}
