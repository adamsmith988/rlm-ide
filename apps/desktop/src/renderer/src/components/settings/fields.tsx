import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ICheck, IChevron } from "../../ui/icons";

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <h3 className="heading settings-section__title">{title}</h3>
      {hint && <p className="settings-section__hint">{hint}</p>}
      <div className="settings-section__body">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="settings-row">
      <div className="settings-row__label">
        <label className="settings-row__title" id={id}>
          {label}
        </label>
        {hint && <div className="settings-row__hint">{hint}</div>}
      </div>
      <div className="settings-row__control" aria-labelledby={id}>
        {children}
      </div>
    </div>
  );
}

/** Design-system Toggle: track --ctl-20 × 36, knob 16 (SZ / §9 Toggle). */
export function Toggle({ value, onChange, labelledBy }: { value: boolean; onChange: (v: boolean) => void; labelledBy?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-labelledby={labelledBy}
      className={`settings-toggle${value ? " settings-toggle--on" : ""}`}
      onClick={() => onChange(!value)}
    >
      <span className="settings-toggle__knob" />
    </button>
  );
}

/** Number input that commits on blur/Enter so typing doesn't spam settings writes. */
export function Num({ value, onChange, min, max, step = 1, width = 96, suffix }: { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; width?: number; suffix?: string }) {
  const [t, setT] = useState(value === null ? "" : String(value));
  useEffect(() => setT(value === null ? "" : String(value)), [value]);
  const commit = () => {
    if (t.trim() === "") return onChange(null);
    let n = Number(t);
    if (!Number.isFinite(n)) return setT(value === null ? "" : String(value));
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    if (n !== value) onChange(n);
    else setT(String(n));
  };
  return (
    <span className="flex items-center gap-1.5">
      <input className="input input--compact mono text-right" style={{ width }} value={t} step={step} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      {suffix && <span className="text-[11px] text-faint">{suffix}</span>}
    </span>
  );
}

export function Ratio({ value, onChange, min = 0, max = 1 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <span className="flex items-center gap-3">
      <input type="range" min={min} max={max} step={0.01} value={v} className="settings-range" onChange={(e) => setV(Number(e.target.value))} onMouseUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
      <span className="mono w-[42px] text-right text-[12px]">{Math.round(v * 100)}%</span>
    </span>
  );
}

/**
 * Themed select (Menu look from DESIGN_SYSTEM §9). Native OS popups are not used —
 * the open list matches surface / elevation / inverted selection of the shell.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  width = 180,
  "aria-label": ariaLabel,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
  width?: number;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const label = options.find(([v]) => v === value)?.[1] ?? value;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="settings-select" ref={root} style={{ width, maxWidth: "100%" }}>
      <button
        type="button"
        className="settings-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="settings-select__value">{label}</span>
        <IChevron size={14} className={`settings-select__chevron${open ? " settings-select__chevron--open" : ""}`} />
      </button>
      {open && (
        <ul id={listId} role="listbox" className="settings-select__menu" aria-activedescendant={`${listId}-${value}`}>
          {options.map(([v, l]) => {
            const selected = v === value;
            return (
              <li key={v} role="option" id={`${listId}-${v}`} aria-selected={selected}>
                <button
                  type="button"
                  className={`settings-select__option${selected ? " settings-select__option--on" : ""}`}
                  onClick={() => {
                    onChange(v);
                    setOpen(false);
                  }}
                >
                  <span className="settings-select__option-label">{l}</span>
                  {selected && <ICheck size={14} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Compact segmented control for 2–5 short options (DESIGN_SYSTEM SegmentedControl). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  testIdPrefix,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
  testIdPrefix?: string;
}) {
  return (
    <div className="seg" role="radiogroup">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={value === v ? "on" : ""}
          data-testid={testIdPrefix ? `${testIdPrefix}-${v}` : undefined}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Text({ value, onChange, placeholder, width = 260, mono, type }: { value: string; onChange: (v: string) => void; placeholder?: string; width?: number; mono?: boolean; type?: string }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  return (
    <input
      className={`input input--compact ${mono ? "mono" : ""}`}
      style={{ width, maxWidth: "100%" }}
      type={type}
      value={t}
      placeholder={placeholder}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => t !== value && onChange(t)}
      onKeyDown={(e) => e.key === "Enter" && t !== value && onChange(t)}
    />
  );
}

export function Lines({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [t, setT] = useState(value.join("\n"));
  useEffect(() => setT(value.join("\n")), [value]);
  return (
    <textarea
      className="input mono settings-lines"
      value={t}
      placeholder={placeholder}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => onChange(t.split("\n").map((l) => l.trim()).filter(Boolean))}
    />
  );
}

export function Bytes({ n }: { n: number }) {
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) (v /= 1024), i++;
  return <>{`${v.toFixed(i >= 2 ? 1 : 0)} ${u[i]}`}</>;
}
