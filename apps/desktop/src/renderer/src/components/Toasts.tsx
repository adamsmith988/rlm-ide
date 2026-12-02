import { useApp } from "../store";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismissToast = useApp((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-10 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2.5">
      {toasts.slice(-4).map((t) => (
        <div
          key={t.id}
          role="status"
          className="selectable pointer-events-auto flex max-w-[560px] items-start gap-2 rounded-[18px] px-4 py-2 text-[12.5px] leading-[1.4] fade-in"
          style={{ background: t.tone === "error" ? "var(--err)" : "var(--accent)", color: t.tone === "error" ? "#fff" : "var(--accent-ink)", boxShadow: "var(--shadow-lg)" }}
        >
          <span className="min-w-0 flex-1">{t.text}</span>
          {t.sticky || t.tone === "error" ? (
            <button
              type="button"
              className="shrink-0 rounded-md px-1.5 text-[11px] font-medium opacity-90 hover:opacity-100"
              aria-label="Dismiss"
              onClick={() => dismissToast(t.id)}
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
