export interface SV<T> {
  confirmed: T | null;
  pending: T | null;
  error: { message: string } | null;
  evidence: string;
}

export type InputId = "Input1" | "Input2" | "Input3" | "Input4" | "Input56" | "Input78" | "UsbBluetooth";
export type Destination = "Main" | "Monitor1" | "Monitor2" | "Fx1" | "Fx2";
export type BusId = "Main" | "Monitor1" | "Monitor2";
export type FxId = "Fx1" | "Fx2";

export interface EqBand {
  frequency_hz: SV<number>;
  gain_db: SV<number>;
  q: SV<number>;
}

export interface Channel {
  id: InputId;
  name: SV<string>;
  icon: SV<number>;
  capabilities: { gain: boolean; phase: boolean; phantom: boolean; high_pass: boolean; compressor: boolean; peq: boolean };
  gain_db: SV<number>;
  pan: SV<number>;
  muted: SV<boolean>;
  soloed: SV<boolean>;
  phase_inverted: SV<boolean>;
  phantom_48v: SV<boolean>;
  high_pass_enabled: SV<boolean>;
  high_pass_hz: SV<number>;
  compressor: { amount: SV<number> };
  eq: { enabled: SV<boolean>; bands: EqBand[] };
  route_levels: SV<number>[];
}

export interface Bus {
  id: BusId;
  master_level: SV<number>;
  muted: SV<boolean>;
  balance: SV<number> | null;
  eq: { enabled: SV<boolean>; bands: EqBand[] };
  limiter: { threshold_db: SV<number> };
  delay_ticks: SV<number>;
}

export interface Fx {
  id: FxId;
  preset: SV<number>;
  parameters: SV<number>[];
  master_level: SV<number>;
  pan: SV<number>;
  muted: SV<boolean>;
  return_to_main: SV<boolean>;
  return_to_mon1: SV<boolean>;
  return_to_mon2: SV<boolean>;
}

export interface Settings {
  bt_usb_switch: SV<boolean>;
  phones_only: SV<boolean>;
  footswitch_fx_mode: SV<boolean>;
  device_name: SV<string>;
  usb_streaming: SV<boolean>;
  monitor_routing: SV<string | { Unknown: number }>;
  input56_from_usb12: SV<boolean>;
  input78_from_usb34: SV<boolean>;
  main_minus_10_dbv: SV<boolean>;
  monitor_minus_10_dbv: SV<boolean>;
  monitor_post_fader: SV<boolean>;
  device_linked_selection: SV<boolean>;
}

export interface MixerState {
  session: string;
  ready: boolean;
  demo: boolean;
  disconnecting?: boolean;
  retrying?: boolean;
  needsPairing?: boolean;
  autostart?: boolean;
  tray?: boolean;
  message: string;
  lastError: string | null;
  channels: Channel[];
  buses: Bus[];
  effects: Fx[];
  routing: {
    headphones: { source: SV<string>; tap_point: SV<string> };
    monitor_link: { stereo_linked: SV<boolean> };
    settings: Settings;
  };
  snapshots: { device_slots: { slot: number; name: SV<string> }[]; last_loaded: SV<number | null> };
  headphoneVolumeDb: SV<number>;
  tempoBpm: SV<number>;
  meterDestination: Destination;
}

export interface Meters {
  inputs: (number | null)[];
  reduction: (number | null)[];
  buses: (number | null)[];
  effects: (number | null)[];
}

