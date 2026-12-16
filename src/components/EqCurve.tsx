import { useMemo } from "react";
import { eqResponse, geqCurve, geqX, type Band } from "../units";

const W = 200, H = 64, RANGE = 16;
const FREQS = Array.from({ length: 80 }, (_, i) => 20 * Math.pow(1000, i / 79));
const x = (f: number) => (Math.log10(f / 20) / 3) * W;
const y = (db: number) => H / 2 - (db / RANGE) * (H / 2);

/** graphic = graphic EQ: bands in equal columns above their sliders, line runs through the band values. */
export function EqCurve({ bands, color, lowCut, graphic }: { bands: Band[]; color: string; lowCut?: number | null; graphic?: boolean }) {
  const bx = (b: Band, i: number) => (graphic ? geqX(i, bands.length) * W : x(b.f));
  const path = useMemo(() => {
    if (graphic) return geqCurve(bands.map((b) => b.g)).map(([t, db]) => `${(t * W).toFixed(1)},${y(db).toFixed(1)}`).join(" L ");
    const resp = eqResponse(bands, FREQS);
    const pts = FREQS.map((f, i) => {
      let db = resp[i];
      if (lowCut) db -= 10 * Math.log10(1 + Math.pow(lowCut / f, 4)); // 12 dB/oct sketch
      return `${x(f).toFixed(1)},${y(Math.max(-RANGE, Math.min(RANGE, db))).toFixed(1)}`;
    });
    return pts.join(" L ");
  }, [bands, lowCut, graphic]);
  return (
    <svg className="eq-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ color }}>
      {graphic
        ? bands.map((b, i) => <line key={i} className="eq-grid" x1={bx(b, i)} x2={bx(b, i)} y1="0" y2={H} />)
        : [100, 1000, 10000].map((f) => <line key={f} className="eq-grid" x1={x(f)} x2={x(f)} y1="0" y2={H} />)}
      <line className="eq-grid eq-zero" x1="0" x2={W} y1={H / 2} y2={H / 2} />
      <path className="eq-area" d={`M 0,${H / 2} L ${path} L ${W},${H / 2} Z`} />
      <path className="eq-line" d={`M ${path}`} />
      {/* zero-length lines with round caps: dots that stay round when the curve is stretched */}
      {bands.map((b, i) => <line key={i} className="eq-dot" x1={bx(b, i)} y1={y(b.g)} x2={bx(b, i)} y2={y(b.g)} />)}
    </svg>
  );
}
