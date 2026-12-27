import { SECONDARY_BUTTON } from "./styles";

/** A failed request, with a button to try again. */
export default function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-rose-400/40 bg-rose-950/30 px-3 py-3 text-sm text-rose-100" role="alert">
      <p>{message}</p>
      <button className={SECONDARY_BUTTON} onClick={onRetry} type="button">
        Try again
      </button>
    </div>
  );
}
