import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { meters, send, sendThrottled } from "../store";
import type { Bus, Channel, Fx, MixerState } from "../types";
import { DEST_COLOR, DEST_LABEL, DESTS, FX_PARAMS, FX_PRESETS, INPUT_KIND, INPUT_LABEL, isPending, val } from "../types";
import { fmtDb, fmtHz, fmtPan, normToDb, type Band } from "../units";
import { Fader, Knob, Slider, Toggle, VSlider, inputMeter, inputReduction } from "./controls";
import { t } from "../i18n";
import { EqEditor } from "./EqEditor";

export type Target = { kind: "input" | "bus" | "fx"; index: number; rect: { left: number; width: number; top: number } };

const BAND_NAMES = ["Low", "Low-Mid", "High-Mid", "High"];
const sendDb = (n: number) => fmtDb(normToDb(n));
const K = 62; // knob size in the inspector

function Section({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`insp-section ${className}`}><h4>{title}</h4>{children}</section>;
}

function Shell({ badge, color, title, sub, onClose, head, children }: { badge: string; color: string; title: ReactNode; sub: string; onClose: () => void; head?: ReactNode; children: ReactNode }) {
  return (
    <div className="insp-inner" style={{ "--accent": color } as CSSProperties}>
      <header className="insp-head" title={t("Click: fold the channel again")}
        onClick={(e) => {
          // Clicks on the name field or the buttons must not fold the panel.
          // Checked by position too: WebKitGTK does not always report the
          // text field as the click target.
          if ((e.target as HTMLElement).closest("input, button, .insp-title-edit")) return;
          const hit = [...e.currentTarget.querySelectorAll("input, button")].some((el) => {
            const r = el.getBoundingClientRect();
            return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          });
          if (!hit) onClose();
        }}>
        <span className="strip-num">{badge}</span>
        <div className="insp-title">{title}<small>{sub}</small></div>
        {head}
        <button type="button" className="insp-close" onClick={onClose} title={t("Close (Esc)")}>✕</button>
      </header>
      <div className="insp-body">{children}</div>
    </div>
  );
}

function InputSends({ state, dest, off }: { state: MixerState; dest: (typeof DESTS)[number]; off: boolean }) {
  const di = DESTS.indexOf(dest);
  return (
    <Section title={`${t("Inputs")} → ${DEST_LABEL[dest]}`} className="insp-wide-sliders">
      {state.channels.map((ch) => (
        <Slider key={ch.id} label={`${INPUT_LABEL[ch.id]}  ${val(ch.name, "")}`} color={DEST_COLOR[dest]} disabled={off} format={sendDb} value={val(ch.route_levels[di], 0)}
          onChange={(v) => sendThrottled(`route-${ch.id}-${dest}`, { type: "setRouteLevel", source: ch.id, destination: dest, normalized: v })} />
      ))}
    </Section>
  );
}

