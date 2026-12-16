import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as RPointerEvent, ReactNode } from "react";
import { api, meters } from "../store";
import { t } from "../i18n";
import { clamp, dbToNorm, fmtDb, normToDb } from "../units";

/** Holds the dragged value locally so device echoes cannot make the control jitter. */
function useDragValue(external: number, onChange: (v: number) => void) {
  const [local, setLocal] = useState<number | null>(null);
  const release = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(release.current), []);
  const last = useRef({ t: 0, x: 0, y: 0 });
  /** Starts a drag. A second press right after the first one (double click) sets `resetTo`
   *  instead and returns true: the caller must not start a drag then. Done by hand because
   *  the browser's own dblclick is unreliable on elements that capture the pointer. */
  const begin = useCallback((e: { clientX: number; clientY: number }, resetTo?: number) => {
    window.clearTimeout(release.current);
    const now = performance.now(), l = last.current;
    const double = now - l.t < 400 && Math.abs(e.clientX - l.x) < 8 && Math.abs(e.clientY - l.y) < 8;
    last.current = double ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
    if (double && resetTo !== undefined) {
      setLocal(resetTo);
      onChange(resetTo);
      release.current = window.setTimeout(() => setLocal(null), 500);
      return true;
    }
    api.pointer(true);
    return false;
  }, [onChange]);
  const change = useCallback((v: number) => { setLocal(v); onChange(v); }, [onChange]);
  const end = useCallback(() => {
    api.pointer(false);
    release.current = window.setTimeout(() => setLocal(null), 500);
  }, []);
  return { value: local ?? external, dragging: local !== null, begin, change, end };
}

const FADER_TICKS = [10, 5, 0, -5, -10, -20, -30, -50];
// Unlabelled in-between marks: every dB around 0, coarser further down.
const FADER_MINOR = [9, 8, 7, 6, 4, 3, 2, 1, -1, -2, -3, -4, -6, -7, -8, -9, -15, -25, -40, -60];

interface FaderProps {
  value: number; // 0..1 fader position
  onChange: (v: number) => void;
  color?: string;
  meter?: () => number | null | undefined;
  reduction?: () => number | null | undefined;
  disabled?: boolean;
}

export function Fader({ value, onChange, color = "var(--c-main)", meter, reduction, disabled }: FaderProps) {
  const drag = useDragValue(value, onChange);
  const track = useRef<HTMLDivElement>(null);
  const start = useRef({ y: 0, v: 0 });

  const down = (e: RPointerEvent) => {
    if (disabled || drag.begin(e, dbToNorm(0))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { y: e.clientY, v: drag.value };
  };
  const move = (e: RPointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !track.current) return;
    const h = track.current.clientHeight;
    const scale = e.shiftKey ? 0.2 : 1;
    drag.change(clamp(start.current.v - ((e.clientY - start.current.y) / h) * scale, 0, 1));
  };
  const up = (e: RPointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.currentTarget.releasePointerCapture(e.pointerId); drag.end(); }
  };
  const wheel = (e: React.WheelEvent) => { if (!disabled) onChange(clamp(value - Math.sign(e.deltaY) * 0.01, 0, 1)); };

  return (
    <div className={`fader ${disabled ? "is-disabled" : ""} ${drag.dragging ? "is-dragging" : ""}`} style={{ "--accent": color } as CSSProperties}>
      <div className="fader-body">
        <div className="fader-track" ref={track} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
          <div className="fader-slot"><div className="fader-fill" style={{ height: `${drag.value * 100}%` }} /></div>
          <div className="fader-zero" style={{ bottom: `${dbToNorm(0) * 100}%` }} />
          <div className="fader-cap" style={{ bottom: `${drag.value * 100}%` }} />
        </div>
        {meter && <Meter read={meter} reduction={reduction} />}
        <div className="fader-scale">
          {FADER_TICKS.map((db) => (
            <span key={db} style={{ bottom: `${dbToNorm(db) * 100}%` }} className={db === 0 ? "zero" : ""}>{db > 0 ? `+${db}` : db < 0 ? `−${-db}` : "0"}</span>
          ))}
          <span style={{ bottom: 0 }}>−∞</span>
          {FADER_MINOR.map((db) => <i key={db} style={{ bottom: `${dbToNorm(db) * 100}%` }} />)}
        </div>
      </div>
      <div className="fader-readout">{fmtDb(normToDb(drag.value))}<small>dB</small></div>
    </div>
  );
}

