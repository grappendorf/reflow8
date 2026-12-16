import { useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { api } from "../store";
import { t } from "../i18n";
import { clamp, eqResponse, fmtDb, fmtHz, geqCurve, geqX, type Band } from "../units";

const RANGE = 18;
const FREQS = Array.from({ length: 160 }, (_, i) => 20 * Math.pow(1000, i / 159));
const GRID_F = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const GRID_DB = [12, 6, 0, -6, -12];
const xp = (f: number) => (Math.log10(clamp(f, 20, 20000) / 20) / 3) * 100;
const yp = (db: number) => 50 - (clamp(db, -RANGE, RANGE) / RANGE) * 50;

interface Props {
  bands: Band[];
  color: string;
  lowCut?: number | null;
  /** false = graphic EQ: dots only move up and down */
  freeFrequency: boolean;
  disabled?: boolean;
  labels?: string[];
  onChange: (band: number, patch: Partial<Band>) => void;
}

/** Large EQ display with draggable band handles (drag = frequency/gain, wheel = Q, double click = flat). */
export function EqEditor({ bands, color, lowCut, freeFrequency, disabled, labels, onChange }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef({ t: 0, k: -1 });
  /** Second press on the same handle right after the first = double click: gain back to 0 dB, no drag. */
  const isDouble = (k: number) => {
    const now = performance.now();
    const double = last.current.k === k && now - last.current.t < 400;
    last.current = double ? { t: 0, k: -1 } : { t: now, k };
    return double;
  };
  const graphic = !freeFrequency;
  const bx = (b: Band, k: number) => (graphic ? geqX(k, bands.length) * 100 : xp(b.f));
  const path = useMemo(() => {
    if (graphic) return geqCurve(bands.map((b) => b.g)).map(([t, db]) => `${(t * 100).toFixed(2)},${yp(db).toFixed(2)}`).join(" L ");
    const resp = eqResponse(bands, FREQS);
    return FREQS.map((f, i) => {
      let db = resp[i];
      if (lowCut) db -= 10 * Math.log10(1 + Math.pow(lowCut / f, 4));
      return `${xp(f).toFixed(2)},${yp(db).toFixed(2)}`;
    }).join(" L ");
  }, [bands, lowCut, graphic]);

  const drag = (k: number, e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const g = Math.round(clamp((0.5 - (e.clientY - r.top) / r.height) * 2 * RANGE, -15, 15) * 2) / 2;
    const patch: Partial<Band> = { g };
    if (freeFrequency) patch.f = Math.round(20 * Math.pow(1000, clamp((e.clientX - r.left) / r.width, 0, 1)));
    onChange(k, patch);
  };

  return (
    <div className={`eqed ${disabled ? "is-disabled" : ""}`} ref={box} style={{ "--accent": color } as CSSProperties}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {graphic
          ? bands.map((b, k) => <line key={k} className="eq-grid" x1={bx(b, k)} x2={bx(b, k)} y1="0" y2="100" />)
          : GRID_F.map((f) => <line key={f} className="eq-grid" x1={xp(f)} x2={xp(f)} y1="0" y2="100" />)}
        {GRID_DB.map((db) => <line key={db} className={`eq-grid ${db === 0 ? "eq-zero" : ""}`} x1="0" x2="100" y1={yp(db)} y2={yp(db)} />)}
        {lowCut && <rect className="eqed-cut" x="0" y="0" width={xp(lowCut)} height="100" />}
        <path className="eq-area" d={`M 0,50 L ${path} L 100,50 Z`} />
        <path className="eq-line" d={`M ${path}`} />
      </svg>
      {!graphic && GRID_F.map((f) => <span key={f} className="eqed-f" style={{ left: `${xp(f)}%` }}>{fmtHz(f)}</span>)}
      {GRID_DB.map((db) => <span key={db} className="eqed-db" style={{ top: `${yp(db)}%` }}>{db > 0 ? `+${db}` : db}</span>)}
      {bands.map((b, k) => (
        <button type="button" key={k} className="eqed-dot" disabled={disabled} style={{ left: `${bx(b, k)}%`, top: `${yp(b.g)}%` }}
          title={`${labels?.[k] ?? `Band ${k + 1}`}: ${fmtHz(b.f)} Hz, ${fmtDb(b.g)} dB${freeFrequency ? `, Q ${b.q.toFixed(1)} — ${t("wheel = Q")}` : ""}`}
          onPointerDown={(e) => { if (isDouble(k)) { onChange(k, { g: 0 }); return; } e.currentTarget.setPointerCapture(e.pointerId); api.pointer(true); }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(k, e)}
          onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.currentTarget.releasePointerCapture(e.pointerId); api.pointer(false); } }}
          onWheel={(e) => freeFrequency && onChange(k, { q: clamp(b.q * Math.pow(1.12, -Math.sign(e.deltaY)), 0.3, 10) })}>
          {k + 1}
        </button>
      ))}
    </div>
  );
}