function InputInspector({ ch, index, off, onClose }: { ch: Channel; index: number; off: boolean; onClose: () => void }) {
  const id = ch.id;
  const caps = ch.capabilities;
  const confirmedName = val(ch.name, "");
  const [name, setName] = useState(confirmedName);
  useEffect(() => setName(confirmedName), [confirmedName, id]);
  const bands: Band[] = ch.eq.bands.map((b) => ({ f: val(b.frequency_hz, 1000), g: val(b.gain_db, 0), q: val(b.q, 1) }));
  const hpOn = val(ch.high_pass_enabled, false);
  const hpHz = val(ch.high_pass_hz, 80);
  const setBand = (band: number, patch: Partial<Band>) => {
    const b = { ...bands[band], ...patch };
    sendThrottled(`peq-${id}-${band}`, { type: "setPeqBand", input: id, band, frequencyHz: Math.round(b.f), q: b.q, gainDb: b.g });
  };
  const commitName = () => {
    const next = name.trim();
    if (next !== confirmedName) send({ type: "setLabel", input: id, icon: val(ch.icon, 0), name: next });
  };
  return (
    <Shell badge={INPUT_LABEL[id]} color="var(--c-main)" sub={`${t("Input")} · ${INPUT_KIND[id]}`} onClose={onClose}
      title={<input className="insp-name insp-title-edit" value={name} title={t("Change the channel name (Enter applies it)")}
        onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} maxLength={20} disabled={off} placeholder={t("Channel {0}", INPUT_LABEL[id])}
        onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
      head={<div className="insp-head-toggles">
        <Toggle pending={isPending(ch.muted)} on={val(ch.muted, false)} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setMute", input: id, enabled })}>MUTE</Toggle>
        <Toggle pending={isPending(ch.soloed)} on={val(ch.soloed, false)} className="solo" color="var(--c-solo)" disabled={off} onChange={(enabled) => send({ type: "setSolo", input: id, enabled })}>SOLO</Toggle>
      </div>}>
      <div className="insp-cols">
        <div className="insp-main">
          <Section title={t("Preamp")}>
            <div className="insp-knobs">
              <Knob size={K} label="Gain" value={val(ch.gain_db, 0)} min={-20} max={60} step={0.5} defaultValue={0} disabled={off || !caps.gain}
                format={(v) => `${fmtDb(v)} dB`} color="var(--c-gain)" onChange={(db) => sendThrottled(`gain-${id}`, { type: "setGain", input: id, db })} />
              <Knob size={K} label="Low Cut" value={hpHz} min={20} max={600} log step={1} defaultValue={80} disabled={off || !caps.high_pass}
                format={(v) => (hpOn ? `${fmtHz(v)} Hz` : t("off"))} color="var(--c-eq)"
                onChange={(hz) => sendThrottled(`hp-${id}`, { type: "setHighPass", input: id, enabled: true, frequencyHz: Math.round(hz) })} />
              <Knob size={K} label={t("Compressor")} value={val(ch.compressor.amount, 0) * 100} min={0} max={100} step={1} defaultValue={0} disabled={off || !caps.compressor}
                format={(v) => `${Math.round(v)} %`} color="var(--c-comp)" onChange={(v) => sendThrottled(`comp-${id}`, { type: "setCompressorAmount", input: id, amount: v / 100 })} />
              <div className="insp-switches">
                <Toggle pending={isPending(ch.phantom_48v)} on={val(ch.phantom_48v, false)} disabled={off || !caps.phantom} color="var(--c-danger)" onChange={(enabled) => send({ type: "setPhantom", input: id, enabled })}>48 V Phantom</Toggle>
                <Toggle pending={isPending(ch.phase_inverted)} on={val(ch.phase_inverted, false)} disabled={off || !caps.phase} onChange={(inverted) => send({ type: "setPhase", input: id, inverted })}>Ø {t("Invert phase")}</Toggle>
                <Toggle pending={isPending(ch.high_pass_enabled)} on={hpOn} disabled={off || !caps.high_pass} color="var(--c-eq)" onChange={(enabled) => send({ type: "setHighPass", input: id, enabled, frequencyHz: Math.round(hpHz) })}>{t("Low cut on")}</Toggle>
              </div>
            </div>
          </Section>
          <Section title={t("Equalizer — drag the points, wheel = Q, double-click = 0 dB")}>
            <EqEditor bands={bands} color="var(--c-eq)" lowCut={hpOn ? hpHz : null} freeFrequency={caps.peq} disabled={off} labels={BAND_NAMES} onChange={setBand} />
            <div className="insp-bands">
              {bands.map((b, k) => (
                <div className="insp-band" key={k}>
                  <h5><span>{k + 1}</span>{BAND_NAMES[k] ?? `Band ${k + 1}`}</h5>
                  <Knob size={54} label="Gain" value={b.g} min={-15} max={15} bipolar defaultValue={0} disabled={off} format={(v) => `${fmtDb(v)} dB`} color="var(--c-eq)" onChange={(g) => setBand(k, { g })} />
                  <div className="insp-band-fine">
                    <Knob size={40} label={t("Frequency")} value={b.f} min={20} max={20000} log defaultValue={b.f} disabled={off || !caps.peq} format={fmtHz} color="var(--c-eq-dim)" onChange={(f) => setBand(k, { f })} />
                    <Knob size={40} label={t("Q factor")} value={b.q} min={0.3} max={10} log defaultValue={1} disabled={off || !caps.peq} format={(v) => v.toFixed(1)} color="var(--c-eq-dim)" onChange={(q) => setBand(k, { q })} />
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="btn insp-reset" disabled={off} onClick={() => bands.forEach((b, k) => send({ type: "setPeqBand", input: id, band: k, frequencyHz: Math.round(b.f), q: b.q, gainDb: 0 }))}>{t("Reset EQ to 0 dB")}</button>
          </Section>
          <Section title="Sends" className="insp-wide-sliders">
            {DESTS.slice(1).map((dest, k) => (
              <Slider key={dest} label={DEST_LABEL[dest]} color={DEST_COLOR[dest]} disabled={off} format={sendDb} value={val(ch.route_levels[k + 1], 0)}
                onChange={(v) => sendThrottled(`route-${id}-${dest}`, { type: "setRouteLevel", source: id, destination: dest, normalized: v })} />
            ))}
          </Section>
        </div>
        <Section title={`${t("Level")} → Main`} className="insp-level">
          <Knob size={54} label={index >= 4 ? "Balance" : "Pan"} value={val(ch.pan, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off} format={fmtPan}
            onChange={(value) => sendThrottled(`pan-${id}`, { type: "setPan", input: id, value })} />
          <Fader value={val(ch.route_levels[0], 0)} disabled={off} meter={inputMeter(index)} reduction={inputReduction(index)}
            onChange={(v) => sendThrottled(`route-${id}-Main`, { type: "setRouteLevel", source: id, destination: "Main", normalized: v })} />
        </Section>
      </div>
    </Shell>
  );
}

function BusInspector({ bus, index, off, state, onClose }: { bus: Bus; index: number; off: boolean; state: MixerState; onClose: () => void }) {
  const id = bus.id;
  const color = DEST_COLOR[id];
  const bands: Band[] = bus.eq.bands.map((b) => ({ f: val(b.frequency_hz, 1000), g: val(b.gain_db, 0), q: val(b.q, 1.4) }));
  const setBand = (band: number, patch: Partial<Band>) => {
    const b = { ...bands[band], ...patch };
    sendThrottled(`geq-${id}-${band}`, { type: "setGeqBand", bus: id, band, frequencyHz: Math.round(bands[band].f), q: bands[band].q, gainDb: b.g });
  };
  const metered = state.meterDestination === id;
  return (
    <Shell badge={DEST_LABEL[id]} color={color} title={id === "Main" ? t("Main mix") : t("Monitor")} sub={t("Output")} onClose={onClose}
      head={<div className="insp-head-toggles">
        <Toggle on={metered} disabled={off} onChange={() => send({ type: "setMeterDestination", destination: id })} title={t("Show the level meter for this output")}>{t("METER")}</Toggle>
        <Toggle pending={isPending(bus.muted)} on={val(bus.muted, false)} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setBusMute", bus: id, enabled })}>MUTE</Toggle>
      </div>}>
      <div className="insp-cols">
        <div className="insp-main">
          <Section title={t("Graphic EQ — 9 bands")}>
            <EqEditor bands={bands} color={color} freeFrequency={false} disabled={off} labels={bands.map((b) => `${fmtHz(b.f)} Hz`)} onChange={setBand} />
            <div className="insp-geq">
              {bands.map((b, k) => (
                <VSlider key={k} value={b.g} min={-15} max={15} color={color} disabled={off} label={fmtHz(b.f)} format={(v) => fmtDb(v)} onChange={(g) => setBand(k, { g })} />
              ))}
            </div>
            <button type="button" className="btn insp-reset" disabled={off} onClick={() => bands.forEach((b, k) => send({ type: "setGeqBand", bus: id, band: k, frequencyHz: Math.round(b.f), q: b.q, gainDb: 0 }))}>{t("Reset EQ to 0 dB")}</button>
          </Section>
          <Section title={t("Output")}>
            <div className="insp-knobs">
              <Knob size={K} label="Limiter" value={val(bus.limiter.threshold_db, 0)} min={-30} max={0} step={0.5} defaultValue={0} disabled={off}
                format={(v) => `${fmtDb(v)} dB`} color="var(--c-comp)" onChange={(thresholdDb) => sendThrottled(`lim-${id}`, { type: "setLimiter", bus: id, thresholdDb })} />
              {bus.balance && <Knob size={K} label="Balance" value={val(bus.balance, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off}
                format={fmtPan} onChange={(value) => sendThrottled(`bal-${id}`, { type: "setBusBalance", bus: id, value })} />}
              <Knob size={K} label="Delay" value={val(bus.delay_ticks, 0) / 48} min={0} max={100} step={0.5} defaultValue={0} disabled={off}
                format={(v) => `${v.toFixed(1)} ms`} color="var(--c-eq-dim)" onChange={(ms) => sendThrottled(`dly-${id}`, { type: "setDelay", bus: id, ticks: Math.round(ms * 48) })} />
            </div>
          </Section>
          <InputSends state={state} dest={id} off={off} />
        </div>
        <Section title={t("Level")} className="insp-level">
          <Fader value={val(bus.master_level, 0)} color={color} disabled={off} meter={() => meters.buses[index]}
            onChange={(v) => sendThrottled(`master-${id}`, { type: "setDestinationMaster", destination: id, normalized: v })} />
        </Section>
      </div>
    </Shell>
  );
}

function FxInspector({ fx, index, off, state, onClose }: { fx: Fx; index: number; off: boolean; state: MixerState; onClose: () => void }) {
  const id = fx.id;
  const color = DEST_COLOR[id];
  const preset = val(fx.preset, 0);
  const params = fx.parameters.map((p) => val(p, 0));
  const info = FX_PARAMS[id][preset] ?? { p1: "Parameter 1", a: "A", b: "B" };
  const returns = { returnToMain: val(fx.return_to_main, false), returnToMon1: val(fx.return_to_mon1, false), returnToMon2: val(fx.return_to_mon2, false) };
  const setup = (patch: Partial<typeof returns> & { values?: number[] }) => sendThrottled(`fxsetup-${id}`, { type: "setFxSetup", fx: id, values: params, ...returns, ...patch });
  const tempoSync = index === 1 && preset <= 11;
  const tempo = val(state.tempoBpm, 120);
  return (
    <Shell badge={DEST_LABEL[id]} color={color} title={FX_PRESETS[id][preset] ?? `Preset ${preset + 1}`} sub={index === 0 ? t("Effect · reverb / modulation") : t("Effect · delay / modulation")} onClose={onClose}
      head={<div className="insp-head-toggles">
        <Toggle pending={isPending(fx.muted)} on={val(fx.muted, false)} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setFxMute", fx: id, enabled })}>MUTE</Toggle>
      </div>}>
      <div className="insp-cols">
        <div className="insp-main">
          <Section title={t("Choose an effect")}>
            <div className="insp-presets">
              {FX_PRESETS[id].map((name, k) => (
                <button type="button" key={k} disabled={off} className={`${k === preset ? "is-on" : ""} ${k === preset && isPending(fx.preset) ? "is-pending" : ""}`}
                  onClick={() => send({ type: "setFxPreset", fx: id, preset: k })}>
                  <span>{k + 1}</span>{name}<small>{FX_PARAMS[id][k].p1}</small>
                </button>
              ))}
            </div>
          </Section>
          <Section title={`${t("Settings")} — ${FX_PRESETS[id][preset] ?? ""}`}>
            <div className="insp-knobs">
              <Knob size={76} label={info.p1} value={Math.min(100, params[0])} min={0} max={100} step={1} disabled={off} format={(v) => `${Math.round(v)} %`}
                onChange={(v) => setup({ values: [Math.round(v), params[1], params[2]] })} />
              <div className="insp-switches">
                <span className="insp-caption">{t("Character")}</span>
                <div className="insp-segment">
                  <Toggle on={params[1] === 0} disabled={off} onChange={() => setup({ values: [params[0], 0, params[2]] })}>{info.a}</Toggle>
                  <Toggle on={params[1] !== 0} disabled={off} onChange={() => setup({ values: [params[0], 1, params[2]] })}>{info.b}</Toggle>
                </div>
              </div>
              {tempoSync && (
                <>
                  <Knob size={K} label="Tempo" value={tempo} min={30} max={300} step={1} defaultValue={120} disabled={off} format={(v) => `${Math.round(v)} BPM`}
                    onChange={(bpm) => sendThrottled("tempo", { type: "setTempo", bpm: Math.round(bpm) })} />
                  <TapButton disabled={off} />
                </>
              )}
            </div>
            {index === 1 && !tempoSync && <p className="hint">{t("This effect does not follow the tempo.")}</p>}
          </Section>
          <Section title={t("Effect return to")}>
            <div className="insp-segment">
              <Toggle on={returns.returnToMain} color="var(--c-main)" disabled={off} onChange={(v) => setup({ returnToMain: v })}>MAIN</Toggle>
              <Toggle on={returns.returnToMon1} color="var(--c-mon1)" disabled={off} onChange={(v) => setup({ returnToMon1: v })}>MON 1</Toggle>
              <Toggle on={returns.returnToMon2} color="var(--c-mon2)" disabled={off} onChange={(v) => setup({ returnToMon2: v })}>MON 2</Toggle>
            </div>
          </Section>
          <InputSends state={state} dest={id} off={off} />
        </div>
        <Section title={t("Level")} className="insp-level">
          <Knob size={54} label="Pan" value={val(fx.pan, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off} format={fmtPan}
            onChange={(value) => sendThrottled(`fxpan-${id}`, { type: "setFxPan", fx: id, value })} />
          <Fader value={val(fx.master_level, 0)} color={color} disabled={off} meter={() => meters.effects[index]}
            onChange={(v) => sendThrottled(`master-${id}`, { type: "setDestinationMaster", destination: id, normalized: v })} />
        </Section>
      </div>
    </Shell>
  );
}

let taps: number[] = [];
function TapButton({ disabled }: { disabled: boolean }) {
  return (
    <button type="button" className="tap tap-lg" disabled={disabled} onClick={() => {
      const now = performance.now();
      taps = taps.filter((tap) => now - tap < 2500).concat(now);
      if (taps.length >= 2) send({ type: "setTempo", bpm: Math.round(Math.min(300, Math.max(30, 60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1))))) });
    }}>TAP</button>
  );
}

export function Inspector({ state, target, onClose }: { state: MixerState; target: Target | null; onClose: () => void }) {
  // The panel grows out of the channel strip: it starts clipped to the strip's
  // outline and unfolds to both sides (or to one side at the window edge).
  const [shown, setShown] = useState<Target | null>(target);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!target) { setOpen(false); return; }
    setShown(target);
    // Timer, not requestAnimationFrame: frames pause while the window is hidden.
    const timer = window.setTimeout(() => setOpen(true), 30);
    return () => window.clearTimeout(timer);
  }, [target]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    window.addEventListener("resize", onClose);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("resize", onClose); };
  }, [onClose]);
  const off = !state.ready;
  const at = target ?? shown;
  let style: CSSProperties | undefined;
  if (at) {
    const width = Math.min(880, window.innerWidth - 20);
    const left = Math.max(10, Math.min(window.innerWidth - width - 10, at.rect.left + at.rect.width / 2 - width / 2));
    style = {
      left, width, top: at.rect.top,
      "--cl": `${Math.max(0, at.rect.left - left)}px`,
      "--cr": `${Math.max(0, left + width - (at.rect.left + at.rect.width))}px`,
    } as CSSProperties;
  }
  return (
    <>
      <div className={`insp-backdrop ${open && target ? "is-open" : ""}`} onClick={onClose} />
      <aside className={`insp ${open && target ? "is-open" : ""}`} style={style} aria-hidden={!target}>
        {at?.kind === "input" && <InputInspector key={`i${at.index}`} ch={state.channels[at.index]} index={at.index} off={off} onClose={onClose} />}
        {at?.kind === "bus" && <BusInspector key={`b${at.index}`} bus={state.buses[at.index]} index={at.index} off={off} state={state} onClose={onClose} />}
        {at?.kind === "fx" && <FxInspector key={`f${at.index}`} fx={state.effects[at.index]} index={at.index} off={off} state={state} onClose={onClose} />}
      </aside>
    </>
  );
}
