import { useCallback, useEffect, useState } from "react";
import { api, meters, onToast, send, sendThrottled, useMixer } from "./store";
import type { MixerState, Settings, SV } from "./types";
import { DEST_COLOR, DEST_LABEL, isPending, val } from "./types";
import { dbToNorm, fmtDb, normToDb } from "./units";
import { t, type Key } from "./i18n";
import { Rich } from "./components/Rich";
import { Meter, Slider, Toggle } from "./components/controls";
import { BusStrip, ChannelStrip, FxStrip } from "./components/Strips";
import { Inspector, type Target } from "./components/Inspector";
import icon from "./assets/icon.svg";

const BUSY = ["Scanning", "Connecting", "GattReady", "RxArming", "Handshaking", "StateSyncing"];
const STEPS: { label: Key; phases: string[] }[] = [
  { label: "Search", phases: ["Scanning"] },
  { label: "Connect", phases: ["Connecting", "GattReady", "RxArming"] },
  { label: "Sign in", phases: ["Handshaking"] },
  { label: "Read state", phases: ["StateSyncing"] },
];
const isBusy = (state: MixerState) => !state.demo && (BUSY.includes(state.session) || !!state.disconnecting || !!state.retrying);

function Steps({ session }: { session: string }) {
  const current = STEPS.findIndex((step) => step.phases.includes(session));
  if (current < 0) return null;
  return (
    <ol className="steps">
      {STEPS.map((step, i) => (
        <li key={step.label} className={i < current ? "is-done" : i === current ? "is-current" : ""}>
          <span className="step-dot">{i < current ? "✓" : i + 1}</span>{t(step.label)}
        </li>
      ))}
    </ol>
  );
}

function AppMenu({ onAbout }: { onAbout: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("click", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="appmenu">
      <button type="button" className={`btn appmenu-button ${open ? "is-open" : ""}`} title={t("Menu")} aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}><span /><span /><span /></button>
      {open && (
        <div className="appmenu-list" role="menu">
          <button type="button" role="menuitem" onClick={() => api.openHandbook()}>{t("Open handbook")}</button>
          <hr />
          <button type="button" role="menuitem" onClick={onAbout}>{t("About Reflow 8 …")}</button>
        </div>
      )}
    </div>
  );
}

