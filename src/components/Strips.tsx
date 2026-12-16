import { useCallback } from "react";
import type { CSSProperties } from "react";
import { meters, send, sendThrottled } from "../store";
import type { Bus, Channel, Fx, MixerState } from "../types";
import { DEST_COLOR, DEST_LABEL, DESTS, FX_PARAMS, FX_PRESETS, INPUT_KIND, INPUT_LABEL, INPUTS, isPending, val } from "../types";
import { fmtDb, fmtHz, fmtPan, normToDb } from "../units";
import { Fader, Knob, Slider, Toggle, VSlider, inputMeter, inputReduction } from "./controls";
import { t } from "../i18n";
import { EqCurve } from "./EqCurve";

const BAND_NAMES = ["LOW", "LO-MID", "HI-MID", "HIGH"];
const sendDb = (n: number) => fmtDb(normToDb(n));

interface Pick { selected: boolean; onInspect: (rect: DOMRect) => void }

function Head({ pick, children }: { pick: Pick; children: React.ReactNode }) {
  return (
    <header className="strip-head" onClick={(e) => pick.onInspect(e.currentTarget.closest(".strip")!.getBoundingClientRect())} title={t("Click: unfold the channel with all settings")}>
      {children}
      <span className="strip-more">{pick.selected ? "✕" : "⤢"}</span>
    </header>
  );
}

