import { useEffect, useRef } from "react";
import { useApp } from "../store";

/** Design-system confirmation dialog replacing native window.confirm() across the IDE. */
export function ConfirmDialog() {
  const dialog = useApp((s) => s.confirmDialog);
  const resolveConfirm = useApp((s) => s.resolveConfirm);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        resolveConfirm(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        resolveConfirm(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, resolveConfirm]);

  if (!dialog) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px] fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      data-testid="confirm-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) resolveConfirm(false);
      }}
    >
      <div className="card w-full max-w-[400px] p-5" style={{ boxShadow: "var(--shadow-lg)" }}>
        <div id="confirm-dialog-title" className="text-[14.5px] font-semibold text-ink" dir="auto">
          {dialog.title}
        </div>
        {dialog.body && (
          <div className="mt-2 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-dim" dir="auto">
            {dialog.body}
          </div>
        )}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" className="btn btn-sm" data-testid="confirm-cancel" onClick={() => resolveConfirm(false)}>
            {dialog.cancel ?? "Cancel"}
          </button>
          <button
            ref={okRef}
            type="button"
            className={`btn btn-sm ${dialog.danger ? "btn-danger" : "btn-primary"}`}
            data-testid="confirm-ok"
            onClick={() => resolveConfirm(true)}
          >
            {dialog.confirm ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