function About({ state, onClose }: { state: MixerState; onClose: () => void }) {
  const [info, setInfo] = useState<{ version: string; handbook: boolean } | null>(null);
  useEffect(() => { void api.about().then(setInfo); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const connected = state.session === "Ready" && !state.demo;
  return (
    <div className="about" onClick={onClose}>
      <div className="about-card" role="dialog" aria-label={t("About Reflow 8")} onClick={(e) => e.stopPropagation()}>
        <header>
          <img src={icon} alt="" />
          <div>
            <h2>Reflow 8</h2>
            <p className="about-version">Version {info?.version ?? "…"}</p>
          </div>
        </header>
        <p><Rich text={t("Remote control for the **Behringer FLOW 8** digital mixer on the Linux desktop. The app controls the mixer over Bluetooth: levels, EQ, effects, monitor mixes, routing and snapshots, all on one screen.")} /></p>
        <dl>
          <dt>Mixer</dt><dd>{connected ? `${t("connected")} · ${val(state.routing.settings.device_name, "FLOW 8")}` : state.demo ? t("Demo mode") : t("not connected")}</dd>
          <dt>{t("Connection")}</dt><dd>{t("Bluetooth Low Energy (“FLOW 8 LE”)")}</dd>
          <dt>{t("License")}</dt><dd>GPL-3.0</dd>
        </dl>
        <p className="hint">{t("Private project, not by Behringer or Music Tribe. The Bluetooth layer comes from “FLOW 8 PC Controller” by NanamiKite (modified).")}</p>
        <div className="about-buttons">
          <button type="button" className="btn btn-primary" disabled={info !== null && !info.handbook} onClick={() => api.openHandbook()}>{t("Open handbook (PDF, English)")}</button>
          <button type="button" className="btn" onClick={onClose}>{t("Close")}</button>
        </div>
        {info !== null && !info.handbook && <p className="hint">{t("This build does not contain the handbook.")}</p>}
      </div>
    </div>
  );
}

function TopBar({ state, sideOpen, toggleSide, onAbout }: { state: MixerState; sideOpen: boolean; toggleSide: () => void; onAbout: () => void }) {
  const busy = isBusy(state);
  const connected = state.session === "Ready" && !state.demo;
  const dest = state.meterDestination;
  const outMeter = () => (dest === "Fx1" ? meters.effects[0] : dest === "Fx2" ? meters.effects[1] : meters.buses[["Main", "Monitor1", "Monitor2"].indexOf(dest)]);
  return (
    <header className="topbar">
      <div className="brand"><span className="brand-mark">R8</span><span>Reflow 8</span></div>
      <div className={`link ${connected ? "is-on" : busy ? "is-busy" : state.session === "Error" ? "is-error" : ""}`}>
        {busy ? <span className="spinner" /> : <span className="link-dot" />}
        <span className="link-text">{state.message}</span>
      </div>
      {busy && <Steps session={state.session} />}
      {connected || busy ? (
        <button type="button" className="btn" onClick={api.disconnect} disabled={!!state.disconnecting}>{busy && !connected ? t("Cancel") : t("Disconnect")}</button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={api.connect}>{t("Connect")}</button>
      )}
      <Toggle on={state.demo} onChange={(v) => api.setDemo(v)} title={t("Try the app without a mixer")}>Demo</Toggle>
      <div className="topbar-spacer" />
      <div className="out-meter" style={{ color: DEST_COLOR[dest] }}>
        <span>{DEST_LABEL[dest]}</span>
        <Meter read={outMeter} horizontal />
      </div>
      <div className="phones">
        <Slider label="Phones" color="var(--c-mon1)" disabled={!state.ready} format={(n) => fmtDb(normToDb(n))} value={dbToNorm(val(state.headphoneVolumeDb, -144))}
          onChange={(normalized) => sendThrottled("phones", { type: "setHeadphoneVolume", normalized })} />
      </div>
      <div className="readout"><small>Tempo</small>{Math.round(val(state.tempoBpm, 120))} BPM</div>
      <Toggle on={sideOpen} onChange={toggleSide} className="side-toggle" title={t("Show or hide snapshots and routing")}>Snapshots &amp; Routing</Toggle>
      <AppMenu onAbout={onAbout} />
    </header>
  );
}

function Snapshots({ state }: { state: MixerState }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [name, setName] = useState("");
  const off = !state.ready;
  const loaded = val(state.snapshots.last_loaded, null);
  const slots = state.snapshots.device_slots;
  const current = selected === null ? null : slots[selected];
  const has = !!current && !!val(current.name, "");
  return (
    <div className="panel">
      <h3>Snapshots</h3>
      <div className="snapshots">
        {slots.map((slot) => {
          const label = val(slot.name, "");
          return (
            <button type="button" key={slot.slot} className={`snapshot ${selected === slot.slot ? "is-selected" : ""} ${loaded === slot.slot ? "is-loaded" : ""} ${label ? "" : "is-empty"}`}
              onClick={() => { setSelected(slot.slot); setName(label); }}
              onDoubleClick={() => !off && label && send({ type: "loadSnapshot", slot: slot.slot })}>
              <span className="snapshot-num">{slot.slot + 1}</span>
              <span className="snapshot-name">{label || t("empty")}</span>
              {loaded === slot.slot && isPending(state.snapshots.last_loaded) && <span className="spinner" />}
            </button>
          );
        })}
      </div>
      <input className="field" placeholder="Name" value={name} maxLength={20} disabled={off || selected === null} onChange={(e) => setName(e.target.value)} />
      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={off || !has} onClick={() => send({ type: "loadSnapshot", slot: selected })}>{t("Load")}</button>
        <button type="button" className="btn" disabled={off || selected === null || !name.trim()} onClick={() => send({ type: "saveSnapshot", slot: selected, name: name.trim() })}>{t("Save")}</button>
        <button type="button" className="btn" disabled={off || !has || !name.trim()} onClick={() => send({ type: "renameSnapshot", slot: selected, name: name.trim() })}>{t("Rename")}</button>
        <button type="button" className="btn btn-danger" disabled={off || !has} onClick={() => send({ type: "deleteSnapshot", slot: selected })}>{t("Delete")}</button>
      </div>
      <p className="hint">{t("Double-click loads at once.")}</p>
    </div>
  );
}

const SETTINGS: { key: string; field: keyof Settings; label: Key; group: Key | "USB" }[] = [
  { key: "usbStreaming", field: "usb_streaming", label: "USB: streaming instead of recording", group: "USB" },
  { key: "input56FromUsb12", field: "input56_from_usb12", label: "Channel 5/6 from USB 1/2", group: "USB" },
  { key: "input78FromUsb34", field: "input78_from_usb34", label: "Channel 7/8 from USB 3/4", group: "USB" },
  { key: "phonesOnly", field: "phones_only", label: "BT/USB to headphones only", group: "USB" },
  { key: "monitorPostFader", field: "monitor_post_fader", label: "Monitor after the fader (post)", group: "Monitor" },
  { key: "mainMinus10Dbv", field: "main_minus_10_dbv", label: "Main output −10 dBV", group: "Levels" },
  { key: "monitorMinus10Dbv", field: "monitor_minus_10_dbv", label: "Monitor output −10 dBV", group: "Levels" },
  { key: "footswitchFxMode", field: "footswitch_fx_mode", label: "Footswitch: FX mute/tap", group: "Operation" },
  { key: "deviceLinkedSelection", field: "device_linked_selection", label: "Layers follow the mixer", group: "Operation" },
];

function Routing({ state }: { state: MixerState }) {
  const off = !state.ready;
  const s = state.routing.settings;
  const hp = state.routing.headphones;
  const groups = [...new Set(SETTINGS.map((x) => x.group))];
  return (
    <div className="panel">
      <h3>{t("Routing & settings")}</h3>
      <h4>{t("Headphones")}</h4>
      <div className="setting">
        <span>{t("Source: monitor instead of main")}</span>
        <Toggle on={val(hp.source, "Main") === "Monitor"} disabled={off} onChange={(value) => send({ type: "setSetting", key: "headphonesUseMonitor", value })}>{val(hp.source, "Main") === "Monitor" ? "MON" : "MAIN"}</Toggle>
      </div>
      <div className="setting">
        <span>{t("Tap after the fader")}</span>
        <Toggle on={val(hp.tap_point, "PostFader") === "PostFader"} disabled={off} onChange={(value) => send({ type: "setSetting", key: "headphonesPostFader", value })}>{val(hp.tap_point, "PostFader") === "PostFader" ? "POST" : "PRE"}</Toggle>
      </div>
      <div className="setting">
        <span>{t("Monitor 1/2 as a stereo pair")}</span>
        <Toggle on={val(state.routing.monitor_link.stereo_linked, false)} disabled={off} onChange={(value) => send({ type: "setSetting", key: "monitorStereoLink", value })}>LINK</Toggle>
      </div>
      {groups.map((group) => (
        <div key={group}>
          <h4>{group === "USB" ? group : t(group)}</h4>
          {SETTINGS.filter((x) => x.group === group).map((x) => {
            const on = val(s[x.field] as SV<boolean>, false);
            return (
              <div className="setting" key={x.key}>
                <span>{t(x.label)}</span>
                <Toggle pending={isPending(s[x.field] as SV<boolean>)} on={on} disabled={off} onChange={(value) => send({ type: "setSetting", key: x.key, value })}>{on ? t("ON") : t("OFF")}</Toggle>
              </div>
            );
          })}
        </div>
      ))}
      <h4>{t("Program")}</h4>
      <div className="setting">
        <span>{t("Start at login (tray only)")}</span>
        <Toggle on={!!state.autostart} onChange={(v) => api.setAutostart(v)}>{state.autostart ? t("ON") : t("OFF")}</Toggle>
      </div>
      <p className="hint">{state.tray ? t("Closing the window keeps the app in the tray. Quit from the tray menu.") : t("No tray found: closing the window quits the app.")}</p>
      <p className="hint">{t("Device name")}: {val(s.device_name, "—")}</p>
    </div>
  );
}

export default function App() {
  const state = useMixer();
  const [toast, setToast] = useState<string | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const closeAbout = useCallback(() => setAboutOpen(false), []);
  const closeInspector = useCallback(() => setTarget(null), []);
  const pick = (kind: Target["kind"], index: number) => ({
    selected: target?.kind === kind && target.index === index,
    onInspect: (rect: DOMRect) => setTarget((open) => (open?.kind === kind && open.index === index ? null : { kind, index, rect: { left: rect.left, width: rect.width, top: rect.top } })),
  });
  useEffect(() => {
    let timer = 0;
    onToast((message) => { setToast(message); window.clearTimeout(timer); timer = window.setTimeout(() => setToast(null), 4000); });
  }, []);
  // Browser preview only (handbook screenshots): ?open=input:0 | bus:0 | fx:1, ?side=1
  const loaded = !!state;
  useEffect(() => {
    if (!loaded || "__TAURI_INTERNALS__" in window) return;
    const query = new URLSearchParams(location.search);
    if (query.has("side")) setSideOpen(true);
    if (query.has("about")) setAboutOpen(true);
    const open = query.get("open")?.split(":");
    if (!open) return;
    const kind = open[0] as Target["kind"], index = Number(open[1]);
    const order = kind === "input" ? index : kind === "fx" ? 7 + index : 9 + [1, 2, 0].indexOf(index);
    const timer = window.setTimeout(() => {
      const rect = document.querySelectorAll(".strip")[order]?.getBoundingClientRect();
      if (rect) setTarget({ kind, index, rect: { left: rect.left, width: rect.width, top: rect.top } });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [loaded]);
  if (!state) return <div className="boot"><span className="spinner spinner-lg" />{t("Reflow 8 is starting …")}</div>;
  const ready = state.ready;
  return (
    <div className={`app ${ready ? "is-ready" : "is-offline"} ${isBusy(state) ? "is-busy" : ""}`}>
      <div className={`progress ${isBusy(state) ? "is-active" : ""}`} />
      <TopBar state={state} sideOpen={sideOpen} toggleSide={() => setSideOpen((v) => !v)} onAbout={() => setAboutOpen(true)} />
      <main className="desk">
        <div className="group group-inputs">
          {state.channels.map((ch, i) => <ChannelStrip key={ch.id} ch={ch} index={i} ready={ready} pick={pick("input", i)} />)}
        </div>
        <div className="group group-outputs">
          {state.effects.map((fx, i) => <FxStrip key={fx.id} fx={fx} index={i} ready={ready} state={state} pick={pick("fx", i)} />)}
          {[1, 2, 0].map((i) => <BusStrip key={state.buses[i].id} bus={state.buses[i]} index={i} ready={ready} state={state} pick={pick("bus", i)} />)}
        </div>
        <aside className={`side ${sideOpen ? "is-open" : ""}`}>
          <Snapshots state={state} />
          <Routing state={state} />
        </aside>
      </main>
      <Inspector state={state} target={target} onClose={closeInspector} />
      {aboutOpen && <About state={state} onClose={closeAbout} />}
      {state.needsPairing && (
        <div className="pairing">
          <div className="pairing-card">
            <h2><span className="spinner spinner-lg" />{t("Pairing needed")}</h2>
            <p>{t("The mixer does not know this PC (any more). This happens, for example, when a phone has been paired in the meantime.")}</p>
            <ol>
              <li>{t("Close the app on the phone")}</li>
              <li><Rich text={t("Press **MENU** on the mixer")} /></li>
              <li><Rich text={t("Choose **PAIRING** → **PAIR APP**")} /></li>
              <li>{t("Press the knob to confirm")}</li>
            </ol>
            <p className="hint">{t("The app tries again every few seconds. As soon as the mixer is in pairing mode, it continues by itself.")}</p>
            <button type="button" className="btn" onClick={api.disconnect}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {state.lastError && !ready && !state.retrying && !isBusy(state) && <div className="banner">{state.lastError}</div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
