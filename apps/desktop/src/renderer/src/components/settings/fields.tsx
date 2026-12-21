import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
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

/**
 * Number field with an optional unit. The unit sits *inside* the control on the
 * leading (left) side — standard compound-field pattern (Stripe / Ant Design addonBefore) —
 * so right-aligned settings columns keep a clean shared right edge.
 */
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
  if (!suffix) {
    return (
      <input className="input input--compact mono text-right" style={{ width }} value={t} step={step} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    );
  }
  return (
    <span className="settings-num" style={{ width: Math.max(width + 52, 108) }}>
      <span className="settings-num__unit">{suffix}</span>
      <input className="settings-num__input mono" value={t} step={step} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </span>
  );
}

export function Ratio({ value, onChange, min = 0, max = 1 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <span className="flex items-center gap-3">
      <input type="range" min={min} max={max} step={0.01} value={v} className="settings-range" onChange={(e) => setV(Number(e.target.value))} onMouseUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
      <span className="settings-num settings-num--readout" style={{ width: 72 }}>
        <span className="settings-num__unit">%</span>
        <span className="settings-num__input mono">{Math.round(v * 100)}</span>
      </span>
    </span>
  );
}

/** Fixed menu rect so Settings scroll containers do not clip the popup. Matches trigger width. */
export function menuFixedStyle(anchor: DOMRect, opts?: { minWidth?: number; maxWidth?: number }): CSSProperties {
  const gap = 4;
  const minWidth = opts?.minWidth ?? 160;
  const maxWidth = opts?.maxWidth ?? 420;
  const maxH = Math.min(280, Math.floor(window.innerHeight * 0.5));
  const spaceBelow = window.innerHeight - anchor.bottom - gap;
  const openUp = spaceBelow < Math.min(160, maxH) && anchor.top > spaceBelow;
  // Explicit px min/max — CSS `min-width: 100%` on position:fixed resolves against the viewport
  // and (when larger than max-width) forces the panel to full-window width.
  const width = Math.min(Math.max(Math.round(anchor.width), minWidth), Math.min(maxWidth, window.innerWidth - 24));
  const left = Math.min(Math.max(8, Math.round(anchor.left)), window.innerWidth - width - 8);
  const box: CSSProperties = {
    position: "fixed",
    left,
    width,
    minWidth: width,
    maxWidth: width,
    boxSizing: "border-box",
    overflowX: "hidden",
  };
  if (openUp) {
    return {
      ...box,
      bottom: window.innerHeight - anchor.top + gap,
      maxHeight: Math.min(maxH, anchor.top - 8),
    };
  }
  return {
    ...box,
    top: anchor.bottom + gap,
    maxHeight: Math.min(maxH, Math.max(120, spaceBelow - 8)),
  };
}

/**
 * Positions a dropdown from the trigger rect *before* paint.
 * Computing in useEffect was too late: the first frame laid the menu out in normal
 * flow (inflating the anchor), then fixed `top` to that inflated bottom → a large gap.
 */
export function useAnchoredMenu(root: RefObject<HTMLElement | null>, open: boolean, setOpen: (v: boolean) => void, opts?: { minWidth?: number; maxWidth?: number }) {
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ position: "fixed", visibility: "hidden" });

  const place = () => {
    const el = root.current;
    if (!el) return;
    // Measure the trigger shell only — ignore an in-flow menu sibling if present.
    const trigger = (el.querySelector(".settings-select__trigger, .settings-combobox") as HTMLElement | null) ?? el;
    setMenuStyle(menuFixedStyle(trigger.getBoundingClientRect(), opts));
  };

  const openMenu = () => {
    place();
    setOpen(true);
  };

  const toggleMenu = () => {
    if (open) setOpen(false);
    else openMenu();
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
  }, [open]);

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
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, root, setOpen]);

  return { menuStyle, openMenu, toggleMenu, place };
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
  const { menuStyle, toggleMenu } = useAnchoredMenu(root, open, setOpen);
  const listId = useId();
  const label = options.find(([v]) => v === value)?.[1] ?? value;

  return (
    <div className="settings-select" ref={root} style={{ width, maxWidth: "100%" }}>
      <button
        type="button"
        className="settings-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={toggleMenu}
      >
        <span className="settings-select__value">{label}</span>
        <IChevron size={14} className={`settings-select__chevron${open ? " settings-select__chevron--open" : ""}`} />
      </button>
      {open && (
        <ul id={listId} role="listbox" className="settings-select__menu" style={menuStyle} aria-activedescendant={`${listId}-${value}`}>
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
                  <span className="settings-select__check" aria-hidden>
                    {selected ? <ICheck size={14} /> : null}
                  </span>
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

/** Compact search field for long settings lists (models, providers, …). */
export function ListFilter({ value, onChange, placeholder = "Search…", count }: { value: string; onChange: (v: string) => void; placeholder?: string; count?: number }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <input
        className="input flex-1"
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        data-testid="list-filter"
      />
      {count !== undefined && <span className="shrink-0 text-[11px] text-faint">{count}</span>}
    </div>
  );
}

export function matchQuery(q: string, ...parts: Array<string | null | undefined>): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return parts.some((p) => (p ?? "").toLowerCase().includes(needle));
}