export function ChannelStrip({ ch, index, ready, pick }: { ch: Channel; index: number; ready: boolean; pick: Pick }) {
  const id = ch.id;
  const caps = ch.capabilities;
  const off = !ready;
  const stereo = index >= 4;
  const bands = ch.eq.bands.map((b) => ({ f: val(b.frequency_hz, 1000), g: val(b.gain_db, 0), q: val(b.q, 1) }));
  const hpOn = val(ch.high_pass_enabled, false);
  const hpHz = val(ch.high_pass_hz, 80);
  const muted = val(ch.muted, false);
  const setBand = (band: number, patch: Partial<{ f: number; g: number; q: number }>) => {
    const b = { ...bands[band], ...patch };
    sendThrottled(`peq-${id}-${band}`, { type: "setPeqBand", input: id, band, frequencyHz: Math.round(b.f), q: b.q, gainDb: b.g });
  };
  const setMain = useCallback((v: number) => sendThrottled(`route-${id}-Main`, { type: "setRouteLevel", source: id, destination: "Main", normalized: v }), [id]);

  return (
    <section className={`strip strip-input ${muted ? "is-muted" : ""} ${pick.selected ? "is-selected" : ""}`} style={{ "--accent": "var(--c-main)", "--i": index } as CSSProperties}>
      <div className="strip-top">
      <Head pick={pick}>
        <span className="strip-num">{INPUT_LABEL[id]}</span>
        <span className="strip-name">{val(ch.name, "") || t("Channel {0}", INPUT_LABEL[id])}</span>
        <span className="strip-kind">{INPUT_KIND[id]}</span>
      </Head>

      <div className="block block-pre">
        <h4>{t("Input")}</h4>
        <div className="knob-row">
          <Knob label="Gain" value={val(ch.gain_db, 0)} min={-20} max={60} step={0.5} defaultValue={0} disabled={off || !caps.gain}
            format={(v) => fmtDb(v)} color="var(--c-gain)" onChange={(db) => sendThrottled(`gain-${id}`, { type: "setGain", input: id, db })} />
          <Knob label="Low Cut" value={hpHz} min={20} max={600} log step={1} defaultValue={80} disabled={off || !caps.high_pass}
            format={(v) => (hpOn ? fmtHz(v) : t("off"))} color="var(--c-eq)"
            onChange={(hz) => sendThrottled(`hp-${id}`, { type: "setHighPass", input: id, enabled: true, frequencyHz: Math.round(hz) })} />
          <Knob label="Comp" value={val(ch.compressor.amount, 0) * 100} min={0} max={100} step={1} defaultValue={0} disabled={off || !caps.compressor}
            format={(v) => `${Math.round(v)}%`} color="var(--c-comp)"
            onChange={(v) => sendThrottled(`comp-${id}`, { type: "setCompressorAmount", input: id, amount: v / 100 })} />
        </div>
        <div className="toggle-row">
          <Toggle pending={isPending(ch.phantom_48v)} on={val(ch.phantom_48v, false)} disabled={off || !caps.phantom} color="var(--c-danger)" title={t("Phantom power 48 V")}
            onChange={(enabled) => send({ type: "setPhantom", input: id, enabled })}>48V</Toggle>
          <Toggle pending={isPending(ch.phase_inverted)} on={val(ch.phase_inverted, false)} disabled={off || !caps.phase} title={t("Invert phase")}
            onChange={(inverted) => send({ type: "setPhase", input: id, inverted })}>Ø</Toggle>
          <Toggle pending={isPending(ch.high_pass_enabled)} on={hpOn} disabled={off || !caps.high_pass} color="var(--c-eq)" title={t("Low cut on/off")}
            onChange={(enabled) => send({ type: "setHighPass", input: id, enabled, frequencyHz: Math.round(hpHz) })}>HPF</Toggle>
        </div>
      </div>

      <div className="block block-eq">
        <h4>EQ</h4>
        <EqCurve bands={bands} color="var(--c-eq)" lowCut={hpOn ? hpHz : null} />
        <div className="eq-knobs">
          {bands.map((b, k) => (
            <div className="eq-band" key={k}>
              <Knob label={BAND_NAMES[k] ?? `B${k + 1}`} value={b.g} min={-15} max={15} bipolar defaultValue={0} disabled={off} size={38}
                format={(v) => fmtDb(v)} color="var(--c-eq)" onChange={(g) => setBand(k, { g })} />
              <div className="eq-fine">
                <Knob label="Hz" value={b.f} min={20} max={20000} log defaultValue={b.f} disabled={off || !caps.peq} size={30}
                  format={fmtHz} color="var(--c-eq-dim)" onChange={(f) => setBand(k, { f })} />
                <Knob label="Q" value={b.q} min={0.3} max={10} log defaultValue={1} disabled={off || !caps.peq} size={30}
                  format={(v) => v.toFixed(1)} color="var(--c-eq-dim)" onChange={(q) => setBand(k, { q })} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="block block-sends">
        <h4>Sends</h4>
        {DESTS.slice(1).map((dest, k) => (
          <Slider key={dest} label={DEST_LABEL[dest]} color={DEST_COLOR[dest]} disabled={off} format={sendDb}
            value={val(ch.route_levels[k + 1], 0)}
            onChange={(v) => sendThrottled(`route-${id}-${dest}`, { type: "setRouteLevel", source: id, destination: dest, normalized: v })} />
        ))}
      </div>
      </div>

      <div className="block block-pan strip-mid">
        <h4>{stereo ? "Balance" : "Pan"}</h4>
        <Knob label="" value={val(ch.pan, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off} size={40}
          format={fmtPan} onChange={(value) => sendThrottled(`pan-${id}`, { type: "setPan", input: id, value })} />
      </div>

      <div className="block block-fader">
        <Fader value={val(ch.route_levels[0], 0)} onChange={setMain} disabled={off} meter={inputMeter(index)} reduction={inputReduction(index)} />
        <div className="toggle-row">
          <Toggle pending={isPending(ch.muted)} on={muted} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setMute", input: id, enabled })}>MUTE</Toggle>
          <Toggle pending={isPending(ch.soloed)} on={val(ch.soloed, false)} className="solo" color="var(--c-solo)" disabled={off} onChange={(enabled) => send({ type: "setSolo", input: id, enabled })}>SOLO</Toggle>
        </div>
      </div>
    </section>
  );
}

const busMeter = (i: number) => () => meters.buses[i];
const fxMeter = (i: number) => () => meters.effects[i];

export function BusStrip({ bus, index, ready, state, pick }: { bus: Bus; index: number; ready: boolean; state: MixerState; pick: Pick }) {
  const id = bus.id;
  const color = DEST_COLOR[id];
  const off = !ready;
  const bands = bus.eq.bands.map((b) => ({ f: val(b.frequency_hz, 1000), g: val(b.gain_db, 0), q: val(b.q, 1.4) }));
  const muted = val(bus.muted, false);
  const metered = state.meterDestination === id;
  return (
    <section className={`strip strip-bus ${muted ? "is-muted" : ""} ${pick.selected ? "is-selected" : ""}`} style={{ "--accent": color, "--i": 7 + index } as CSSProperties}>
      <div className="strip-top">
      <Head pick={pick}>
        <span className="strip-num">{DEST_LABEL[id]}</span>
        <span className="strip-name">{id === "Main" ? t("Main mix") : t("Monitor")}</span>
        <button type="button" className={`meter-pick ${metered ? "is-on" : ""}`} title={t("Show the level meter for this output")}
          onClick={(e) => { e.stopPropagation(); send({ type: "setMeterDestination", destination: id }); }}>▮▮</button>
      </Head>

      <div className="block block-geq">
        <h4>{t("9-band EQ")}</h4>
        <EqCurve bands={bands} color={color} graphic />
        <div className="geq">
          {bands.map((b, k) => (
            <VSlider key={k} value={b.g} min={-15} max={15} color={color} disabled={off} label={fmtHz(b.f)}
              onChange={(gainDb) => sendThrottled(`geq-${id}-${k}`, { type: "setGeqBand", bus: id, band: k, frequencyHz: Math.round(b.f), q: b.q, gainDb })} />
          ))}
        </div>
      </div>
      </div>

      <div className="block block-dyn strip-mid">
        <h4>{t("Output")}</h4>
        {/* always one row: two knobs on the monitors, three on MAIN, same block height */}
        <div className="knob-row bus-out">
          <Knob label="Limiter" value={val(bus.limiter.threshold_db, 0)} min={-30} max={0} step={0.5} defaultValue={0} disabled={off}
            format={(v) => fmtDb(v)} color="var(--c-comp)" onChange={(thresholdDb) => sendThrottled(`lim-${id}`, { type: "setLimiter", bus: id, thresholdDb })} />
          {bus.balance && (
            <Knob label="Balance" value={val(bus.balance, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off}
              format={fmtPan} onChange={(value) => sendThrottled(`bal-${id}`, { type: "setBusBalance", bus: id, value })} />
          )}
          <Knob label="Delay" value={val(bus.delay_ticks, 0) / 48} min={0} max={100} step={0.5} defaultValue={0} disabled={off}
            format={(v) => `${v.toFixed(1)}ms`} color="var(--c-eq-dim)" onChange={(ms) => sendThrottled(`dly-${id}`, { type: "setDelay", bus: id, ticks: Math.round(ms * 48) })} />
        </div>
      </div>

      <div className="block block-fader">
        <Fader value={val(bus.master_level, 0)} color={color} disabled={off} meter={busMeter(index)}
          onChange={(v) => sendThrottled(`master-${id}`, { type: "setDestinationMaster", destination: id, normalized: v })} />
        <div className="toggle-row">
          <Toggle pending={isPending(bus.muted)} on={muted} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setBusMute", bus: id, enabled })}>MUTE</Toggle>
        </div>
      </div>
    </section>
  );
}

export function FxStrip({ fx, index, ready, state, pick }: { fx: Fx; index: number; ready: boolean; state: MixerState; pick: Pick }) {
  const id = fx.id;
  const color = DEST_COLOR[id];
  const off = !ready;
  const preset = val(fx.preset, 0);
  const params = fx.parameters.map((p) => val(p, 0));
  const returns = { returnToMain: val(fx.return_to_main, false), returnToMon1: val(fx.return_to_mon1, false), returnToMon2: val(fx.return_to_mon2, false) };
  const setup = (patch: Partial<typeof returns> & { values?: number[] }) =>
    sendThrottled(`fxsetup-${id}`, { type: "setFxSetup", fx: id, values: params, ...returns, ...patch });
  const muted = val(fx.muted, false);
  const tempo = val(state.tempoBpm, 120);
  const info = FX_PARAMS[id][preset] ?? { p1: "P1", a: "A", b: "B" };
  const tempoSync = index === 1 && preset <= 11;
  return (
    <section className={`strip strip-fx ${muted ? "is-muted" : ""} ${pick.selected ? "is-selected" : ""}`} style={{ "--accent": color, "--i": 10 + index } as CSSProperties}>
      <div className="strip-top">
      <Head pick={pick}>
        <span className="strip-num">{DEST_LABEL[id]}</span>
        <span className="strip-name">{FX_PRESETS[id][preset] ?? `Preset ${preset + 1}`}</span>
        <span className="strip-kind">{index === 0 ? t("Reverb") : "Delay"}</span>
      </Head>

      <div className="block block-presets">
        <h4>{t("Effect")}</h4>
        <div className="presets">
          {FX_PRESETS[id].map((name, k) => (
            <button type="button" key={k} disabled={off} className={`${k === preset ? "is-on" : ""} ${k === preset && isPending(fx.preset) ? "is-pending" : ""}`} onClick={() => send({ type: "setFxPreset", fx: id, preset: k })}>{name}</button>
          ))}
        </div>
      </div>

      <div className="block block-dyn">
        <h4>Parameter</h4>
        {/* One fixed row for every effect, so both effect strips line up:
            main parameter, and for tempo-synced delays TAP and the tempo. */}
        <div className="knob-row fx-params">
          <Knob label={info.p1} value={Math.min(100, params[0])} min={0} max={100} step={1} disabled={off} format={(v) => `${Math.round(v)}%`}
            onChange={(v) => setup({ values: [Math.round(v), params[1], params[2]] })} />
          {tempoSync && <TapTempo disabled={off} />}
          {tempoSync && (
            <Knob label="Tempo" value={tempo} min={30} max={300} step={1} defaultValue={120} disabled={off} format={(v) => `${Math.round(v)}`}
              onChange={(bpm) => sendThrottled("tempo", { type: "setTempo", bpm: Math.round(bpm) })} />
          )}
        </div>
        <div className="toggle-row fx-character">
          <Toggle on={params[1] === 0} disabled={off} title={info.a} onChange={() => setup({ values: [params[0], 0, params[2]] })}>{info.a}</Toggle>
          <Toggle on={params[1] !== 0} disabled={off} title={info.b} onChange={() => setup({ values: [params[0], 1, params[2]] })}>{info.b}</Toggle>
        </div>
        <h4>{t("Return to")}</h4>
        <div className="toggle-row fx-returns">
          <Toggle on={returns.returnToMain} color="var(--c-main)" disabled={off} onChange={(v) => setup({ returnToMain: v })}>MAIN</Toggle>
          <Toggle on={returns.returnToMon1} color="var(--c-mon1)" disabled={off} onChange={(v) => setup({ returnToMon1: v })}>MON1</Toggle>
          <Toggle on={returns.returnToMon2} color="var(--c-mon2)" disabled={off} onChange={(v) => setup({ returnToMon2: v })}>MON2</Toggle>
        </div>
      </div>

      <div className="block block-sends">
        <h4>{t("Inputs")} → {DEST_LABEL[id]}</h4>
        {state.channels.map((ch, k) => (
          <Slider key={ch.id} label={INPUT_LABEL[INPUTS[k]]} color={color} disabled={off} format={sendDb} value={val(ch.route_levels[3 + index], 0)}
            onChange={(v) => sendThrottled(`route-${ch.id}-${id}`, { type: "setRouteLevel", source: ch.id, destination: id, normalized: v })} />
        ))}
      </div>
      </div>

      <div className="block block-pan strip-mid">
        <h4>Pan</h4>
        <Knob label="" value={val(fx.pan, 0)} min={-1} max={1} bipolar defaultValue={0} disabled={off} size={40}
          format={fmtPan} onChange={(value) => sendThrottled(`fxpan-${id}`, { type: "setFxPan", fx: id, value })} />
      </div>

      <div className="block block-fader">
        <Fader value={val(fx.master_level, 0)} color={color} disabled={off} meter={fxMeter(index)}
          onChange={(v) => sendThrottled(`master-${id}`, { type: "setDestinationMaster", destination: id, normalized: v })} />
        <div className="toggle-row">
          <Toggle pending={isPending(fx.muted)} on={muted} className="mute" color="var(--c-danger)" disabled={off} onChange={(enabled) => send({ type: "setFxMute", fx: id, enabled })}>MUTE</Toggle>
        </div>
      </div>
    </section>
  );
}

let taps: number[] = [];
function TapTempo({ disabled }: { disabled: boolean }) {
  return (
    <button type="button" className="tap" disabled={disabled} onClick={() => {
      const now = performance.now();
      taps = taps.filter((tap) => now - tap < 2500).concat(now);
      if (taps.length >= 2) {
        const interval = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
        send({ type: "setTempo", bpm: Math.round(Math.min(300, Math.max(30, 60000 / interval))) });
      }
    }}>TAP</button>
  );
}