export const INPUTS: InputId[] = ["Input1", "Input2", "Input3", "Input4", "Input56", "Input78", "UsbBluetooth"];
export const DESTS: Destination[] = ["Main", "Monitor1", "Monitor2", "Fx1", "Fx2"];
export const DEST_LABEL: Record<Destination, string> = { Main: "MAIN", Monitor1: "MON 1", Monitor2: "MON 2", Fx1: "FX 1", Fx2: "FX 2" };
export const DEST_COLOR: Record<Destination, string> = {
  Main: "var(--c-main)", Monitor1: "var(--c-mon1)", Monitor2: "var(--c-mon2)", Fx1: "var(--c-fx1)", Fx2: "var(--c-fx2)",
};
export const INPUT_LABEL: Record<InputId, string> = {
  Input1: "1", Input2: "2", Input3: "3", Input4: "4", Input56: "5/6", Input78: "7/8", UsbBluetooth: "USB/BT",
};
export const INPUT_KIND: Record<InputId, string> = {
  Input1: "XLR", Input2: "XLR", Input3: "Combo", Input4: "Combo", Input56: "Stereo", Input78: "Stereo", UsbBluetooth: "Digital",
};

export const FX_PRESETS: Record<FxId, string[]> = {
  Fx1: ["Ambience", "Perc-Rev1", "Perc-Rev2", "Guit-Rev1", "Guit-Rev2", "Chamber", "Room", "Concert", "Church", "Cathedral", "Temple", "Stadium", "Flanger", "Soft Chor", "Warm Chor", "Deep Chor"],
  Fx2: ["Delay 1/1", "Delay 1/2", "Delay 1/3", "Delay 2/1", "Echo 1/1", "Echo 1/2", "Echo 1/3", "Echo 2/1", "Wide Echo", "Ping Pong", "Ping P 1/3", "Ping P R>L", "Flanger", "Soft Chor", "Warm Chor", "Deep Chor"],
};

export function val<T>(sv: SV<T> | null | undefined, fallback: T): T {
  if (!sv) return fallback;
  return (sv.pending ?? sv.confirmed ?? fallback) as T;
}

/** Per preset: name of parameter 1 (0..100) and the two positions of the switch (parameter 2). The short names match the ones FLOW 8 users know from the vendor app. */
const REVERB = (p1: string, a: string, b: string) => ({ p1, a, b });
export const FX_PARAMS: Record<FxId, { p1: string; a: string; b: string }[]> = {
  Fx1: [
    REVERB("Decay", "Instrument", "Vocal"), REVERB("Decay", "Dull", "Bright"), REVERB("Decay", "Dull", "Bright"),
    REVERB("Decay", "Less Bass", "More Bass"), REVERB("Decay", "Less Bass", "More Bass"), REVERB("Decay", "Pre-D Off", "Pre-D On"),
    REVERB("Decay", "Instrument", "Vocal"), REVERB("Decay", "Instrument", "Vocal"), REVERB("Decay", "Instrument", "Vocal"),
    REVERB("Decay", "Small", "Large"), REVERB("Decay", "Pre-D Off", "Pre-D On"), REVERB("Decay", "Pre-D Off", "Pre-D On"),
    REVERB("Mod Speed", "Mono", "Stereo"), REVERB("Density", "Trem Off", "Trem On"), REVERB("Density", "Trem Off", "Trem On"), REVERB("Density", "Trem Off", "Trem On"),
  ],
  Fx2: [
    REVERB("Feedback", "Dull", "Bright"), REVERB("Feedback", "Dull", "Bright"), REVERB("Feedback", "Dull", "Bright"), REVERB("Feedback", "Dull", "Bright"),
    REVERB("Filter", "Soft", "Strong"), REVERB("Filter", "Soft", "Strong"), REVERB("Filter", "Soft", "Strong"), REVERB("Filter", "Soft", "Strong"),
    REVERB("Filter", "Wide", "Narrow"), REVERB("Filter", "Wide", "Narrow"), REVERB("Filter", "Wide", "Narrow"), REVERB("Filter", "Wide", "Narrow"),
    REVERB("Mod Speed", "Mono", "Stereo"), REVERB("Density", "Trem Off", "Trem On"), REVERB("Density", "Trem Off", "Trem On"), REVERB("Density", "Trem Off", "Trem On"),
  ],
};

export const isPending = (sv: SV<unknown> | null | undefined) => !!sv && sv.pending !== null;
