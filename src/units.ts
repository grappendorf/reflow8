// Same piecewise fader law the mixer uses (position 0..1 <-> dB).
export function normToDb(n: number): number {
  if (n >= 1) return 10;
  if (n >= 0.5) return 40 * n - 30;
  if (n >= 0.25) return 80 * n - 50;
  if (n >= 0.0625) return 160 * n - 70;
  if (n >= 1 / 1024) return 480 * n - 90;
  return -Infinity;
}

export function dbToNorm(db: number | null | undefined): number {
  if (db == null || Number.isNaN(db)) return 0;
  let n: number;
  if (db >= 10) n = 1;
  else if (db >= -10) n = (db + 30) / 40;
  else if (db >= -30) n = (db + 50) / 80;
  else if (db >= -60) n = (db + 70) / 160;
  else if (db > -144) n = (db + 90) / 480;
  else n = 0;
  return Math.min(1, Math.max(0, n));
}

export function fmtDb(db: number, digits = 1): string {
  if (!Number.isFinite(db) || db <= -90) return "−∞";
  const s = Math.abs(db).toFixed(digits);
  return (db < 0 ? "−" : db > 0 ? "+" : "") + s;
}

export function fmtHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k` : `${Math.round(hz)}`;
}

export function fmtPan(v: number): string {
  if (Math.abs(v) < 0.02) return "C";
  return `${v < 0 ? "L" : "R"}${Math.round(Math.abs(v) * 100)}`;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Band {
  f: number;
  g: number;
  q: number;
}

/** Magnitude response (dB) of a chain of peaking filters at the given frequencies. */
export function eqResponse(bands: Band[], freqs: number[], fs = 48000): number[] {
  return freqs.map((freq) => {
    let total = 0;
    const w = (2 * Math.PI * freq) / fs;
    const cw = Math.cos(w);
    const c2w = Math.cos(2 * w);
    for (const b of bands) {
      if (!b.g || !b.f) continue;
      const A = Math.pow(10, b.g / 40);
      const w0 = (2 * Math.PI * clamp(b.f, 10, fs / 2 - 100)) / fs;
      const alpha = Math.sin(w0) / (2 * Math.max(b.q || 1, 0.1));
      const b0 = 1 + alpha * A, b1 = -2 * Math.cos(w0), b2 = 1 - alpha * A;
      const a0 = 1 + alpha / A, a1 = b1, a2 = 1 - alpha / A;
      const num = b0 * b0 + b1 * b1 + b2 * b2 + 2 * (b0 * b1 + b1 * b2) * cw + 2 * b0 * b2 * c2w;
      const den = a0 * a0 + a1 * a1 + a2 * a2 + 2 * (a0 * a1 + a1 * a2) * cw + 2 * a0 * a2 * c2w;
      total += 10 * Math.log10(Math.max(num / den, 1e-12));
    }
    return total;
  });
}

/** Graphic EQ: the bands sit in equal columns (same as the sliders below the graph). 0..1 */
export function geqX(index: number, count: number): number {
  return (index + 0.5) / count;
}

/**
 * Graphic EQ display curve: a smooth line that runs exactly through every band value
 * and never swings past it (monotone cubic). Returns [x 0..1, dB] pairs.
 */
export function geqCurve(gains: number[], stepsPerBand = 16): [number, number][] {
  const n = gains.length;
  if (!n) return [[0, 0], [1, 0]];
  const d = gains.slice(1).map((g, i) => g - gains[i]); // slope between neighbours (dx = 1)
  const m = gains.map((_, i) => (i === 0 || i === n - 1 ? 0 : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const out: [number, number][] = [[0, gains[0]]];
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < stepsPerBand; k++) {
      const t = k / stepsPerBand, t2 = t * t, t3 = t2 * t;
      const db = (2 * t3 - 3 * t2 + 1) * gains[i] + (t3 - 2 * t2 + t) * m[i] + (-2 * t3 + 3 * t2) * gains[i + 1] + (t3 - t2) * m[i + 1];
      out.push([geqX(i + t, n), db]);
    }
  }
  out.push([geqX(n - 1, n), gains[n - 1]], [1, gains[n - 1]]);
  return out;
}