/** Level meter painted outside React: reads the shared meter store every frame. */
export function Meter({ read, reduction, horizontal }: { read: () => number | null | undefined; reduction?: () => number | null | undefined; horizontal?: boolean }) {
  const bar = useRef<HTMLDivElement>(null);
  const peak = useRef<HTMLDivElement>(null);
  const gr = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0, shown = 0, hold = 0, holdAt = 0, last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const target = dbToNorm(read() ?? -144);
      shown += (target - shown) * (1 - Math.exp(-dt / (target > shown ? 0.03 : 0.3)));
      if (shown >= hold) { hold = shown; holdAt = now; } else if (now - holdAt > 900) hold = Math.max(shown, hold - dt * 0.4);
      // Reveal a fixed colour scale instead of stretching it: green, yellow and
      // red then always sit at the same dB values next to the printed scale.
      const hidden = ((1 - shown) * 100).toFixed(2);
      if (bar.current) bar.current.style.clipPath = horizontal ? `inset(0 ${hidden}% 0 0)` : `inset(${hidden}% 0 0 0)`;
      if (peak.current) peak.current.style[horizontal ? "left" : "bottom"] = `${(hold * 100).toFixed(2)}%`;
      if (gr.current && reduction) gr.current.style.transform = `scaleY(${clamp(-(reduction() ?? 0) / 3, 0, 1)})`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [read, reduction, horizontal]);
  return (
    <div className={`meter ${horizontal ? "is-h" : ""}`}>
      <div className="meter-bar" ref={bar} />
      <div className="meter-peak" ref={peak} />
      {reduction && <div className="meter-gr" ref={gr} />}
    </div>
  );
}

export const inputMeter = (i: number) => () => meters.inputs[i];
export const inputReduction = (i: number) => () => meters.reduction[i];

interface KnobProps {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  format?: (v: number) => string;
  color?: string;
  defaultValue?: number;
  bipolar?: boolean;
  log?: boolean;
  step?: number;
  disabled?: boolean;
  size?: number;
}

export function Knob({ value, min, max, onChange, label, format, color = "var(--accent, var(--c-main))", defaultValue, bipolar, log, step, disabled, size = 44 }: KnobProps) {
  const toPos = (v: number) => clamp(log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min), 0, 1);
  const fromPos = (p: number) => {
    const v = log ? min * Math.pow(max / min, p) : min + p * (max - min);
    return step ? Math.round(v / step) * step : v;
  };
  const drag = useDragValue(value, onChange);
  const start = useRef({ y: 0, p: 0 });
  const pos = toPos(drag.value);

  const down = (e: RPointerEvent) => {
    if (disabled || drag.begin(e, defaultValue)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { y: e.clientY, p: pos };
  };
  const move = (e: RPointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const p = clamp(start.current.p - (e.clientY - start.current.y) / (e.shiftKey ? 900 : 180), 0, 1);
    drag.change(clamp(fromPos(p), min, max));
  };
  const up = (e: RPointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.currentTarget.releasePointerCapture(e.pointerId); drag.end(); }
  };
  const wheel = (e: React.WheelEvent) => { if (!disabled) onChange(clamp(fromPos(clamp(pos - Math.sign(e.deltaY) * 0.02, 0, 1)), min, max)); };

  const r = 18, sweep = 270, a0 = 135;
  const arc = (from: number, to: number) => {
    const p = (a: number) => { const t = ((a0 + a * sweep) * Math.PI) / 180; return `${24 + r * Math.cos(t)} ${24 + r * Math.sin(t)}`; };
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    return `M ${p(lo)} A ${r} ${r} 0 ${(hi - lo) * sweep > 180 ? 1 : 0} 1 ${p(hi)}`;
  };
  const angle = a0 + pos * sweep;
  return (
    <div className={`knob ${disabled ? "is-disabled" : ""} ${drag.dragging ? "is-dragging" : ""}`} style={{ "--accent": color } as CSSProperties}
      title={t("{0} — drag, Shift = fine, double-click = default", label)}>
      <svg viewBox="0 0 48 48" width={size} height={size} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
        <path className="knob-rail" d={arc(0, 1)} />
        {Math.abs(pos - (bipolar ? 0.5 : 0)) > 0.004 && <path className="knob-value" d={arc(bipolar ? 0.5 : 0, pos)} />}
        <circle className="knob-body" cx="24" cy="24" r="12.5" />
        <line className="knob-tick" x1="24" y1="24" x2="24" y2="13.5" transform={`rotate(${angle + 90} 24 24)`} />
      </svg>
      <div className="knob-value-text">{format ? format(drag.value) : drag.value.toFixed(1)}</div>
      <div className="knob-label">{label}</div>
    </div>
  );
}

