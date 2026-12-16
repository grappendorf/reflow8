import { useSyncExternalStore } from "react";
import type { Meters, MixerState, SV } from "./types";
import { INPUTS } from "./types";
import { t } from "./i18n";
import { normToDb as normToDbMock } from "./units";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let state: MixerState | null = null;
const listeners = new Set<() => void>();
export const meters: Meters = { inputs: [], reduction: [], buses: [], effects: [] };

function setState(next: MixerState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useMixer(): MixerState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
let invoke: Invoke = async () => undefined;

let toast: (message: string) => void = () => {};
export function onToast(handler: (message: string) => void) {
  toast = handler;
}

export async function init() {
  if (!isTauri) {
    startMock();
    return;
  }
  const core = await import("@tauri-apps/api/core");
  const event = await import("@tauri-apps/api/event");
  invoke = core.invoke as Invoke;
  await event.listen<string>("flow8-state", (e) => setState(JSON.parse(e.payload)));
  await event.listen<string>("flow8-meters", (e) => Object.assign(meters, JSON.parse(e.payload)));
  setState((await invoke("get_state")) as MixerState);
}

export type Command = { type: string } & Record<string, unknown>;

export function send(command: Command) {
  if (!isTauri) return mockApply(command);
  invoke("dispatch", { command }).catch((e) => toast(String(e)));
}

// Continuous controls: keep only the newest value per control and send once per frame.
const queued = new Map<string, Command>();
let scheduled = false;
export function sendThrottled(key: string, command: Command) {
  queued.set(key, command);
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    const batch = [...queued.values()];
    queued.clear();
    batch.forEach(send);
  });
}

export const api = {
  connect: () => invoke("connect").catch((e) => toast(String(e))),
  disconnect: () => invoke("disconnect").catch((e) => toast(String(e))),
  setDemo: (enabled: boolean) => invoke("set_demo", { enabled }).catch((e) => toast(String(e))),
  pointer: (down: boolean) => void invoke("pointer", { down }).catch(() => {}),
  setAutostart: (enabled: boolean) => invoke("set_autostart", { enabled }).catch((e) => toast(String(e))),
  showMain: () => void invoke("show_main").catch(() => {}),
  hideMini: () => void invoke("hide_mini").catch(() => {}),
  about: async (): Promise<{ version: string; handbook: boolean }> =>
    isTauri ? ((await invoke("about")) as { version: string; handbook: boolean }) : { version: "0.1.0", handbook: true },
  openHandbook: () => invoke("open_handbook").catch((e) => toast(String(e))),
};

// ---------- Browser-only mock so the UI can be developed without the Tauri shell ----------

const sv = <T,>(v: T): SV<T> => ({ confirmed: v, pending: null, error: null, evidence: "Synthetic" });

function startMock() {
  const names = ["Vocal", t("Guitar"), "Synth L", "Synth R", "Keys", "Drums", "PC"];
  const bands = (fs: number[]) => fs.map((f) => ({ frequency_hz: sv(f), gain_db: sv(0), q: sv(1) }));
  const mock: MixerState = {
    session: "Ready", ready: true, demo: true, message: t("Browser preview"), lastError: null,
    channels: INPUTS.map((id, i) => ({
      id, name: sv(names[i]), icon: sv(0),
      capabilities: { gain: i < 6, phase: i < 6, phantom: i < 2, high_pass: i < 6, compressor: i < 6, peq: i < 6 },
      gain_db: sv(i * 4), pan: sv((i - 3) / 6), muted: sv(i === 5), soloed: sv(false),
      phase_inverted: sv(false), phantom_48v: sv(i === 0), high_pass_enabled: sv(i < 2), high_pass_hz: sv(80),
      compressor: { amount: sv(i * 0.12) },
      eq: { enabled: sv(true), bands: bands([80, 400, 2500, 10000]).map((b, k) => ({ ...b, gain_db: sv(((i + k) % 4) * 2 - 3) })) },
      route_levels: [0.72, 0.4, 0.3, 0.25, 0.1].map((v, k) => sv(Math.max(0, v - i * 0.03 * (k + 1)))),
    })),
    buses: (["Main", "Monitor1", "Monitor2"] as const).map((id, i) => ({
      id, master_level: sv(0.7 - i * 0.1), muted: sv(false), balance: i === 0 ? sv(0) : null,
      eq: { enabled: sv(true), bands: bands([62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]).map((b, k) => ({ ...b, gain_db: sv(Math.sin(k + i) * 4) })) },
      limiter: { threshold_db: sv(-3) }, delay_ticks: sv(0),
    })),
    effects: (["Fx1", "Fx2"] as const).map((id, i) => ({
      id, preset: sv(5 + i * 4), parameters: [sv(120), sv(0), sv(0)], master_level: sv(0.6), pan: sv(0), muted: sv(false),
      return_to_main: sv(true), return_to_mon1: sv(i === 0), return_to_mon2: sv(false),
    })),
    routing: {
      headphones: { source: sv("Main"), tap_point: sv("PostFader") },
      monitor_link: { stereo_linked: sv(false) },
      settings: {
        bt_usb_switch: sv(false), phones_only: sv(false), footswitch_fx_mode: sv(true), device_name: sv("FLOW 8"),
        usb_streaming: sv(false), monitor_routing: sv("MonitorMix"), input56_from_usb12: sv(false), input78_from_usb34: sv(false),
        main_minus_10_dbv: sv(false), monitor_minus_10_dbv: sv(false), monitor_post_fader: sv(false), device_linked_selection: sv(false),
      },
    },
    snapshots: {
      device_slots: Array.from({ length: 15 }, (_, i) => ({ slot: i, name: sv(i < 4 ? [t("Rehearsal"), "Live", t("Recording"), "Podcast"][i] : "") })),
      last_loaded: sv(1),
    },
    headphoneVolumeDb: sv(-12), tempoBpm: sv(120), meterDestination: "Main",
  };
  // Preview a waiting state in the browser: http://localhost:1420/?session=Handshaking
  const session = new URLSearchParams(location.search).get("session");
  if (session) Object.assign(mock, { session, ready: false, demo: false, message: t("Signing in to the mixer …") });
  // More preview switches for the handbook screenshots (handbook/screens.mjs).
  const query = new URLSearchParams(location.search);
  if (query.has("pairing")) Object.assign(mock, { session: "Error", ready: false, demo: false, needsPairing: true, retrying: true, message: t("Pairing needed – choose PAIR APP on the mixer") });
  if (query.has("live")) Object.assign(mock, { demo: false, message: t("Connected"), tray: true });
  setState(mock);
  const t0 = performance.now();
  setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    meters.inputs = INPUTS.map((_, i) => -38 + 30 * Math.abs(Math.sin(t * (1 + i * 0.23) + i)));
    meters.reduction = INPUTS.map(() => 0);
    meters.buses = [-14 + 10 * Math.sin(t * 1.7), null, null];
    meters.effects = [null, null];
  }, 60);
}

function mockApply(c: Command) {
  if (!state) return;
  const s: MixerState = structuredClone(state);
  const ch = s.channels.find((x) => x.id === (c.input ?? c.source));
  const bus = s.buses.find((x) => x.id === (c.bus ?? c.destination));
  const fx = s.effects.find((x) => x.id === (c.fx ?? c.destination));
  const di = ["Main", "Monitor1", "Monitor2", "Fx1", "Fx2"].indexOf(c.destination as string);
  switch (c.type) {
    case "setRouteLevel": if (ch) ch.route_levels[di] = sv(c.normalized as number); break;
    case "setDestinationMaster": (bus ?? fx)!.master_level = sv(c.normalized as number); break;
    case "setMute": if (ch) ch.muted = sv(c.enabled as boolean); break;
    case "setSolo": if (ch) ch.soloed = sv(c.enabled as boolean); break;
    case "setPan": if (ch) ch.pan = sv(c.value as number); break;
    case "setGain": if (ch) ch.gain_db = sv(c.db as number); break;
    case "setPhantom": if (ch) ch.phantom_48v = sv(c.enabled as boolean); break;
    case "setPhase": if (ch) ch.phase_inverted = sv(c.inverted as boolean); break;
    case "setCompressorAmount": if (ch) ch.compressor.amount = sv(c.amount as number); break;
    case "setHighPass": if (ch) { ch.high_pass_enabled = sv(c.enabled as boolean); ch.high_pass_hz = sv(c.frequencyHz as number); } break;
    case "setPeqBand": if (ch) ch.eq.bands[c.band as number] = { frequency_hz: sv(c.frequencyHz as number), gain_db: sv(c.gainDb as number), q: sv(c.q as number) }; break;
    case "setGeqBand": if (bus) bus.eq.bands[c.band as number].gain_db = sv(c.gainDb as number); break;
    case "setLimiter": if (bus) bus.limiter.threshold_db = sv(c.thresholdDb as number); break;
    case "setBusBalance": if (bus?.balance) bus.balance = sv(c.value as number); break;
    case "setBusMute": if (bus) bus.muted = sv(c.enabled as boolean); break;
    case "setFxMute": if (fx) fx.muted = sv(c.enabled as boolean); break;
    case "setFxPreset": if (fx) fx.preset = sv(c.preset as number); break;
    case "setFxSetup": if (fx) { fx.parameters = (c.values as number[]).map(sv); fx.return_to_main = sv(c.returnToMain as boolean); fx.return_to_mon1 = sv(c.returnToMon1 as boolean); fx.return_to_mon2 = sv(c.returnToMon2 as boolean); } break;
    case "setHeadphoneVolume": s.headphoneVolumeDb = sv(normToDbMock(c.normalized as number)); break;
    case "setTempo": s.tempoBpm = sv(c.bpm as number); break;
    case "loadSnapshot": s.snapshots.last_loaded = sv(c.slot as number); break;
    case "setMeterDestination": s.meterDestination = c.destination as MixerState["meterDestination"]; break;
    case "setSetting": {
      const key = (c.key as string).replace(/[A-Z0-9]+/g, (m) => "_" + m.toLowerCase()) as keyof MixerState["routing"]["settings"];
      if (key in s.routing.settings) (s.routing.settings as unknown as Record<string, unknown>)[key] = sv(c.value);
      break;
    }
  }
  setState(s);
}