export function Toggle({ on, onChange, children, color, disabled, title, className = "", pending }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; color?: string; disabled?: boolean; title?: string; className?: string; pending?: boolean }) {
  return (
    <button type="button" className={`toggle ${on ? "is-on" : ""} ${pending ? "is-pending" : ""} ${className}`} style={color ? ({ "--accent": color } as CSSProperties) : undefined}
      disabled={disabled} title={title} aria-pressed={on} onClick={() => onChange(!on)}>
      {children}
    </button>
  );
}

/** Small horizontal level slider (sends). */
export function Slider({ value, onChange, color, label, format, disabled }: { value: number; onChange: (v: number) => void; color: string; label: string; format: (v: number) => string; disabled?: boolean }) {
  const drag = useDragValue(value, onChange);
  const ref = useRef<HTMLDivElement>(null);
  const set = (e: RPointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    drag.change(clamp((e.clientX - box.left) / box.width, 0, 1));
  };
  return (
    <div className={`slider ${disabled ? "is-disabled" : ""} ${drag.dragging ? "is-dragging" : ""}`} style={{ "--accent": color } as CSSProperties}>
      <span className="slider-label">{label}</span>
      <div className="slider-track" ref={ref}
        onPointerDown={(e) => { if (disabled || drag.begin(e, dbToNorm(0))) return; e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
        onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.currentTarget.releasePointerCapture(e.pointerId); drag.end(); } }}
        onWheel={(e) => !disabled && onChange(clamp(value - Math.sign(e.deltaY) * 0.02, 0, 1))}>
        <div className="slider-fill" style={{ width: `${drag.value * 100}%` }} />
        <div className="slider-thumb" style={{ left: `${drag.value * 100}%` }} />
      </div>
      <span className="slider-value">{format(drag.value)}</span>
    </div>
  );
}

/** Vertical bipolar slider (EQ band): fills from the centre line towards the value. */
export function VSlider({ value, min, max, onChange, color, disabled, defaultValue = 0, label, format }: { value: number; min: number; max: number; onChange: (v: number) => void; color: string; disabled?: boolean; defaultValue?: number; label?: string; format?: (v: number) => string }) {
  const drag = useDragValue(value, onChange);
  const ref = useRef<HTMLDivElement>(null);
  const pos = clamp((drag.value - min) / (max - min), 0, 1);
  const zero = clamp((0 - min) / (max - min), 0, 1);
  const set = (e: RPointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const p = clamp(1 - (e.clientY - box.top) / box.height, 0, 1);
    drag.change(Math.round((min + p * (max - min)) * 2) / 2);
  };
  return (
    <div className={`vslider ${disabled ? "is-disabled" : ""} ${drag.dragging ? "is-dragging" : ""}`} style={{ "--accent": color } as CSSProperties}>
      {format && <span className="vslider-value">{format(drag.value)}</span>}
      <div className="vslider-track" ref={ref}
        onPointerDown={(e) => { if (disabled || drag.begin(e, defaultValue)) return; e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
        onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.currentTarget.releasePointerCapture(e.pointerId); drag.end(); } }}
        onWheel={(e) => !disabled && onChange(clamp(value - Math.sign(e.deltaY) * 0.5, min, max))}>
        <div className="vslider-zero" style={{ bottom: `${zero * 100}%` }} />
        <div className="vslider-fill" style={{ bottom: `${Math.min(pos, zero) * 100}%`, height: `${Math.abs(pos - zero) * 100}%` }} />
        <div className="vslider-thumb" style={{ bottom: `${pos * 100}%` }} />
      </div>
      {label && <span className="vslider-label">{label}</span>}
    </div>
  );
}
