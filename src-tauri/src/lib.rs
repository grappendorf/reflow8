//! Tauri shell: owns the mixer store and BLE runtime, pushes state to the
//! web UI and turns UI intents into semantic mixer commands.
//!
//! The session and queue handling in `Engine` follows the desktop client of
//! "FLOW 8 PC Controller" by NanamiKite (GPL-3.0-only), partly line by line.

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use flow8_ble::{DeviceCommand, DeviceEvent, DeviceRuntime, SessionPhase};
use flow8_core::{Flow8Store, KnownSetting, MuteTarget, SemanticCommand, SessionState};
use flow8_model::{
    EvidenceStatus, FxId, InputId, MeterState, MixBusId, MixDestination, MonitorRoutingSource,
    StateValue,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

mod i18n;
mod tray;

use i18n::tr;

const TICK: Duration = Duration::from_millis(16);
const RETRY_AFTER: Duration = Duration::from_secs(4);
/// The mixer answers a known PC within a second; silence this long means no.
const SIGN_IN_PATIENCE: Duration = Duration::from_secs(10);

/// Marker file: this PC has completed a session with the mixer before.
fn paired_marker() -> Option<std::path::PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|value| !value.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".config")))?;
    Some(base.join("reflow8").join("paired"))
}

fn was_paired() -> bool {
    paired_marker().is_some_and(|path| path.exists())
}

fn remember_paired() {
    if let Some(path) = paired_marker() {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, b"1\n");
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum UiCommand {
    SetGain { input: InputId, db: f32 },
    SetRouteLevel { source: InputId, destination: MixDestination, normalized: f32 },
    SetDestinationMaster { destination: MixDestination, normalized: f32 },
    SetHeadphoneVolume { normalized: f32 },
    SetPan { input: InputId, value: f32 },
    SetBusBalance { bus: MixBusId, value: f32 },
    SetFxPan { fx: FxId, value: f32 },
    SetMute { input: InputId, enabled: bool },
    SetSolo { input: InputId, enabled: bool },
    SetPhase { input: InputId, inverted: bool },
    SetPhantom { input: InputId, enabled: bool },
    SetHighPass { input: InputId, enabled: bool, frequency_hz: u16 },
    SetPeqBand { input: InputId, band: u8, frequency_hz: u16, q: f32, gain_db: f32 },
    SetGeqBand { bus: MixBusId, band: u8, frequency_hz: u16, q: f32, gain_db: f32 },
    SetCompressorAmount { input: InputId, amount: f32 },
    SetLimiter { bus: MixBusId, threshold_db: f32 },
    SetLabel { input: InputId, icon: u16, name: String },
    SetBusMute { bus: MixBusId, enabled: bool },
    SetFxMute { fx: FxId, enabled: bool },
    SetFxSetup {
        fx: FxId,
        values: [u8; 3],
        return_to_main: bool,
        return_to_mon1: bool,
        return_to_mon2: bool,
    },
    SetFxPreset { fx: FxId, preset: u8 },
    SetTempo { bpm: u16 },
    SetDelay { bus: MixBusId, ticks: u32 },
    SetSetting { key: String, value: Value },
    SaveSnapshot { slot: u8, name: String },
    LoadSnapshot { slot: u8 },
    DeleteSnapshot { slot: u8 },
    RenameSnapshot { slot: u8, name: String },
    SetMeterDestination { destination: MixDestination },
    RequestFullState,
    RequestSnapshotNames,
}

fn setting(key: &str, value: &Value) -> Result<KnownSetting, String> {
    let flag = || value.as_bool().ok_or_else(|| format!("{key}: expected a boolean"));
    Ok(match key {
        "btUsbSwitch" => KnownSetting::BtUsbSwitch(flag()?),
        "phonesOnly" => KnownSetting::PhonesOnly(flag()?),
        "footswitchFxMode" => KnownSetting::FootswitchFxMode(flag()?),
        "deviceName" => KnownSetting::DeviceName(
            value.as_str().ok_or("deviceName: expected a string")?.to_owned(),
        ),
        "usbStreaming" => KnownSetting::UsbStreaming(flag()?),
        "monitorRouting" => KnownSetting::MonitorRouting(match value.as_str() {
            Some("MonitorMix") => MonitorRoutingSource::MonitorMix,
            Some("Usb12") => MonitorRoutingSource::Usb12,
            Some("Usb34") => MonitorRoutingSource::Usb34,
            _ => return Err("monitorRouting: unknown source".into()),
        }),
        "input56FromUsb12" => KnownSetting::Input56FromUsb12(flag()?),
        "input78FromUsb34" => KnownSetting::Input78FromUsb34(flag()?),
        "monitorStereoLink" => KnownSetting::MonitorStereoLink(flag()?),
        "headphonesUseMonitor" => KnownSetting::HeadphonesUseMonitor(flag()?),
        "headphonesPostFader" => KnownSetting::HeadphonesPostFader(flag()?),
        "mainMinus10Dbv" => KnownSetting::MainMinus10Dbv(flag()?),
        "monitorMinus10Dbv" => KnownSetting::MonitorMinus10Dbv(flag()?),
        "monitorPostFader" => KnownSetting::MonitorPostFader(flag()?),
        "deviceLinkedSelection" => KnownSetting::DeviceLinkedSelection(flag()?),
        other => return Err(format!("unknown setting {other}")),
    })
}

struct Engine {
    store: Flow8Store,
    runtime: DeviceRuntime,
    demo: bool,
    message: String,
    last_error: Option<String>,
    session_generation: Option<u64>,
    state_sync_applied: bool,
    labels_requested: bool,
    snapshots_requested: bool,
    meter_requested: Option<MixDestination>,
    disconnecting: bool,
    /// Keep trying to (re)connect until the user says stop.
    auto: bool,
    retry_at: Option<Instant>,
    /// The mixer refused our sign-in: it does not know this PC (any more).
    needs_pairing: bool,
    /// Whether the mixer said it is in pairing mode in its last greeting.
    mixer_pairing_mode: bool,
    sign_in_since: Option<Instant>,
    last_tick: Instant,
    last_state_json: String,
    last_meters_json: String,
}

impl Engine {
    fn new() -> Self {
        Self {
            store: Flow8Store::disconnected(),
            runtime: DeviceRuntime::spawn(),
            demo: false,
            message: tr("Not connected", "Nicht verbunden").into(),
            last_error: None,
            session_generation: None,
            state_sync_applied: false,
            labels_requested: false,
            snapshots_requested: false,
            meter_requested: None,
            disconnecting: false,
            auto: false,
            retry_at: None,
            needs_pairing: false,
            mixer_pairing_mode: false,
            sign_in_since: None,
            last_tick: Instant::now(),
            last_state_json: String::new(),
            last_meters_json: String::new(),
        }
    }

    fn ready(&self) -> bool {
        self.demo || (self.store.state.session == SessionState::Ready && !self.disconnecting)
    }

    fn reset_requests(&mut self) {
        self.labels_requested = false;
        self.snapshots_requested = false;
        self.meter_requested = None;
    }

    fn dispatch(&mut self, command: UiCommand) -> Result<(), String> {
        if !self.ready() {
            return Err(tr("The mixer is not ready yet", "Mixer ist noch nicht bereit").into());
        }
        let semantic = match command {
            UiCommand::SetGain { input, db } => SemanticCommand::SetGain { input, db },
            UiCommand::SetRouteLevel { source, destination, normalized } => {
                SemanticCommand::SetRouteLevel { source, destination, normalized }
            }
            UiCommand::SetDestinationMaster { destination, normalized } => {
                SemanticCommand::SetDestinationMaster { destination, normalized }
            }
            UiCommand::SetHeadphoneVolume { normalized } => {
                SemanticCommand::SetHeadphoneVolume { normalized }
            }
            UiCommand::SetPan { input, value } => SemanticCommand::SetPan { input, value },
            UiCommand::SetBusBalance { bus, value } => SemanticCommand::SetBusBalance { bus, value },
            UiCommand::SetFxPan { fx, value } => SemanticCommand::SetFxPan { fx, value },
            UiCommand::SetMute { input, enabled } => SemanticCommand::SetMute { input, enabled },
            UiCommand::SetSolo { input, enabled } => SemanticCommand::SetSolo { input, enabled },
            UiCommand::SetPhase { input, inverted } => SemanticCommand::SetPhase { input, inverted },
            UiCommand::SetPhantom { input, enabled } => {
                SemanticCommand::SetPhantom { input, enabled }
            }
            UiCommand::SetHighPass { input, enabled, frequency_hz } => {
                SemanticCommand::SetHighPass { input, enabled, frequency_hz }
            }
            UiCommand::SetPeqBand { input, band, frequency_hz, q, gain_db } => {
                SemanticCommand::SetPeqBand { input, band, frequency_hz, q, gain_db }
            }
            UiCommand::SetGeqBand { bus, band, frequency_hz, q, gain_db } => {
                SemanticCommand::SetGeqBand { bus, band, frequency_hz, q, gain_db }
            }
            UiCommand::SetCompressorAmount { input, amount } => {
                SemanticCommand::SetCompressorAmount { input, amount }
            }
            UiCommand::SetLimiter { bus, threshold_db } => {
                SemanticCommand::SetLimiter { bus, threshold_db }
            }
            UiCommand::SetLabel { input, icon, name } => {
                SemanticCommand::SetLabel { input, icon, name }
            }
            UiCommand::SetBusMute { bus, enabled } => SemanticCommand::SetMuteTarget {
                target: MuteTarget::Bus(bus),
                enabled,
            },
            UiCommand::SetFxMute { fx, enabled } => SemanticCommand::SetMuteTarget {
                target: MuteTarget::Fx(fx),
                enabled,
            },
            UiCommand::SetFxSetup { fx, values, return_to_main, return_to_mon1, return_to_mon2 } => {
                SemanticCommand::SetFxSetup {
                    fx,
                    values,
                    return_to_main,
                    return_to_mon1,
                    return_to_mon2,
                }
            }
            UiCommand::SetFxPreset { fx, preset } => SemanticCommand::SetFxPreset { fx, preset },
            UiCommand::SetTempo { bpm } => SemanticCommand::SetTempo { bpm },
            UiCommand::SetDelay { bus, ticks } => SemanticCommand::SetDelay { bus, ticks },
            UiCommand::SetSetting { key, value } => {
                SemanticCommand::SetSetting(setting(&key, &value)?)
            }
            UiCommand::SaveSnapshot { slot, name } => SemanticCommand::SaveSnapshot { slot, name },
            UiCommand::LoadSnapshot { slot } => SemanticCommand::LoadSnapshot { slot },
            UiCommand::DeleteSnapshot { slot } => SemanticCommand::DeleteSnapshot { slot },
            UiCommand::RenameSnapshot { slot, name } => {
                SemanticCommand::RenameSnapshot { slot, name }
            }
            UiCommand::SetMeterDestination { destination } => {
                self.store.state.selected_destination = destination;
                return Ok(());
            }
            UiCommand::RequestFullState => SemanticCommand::RequestFullState,
            UiCommand::RequestSnapshotNames => SemanticCommand::RequestSnapshotNames,
        };
        self.store.dispatch(semantic).map_err(|error| error.to_string())
    }

    fn apply_rx(&mut self, command: flow8_protocol::RxCommand, ack: Option<(u64, u64)>) {
        match self.store.apply_rx(command, EvidenceStatus::VerifiedFromDevice) {
            Err(error) => self.message = format!("{}: {error}", tr("Could not read the mixer data", "Gerätedaten nicht verstanden")),
            Ok(()) => {
                if let Some((generation, revision)) = ack {
                    self.state_sync_applied = true;
                    if let Err(error) = self
                        .runtime
                        .send(DeviceCommand::StateApplied { generation, revision })
                    {
                        self.fail(error);
                    }
                }
            }
        }
    }

    fn fail(&mut self, error: String) {
        self.disconnecting = false;
        self.session_generation = None;
        self.state_sync_applied = false;
        self.reset_requests();
        self.store.clear_pending(&error);
        self.store.apply_session_phase(SessionState::Error);
        self.sign_in_since = None;
        if self.auto {
            self.retry_at = Some(Instant::now() + RETRY_AFTER);
            self.message = if self.needs_pairing {
                tr("Pairing needed – choose PAIR APP on the mixer", "Kopplung nötig – am Mixer PAIR APP wählen").into()
            } else {
                tr("Mixer not reachable – trying again …", "Mixer nicht erreichbar – neuer Versuch gleich …").into()
            };
        } else {
            self.message = format!("{}: {error}", tr("Connection failed", "Verbindung fehlgeschlagen"));
        }
        self.last_error = Some(error);
    }

    /// The mixer turned us away during sign-in. Hang up, tell the user what to
    /// do at the mixer, and keep knocking so it continues by itself afterwards.
    fn pairing_rejected(&mut self) {
        self.needs_pairing = true;
        self.sign_in_since = None;
        self.session_generation = None;
        self.state_sync_applied = false;
        self.reset_requests();
        self.store.clear_pending("Pairing required");
        let _ = self.runtime.send(DeviceCommand::Disconnect);
        self.store.apply_session_phase(SessionState::Error);
        self.auto = true;
        self.retry_at = Some(Instant::now() + RETRY_AFTER);
        self.last_error = None;
        self.message = tr("Pairing needed – choose PAIR APP on the mixer", "Kopplung nötig – am Mixer PAIR APP wählen").into();
    }

    fn signing_in(&self) -> bool {
        !self.state_sync_applied
            && matches!(
                self.store.state.session,
                SessionState::Handshaking | SessionState::StateSyncing
            )
    }

    fn start_connect(&mut self) -> Result<(), String> {
        self.retry_at = None;
        self.last_error = None;
        self.sign_in_since = None;
        self.store.apply_session_phase(SessionState::Scanning);
        self.message = if self.needs_pairing {
            tr("Pairing needed – trying again …", "Kopplung nötig – versuche es erneut …").into()
        } else {
            tr("Searching for the mixer …", "Suche Mixer …").into()
        };
        self.runtime.send(DeviceCommand::Connect)
    }

    fn poll(&mut self) {
        while let Some(event) = self.runtime.try_recv() {
            if self.demo {
                continue;
            }
            match event {
                DeviceEvent::SessionStarted(generation) => {
                    self.session_generation = Some(generation);
                    self.state_sync_applied = false;
                    self.store.clear_pending("New device session");
                    self.reset_requests();
                }
                DeviceEvent::Phase(phase) => {
                    if matches!(phase, SessionPhase::Disconnected | SessionPhase::Error) {
                        self.disconnecting = false;
                        self.session_generation = None;
                        self.state_sync_applied = false;
                        // Link lost (mixer off, out of range): try again on our own.
                        if self.auto && self.retry_at.is_none() {
                            self.retry_at = Some(Instant::now() + RETRY_AFTER);
                        }
                    }
                    if phase != SessionPhase::Ready {
                        self.reset_requests();
                    }
                    if phase == SessionPhase::Ready && !self.state_sync_applied {
                        let _ = self.runtime.send(DeviceCommand::Disconnect);
                        self.fail(tr("The mixer reports ready but sent no complete state", "Mixer meldet bereit, aber ohne vollständigen Zustand").into());
                        continue;
                    }
                    if phase == SessionPhase::Ready {
                        self.last_error = None;
                        self.retry_at = None;
                        self.needs_pairing = false;
                        remember_paired();
                    }
                    self.sign_in_since = matches!(
                        phase,
                        SessionPhase::Handshaking | SessionPhase::StateSyncing
                    )
                    .then(|| self.sign_in_since.unwrap_or_else(Instant::now));
                    self.store.apply_session_phase(core_phase(phase));
                    self.message = if self.needs_pairing {
                        tr("Pairing needed – choose PAIR APP on the mixer", "Kopplung nötig – am Mixer PAIR APP wählen").into()
                    } else if self.retry_at.is_some() {
                        tr("Connection lost – trying again …", "Verbindung verloren – neuer Versuch gleich …").into()
                    } else {
                        phase_text(phase).into()
                    };
                }
                DeviceEvent::Received(command) => {
                    if let flow8_protocol::RxCommand::HandshakeHost { pairing_any, .. } = &command {
                        self.mixer_pairing_mode = *pairing_any;
                    }
                    self.apply_rx(command, None)
                }
                DeviceEvent::MixerState { generation, revision, state } => {
                    if self.session_generation == Some(generation) {
                        self.apply_rx(
                            flow8_protocol::RxCommand::MixerState(state),
                            Some((generation, revision)),
                        );
                    }
                }
                DeviceEvent::CommandFailed { id, error } => {
                    self.store.command_failed(id, &error);
                    self.message = format!("{}: {error}", tr("Command failed", "Befehl fehlgeschlagen"));
                }
                DeviceEvent::CommandWriting { id } => self.store.command_started(id),
                DeviceEvent::ProtocolWarning(warning) => {
                    eprintln!("[reflow8] protocol warning: {warning}");
                }
                DeviceEvent::CommandError(error) => {
                    // A write refused while signing in is the mixer saying
                    // "I do not know you": our id is not on its list.
                    if self.signing_in() {
                        eprintln!("[reflow8] sign-in refused by the mixer: {error}");
                        self.pairing_rejected();
                    } else {
                        self.message = format!("{}: {error}", tr("Command failed", "Befehl fehlgeschlagen"));
                    }
                }
                DeviceEvent::Error(error) => self.fail(error),
                DeviceEvent::ConnectionStage(_)
                | DeviceEvent::ScanResults(_)
                | DeviceEvent::RawRx(_)
                | DeviceEvent::RawTx(_)
                | DeviceEvent::FrameWritten { .. }
                | DeviceEvent::WriteMode(_)
                | DeviceEvent::Backend(_)
                | DeviceEvent::Mtu(_) => {}
            }
        }

        let now = Instant::now();
        let elapsed = now.saturating_duration_since(self.last_tick).as_secs_f32();
        self.last_tick = now;

        if self.demo {
            self.store.tick_simulator(elapsed.min(0.25));
            self.store.queue.clear();
            return;
        }

        if self.auto
            && self.retry_at.is_some_and(|at| now >= at)
            && matches!(
                self.store.state.session,
                SessionState::Disconnected | SessionState::Error
            )
        {
            if let Err(error) = self.start_connect() {
                self.auto = false;
                self.message = error;
            }
        }

        if self.signing_in() && self.sign_in_since.is_some_and(|since| now - since > SIGN_IN_PATIENCE) {
            eprintln!("[reflow8] no answer to the sign-in; treating it as not paired");
            self.pairing_rejected();
        }

        if self.store.expire_pending(now) {
            self.message = tr("The mixer did not confirm some changes", "Einige Änderungen hat der Mixer nicht bestätigt").into();
        }

        if self.ready() {
            if !self.labels_requested {
                self.labels_requested =
                    self.store.dispatch(SemanticCommand::RequestChannelLabels).is_ok();
            }
            if !self.snapshots_requested {
                self.snapshots_requested =
                    self.store.dispatch(SemanticCommand::RequestSnapshotNames).is_ok();
            }
            let destination = self.store.state.selected_destination;
            if self.meter_requested != Some(destination)
                && self.store.dispatch(SemanticCommand::RequestMeters { destination }).is_ok()
            {
                self.meter_requested = Some(destination);
            }
        }

        if self.disconnecting {
            return;
        }
        while let Some((id, command)) = self.store.queue.front_protocol_tracked() {
            match self.runtime.send(DeviceCommand::SendTracked {
                id,
                generation: self.session_generation.unwrap_or_default(),
                command,
            }) {
                Ok(()) => {
                    let _ = self.store.queue.pop_tracked();
                }
                Err(error) if error.starts_with("BLE user command queue is full") => break,
                Err(error) => {
                    let _ = self.store.queue.pop_tracked();
                    self.store.command_failed(id, &error);
                    self.message = error;
                }
            }
        }
    }

    /// Everything except meters; meters travel in their own small event.
    fn state_json(&self) -> Value {
        let mut state = self.store.state.clone();
        let blank = || MeterState {
            level_db: StateValue::unknown(),
            peak_db: StateValue::unknown(),
            gain_reduction_db: StateValue::unknown(),
            clipping: StateValue::unknown(),
        };
        for channel in &mut state.channels {
            channel.meter = blank();
        }
        for bus in &mut state.buses {
            bus.meter = blank();
        }
        for effect in &mut state.effects {
            effect.meter = blank();
        }
        json!({
            "session": format!("{:?}", state.session),
            "ready": self.ready(),
            "demo": self.demo,
            "disconnecting": self.disconnecting,
            "retrying": self.auto && self.retry_at.is_some(),
            "needsPairing": self.needs_pairing,
            "mixerPairingMode": self.mixer_pairing_mode,
            "autostart": tray::autostart_enabled(),
            "tray": tray::TRAY_ACTIVE.load(std::sync::atomic::Ordering::Acquire),
            "message": self.message,
            "lastError": self.last_error,
            "channels": state.channels,
            "buses": state.buses,
            "effects": state.effects,
            "routing": state.routing,
            "snapshots": state.snapshots,
            "headphoneVolumeDb": state.headphone_volume_db,
            "tempoBpm": state.global_tempo_bpm,
            "deviceSelectedOutput": state.device_selected_output,
            "meterDestination": state.selected_destination,
        })
    }

    fn summary(&self) -> tray::Summary {
        let main = &self.store.state.buses[0];
        tray::Summary {
            status: self.message.clone(),
            ready: self.ready(),
            main_muted: main.muted.effective().copied().unwrap_or(false),
            main_db: main
                .master_level
                .effective()
                .and_then(|n| flow8_protocol::normalized_to_fader_db(*n))
                .map(|db| (db * 2.0).round() / 2.0),
        }
    }

    fn meters_json(&self) -> Value {
        let state = &self.store.state;
        let level = |meter: &MeterState| meter.level_db.confirmed;
        json!({
            "inputs": state.channels.iter().map(|c| level(&c.meter)).collect::<Vec<_>>(),
            "reduction": state.channels.iter()
                .map(|c| c.meter.gain_reduction_db.confirmed).collect::<Vec<_>>(),
            "buses": state.buses.iter().map(|b| level(&b.meter)).collect::<Vec<_>>(),
            "effects": state.effects.iter().map(|e| level(&e.meter)).collect::<Vec<_>>(),
        })
    }
}

fn core_phase(phase: SessionPhase) -> SessionState {
    match phase {
        SessionPhase::Disconnected => SessionState::Disconnected,
        SessionPhase::Scanning => SessionState::Scanning,
        SessionPhase::Connecting => SessionState::Connecting,
        SessionPhase::GattReady => SessionState::GattReady,
        SessionPhase::RxArming => SessionState::RxArming,
        SessionPhase::Handshaking => SessionState::Handshaking,
        SessionPhase::StateSyncing => SessionState::StateSyncing,
        SessionPhase::Ready => SessionState::Ready,
        SessionPhase::Error => SessionState::Error,
    }
}

fn phase_text(phase: SessionPhase) -> &'static str {
    match phase {
        SessionPhase::Disconnected => tr("Not connected", "Nicht verbunden"),
        SessionPhase::Scanning => tr("Searching for the mixer …", "Suche Mixer …"),
        SessionPhase::Connecting => tr("Connecting …", "Verbinde …"),
        SessionPhase::GattReady => tr("Connected, setting up the channel …", "Verbunden, richte Kanal ein …"),
        SessionPhase::RxArming => tr("Waiting for the mixer …", "Warte auf Mixer …"),
        SessionPhase::Handshaking => tr("Signing in to the mixer …", "Anmeldung am Mixer …"),
        SessionPhase::StateSyncing => tr("Reading the mixer state …", "Lese Mixer-Zustand …"),
        SessionPhase::Ready => tr("Connected", "Verbunden"),
        SessionPhase::Error => tr("Error", "Fehler"),
    }
}

type Shared = Arc<Mutex<Engine>>;

/// Close the Bluetooth link and wait (briefly) until it is really down, so
/// BlueZ does not keep a dead connection around after the process is gone.
fn hang_up(engine: &Shared) {
    let Ok(mut engine) = engine.lock() else { return };
    if engine.runtime.send(DeviceCommand::Shutdown).is_err() {
        return;
    }
    let deadline = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline {
        while let Some(event) = engine.runtime.try_recv() {
            if matches!(event, DeviceEvent::Phase(SessionPhase::Disconnected)) {
                return;
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[tauri::command]
fn get_state(engine: State<'_, Shared>) -> Value {
    engine.lock().expect("engine").state_json()
}

#[tauri::command]
fn connect(engine: State<'_, Shared>) -> Result<(), String> {
    let mut engine = engine.lock().expect("engine");
    if engine.demo {
        engine.demo = false;
        engine.store = Flow8Store::disconnected();
    }
    engine.auto = true;
    engine.start_connect()
}

#[tauri::command]
fn disconnect(engine: State<'_, Shared>) -> Result<(), String> {
    let mut engine = engine.lock().expect("engine");
    if engine.demo {
        engine.demo = false;
        engine.store = Flow8Store::disconnected();
        engine.message = tr("Not connected", "Nicht verbunden").into();
        return Ok(());
    }
    engine.auto = false;
    engine.needs_pairing = false;
    let waiting = engine.retry_at.take().is_some();
    engine.reset_requests();
    engine.store.clear_pending("Disconnect requested");
    if waiting
        && matches!(
            engine.store.state.session,
            SessionState::Disconnected | SessionState::Error
        )
    {
        engine.store.apply_session_phase(SessionState::Disconnected);
        engine.message = tr("Not connected", "Nicht verbunden").into();
        return Ok(());
    }
    engine.disconnecting = true;
    engine.message = tr("Disconnecting …", "Trenne …").into();
    engine.runtime.send(DeviceCommand::Disconnect)
}

#[tauri::command]
fn set_demo(engine: State<'_, Shared>, enabled: bool) -> Result<(), String> {
    let mut engine = engine.lock().expect("engine");
    if enabled == engine.demo {
        return Ok(());
    }
    if enabled {
        engine.auto = false;
        engine.retry_at = None;
        let _ = engine.runtime.send(DeviceCommand::Disconnect);
        engine.store = Flow8Store::simulator();
        engine.message = tr("Demo mode (no real mixer)", "Demo-Modus (kein echter Mixer)").into();
    } else {
        engine.store = Flow8Store::disconnected();
        engine.message = tr("Not connected", "Nicht verbunden").into();
    }
    engine.demo = enabled;
    engine.reset_requests();
    Ok(())
}

#[tauri::command]
fn dispatch(engine: State<'_, Shared>, command: UiCommand) -> Result<(), String> {
    engine.lock().expect("engine").dispatch(command)
}

#[tauri::command]
fn pointer(engine: State<'_, Shared>, down: bool) {
    engine
        .lock()
        .expect("engine")
        .store
        .set_fader_pointer_down(down, Instant::now());
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    tray::set_autostart(enabled)
}

#[tauri::command]
fn show_main(app: AppHandle) {
    tray::show_main(&app);
}

#[tauri::command]
fn hide_mini(app: AppHandle) {
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.hide();
    }
}

const HANDBOOK: &str = "Reflow-8-Handbook.pdf";

/// The handbook ships inside the AppImage; when run from the project it is the
/// freshly built one in handbook/build.
fn handbook_source(app: &AppHandle) -> Option<std::path::PathBuf> {
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("handbook").join(HANDBOOK));
    let project = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../handbook/build")
        .join(HANDBOOK);
    bundled.into_iter().chain([project]).find(|path| path.is_file())
}

#[tauri::command]
fn about(app: AppHandle) -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "handbook": handbook_source(&app).is_some(),
    })
}

// async: waits for the launcher, so keep it off the UI thread
#[tauri::command(async)]
fn open_handbook(app: AppHandle) -> Result<(), String> {
    let source = handbook_source(&app)
        .ok_or(tr(
            "This build does not contain the handbook. Build it with scripts/handbook.sh.",
            "Das Handbuch ist in dieser Version nicht enthalten. Bauen mit scripts/handbook.sh.",
        ))?;
    // Hand the viewer a copy outside the AppImage: the mounted image goes away
    // when the app quits, and the viewer may outlive it.
    let cache = std::env::var_os("XDG_CACHE_HOME")
        .filter(|value| !value.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".cache")))
        .ok_or(tr("No cache folder found", "Kein Cache-Ordner gefunden"))?
        .join("reflow8");
    std::fs::create_dir_all(&cache).map_err(|error| error.to_string())?;
    let copy = cache.join(HANDBOOK);
    std::fs::copy(&source, &copy).map_err(|error| error.to_string())?;
    // GLib's launcher first: it follows the mimeapps standard. KDE's own
    // (behind xdg-open) also reads a long-deprecated list and can end up at a
    // viewer that is no longer installed; it reports success either way.
    for launcher in [&["gio", "open"][..], &["xdg-open"][..]] {
        let mut command = system_command(launcher[0]);
        command.args(&launcher[1..]).arg(&copy);
        match command.status() {
            Ok(status) if status.success() => return Ok(()),
            Ok(_) | Err(_) => continue,
        }
    }
    Err(format!(
        "{}: {}",
        tr(
            "No PDF viewer could be started. The handbook is here",
            "Kein PDF-Betrachter ließ sich starten. Das Handbuch liegt hier",
        ),
        copy.display()
    ))
}

/// A command that runs with the system's environment, not the AppImage's.
/// AppRun points PATH, library, Python, GTK and Qt variables into the mounted
/// image; other programs must not inherit that.
fn system_command(program: &str) -> std::process::Command {
    let mut command = std::process::Command::new(program);
    let Some(appdir) = std::env::var_os("APPDIR").and_then(|dir| dir.into_string().ok()) else {
        return command;
    };
    if appdir.is_empty() {
        return command;
    }
    for (name, value) in std::env::vars() {
        if !value.contains(&appdir) {
            continue;
        }
        let kept: Vec<&str> = value
            .split(':')
            .filter(|part| !part.is_empty() && !part.starts_with(&appdir))
            .collect();
        if kept.is_empty() {
            command.env_remove(&name);
        } else {
            command.env(&name, kept.join(":"));
        }
    }
    command
}

fn pump(app: AppHandle, engine: Shared, tray: Option<tray::Handle>) {
    let mut shown = tray::Summary::default();
    loop {
        std::thread::sleep(TICK);
        let summary = engine.lock().expect("engine").summary();
        if summary != shown {
            shown = summary.clone();
            if let Some(tray) = &tray {
                tray.update(move |tray| tray.summary = summary);
            }
        }
        let (state, meters) = {
            let mut engine = engine.lock().expect("engine");
            engine.poll();
            let state = engine.state_json().to_string();
            let meters = engine.meters_json().to_string();
            let state = (state != engine.last_state_json).then(|| {
                engine.last_state_json = state.clone();
                state
            });
            let meters = (meters != engine.last_meters_json).then(|| {
                engine.last_meters_json = meters.clone();
                meters
            });
            (state, meters)
        };
        if let Some(state) = state {
            let _ = app.emit("flow8-state", state);
        }
        if let Some(meters) = meters {
            let _ = app.emit("flow8-meters", meters);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // REFLOW8_LOG=debug (or trace) prints the Bluetooth conversation to stderr.
    let level = std::env::var("REFLOW8_LOG").unwrap_or_else(|_| "warn".into());
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::new(format!(
            "warn,flow8_ble={level},flow8_core={level},flow8_protocol={level}"
        )))
        .with_writer(std::io::stderr)
        .try_init();
    let engine: Shared = Arc::new(Mutex::new(Engine::new()));
    if was_paired() {
        // Known mixer: connect right away, and keep trying if it is still off.
        let mut engine = engine.lock().expect("engine");
        engine.auto = true;
        let _ = engine.start_connect();
    }
    let exit_engine = Arc::clone(&engine);
    // Logout, `kill`, Ctrl+C: still hang up on the mixer before leaving.
    let signal_engine = Arc::clone(&engine);
    let _ = ctrlc::set_handler(move || {
        hang_up(&signal_engine);
        tray::remove_kwin_placement();
        std::process::exit(0);
    });
    let minimized = std::env::args().any(|arg| arg == "--minimized");
    tauri::Builder::default()
        // Started a second time (e.g. from the menu): bring the running one up.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app);
        }))
        .plugin(i18n::language_plugin())
        .manage(Arc::clone(&engine))
        .setup(move |app| {
            let handle = app.handle().clone();
            let engine = Arc::clone(app.state::<Shared>().inner());
            let tray = tray::spawn(&handle, Arc::clone(&engine));
            if tray.is_some() {
                tray::install_kwin_placement();
            }
            // Without a tray there is nothing to restore the window from.
            if !(minimized && tray.is_some()) {
                tray::show_main(&handle);
            }
            std::thread::Builder::new()
                .name("reflow8-pump".into())
                .spawn(move || pump(handle, engine, tray))?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window only tucks it away into the tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main"
                    && tray::TRAY_ACTIVE.load(std::sync::atomic::Ordering::Acquire)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            connect,
            disconnect,
            set_demo,
            dispatch,
            pointer,
            set_autostart,
            show_main,
            hide_mini,
            about,
            open_handbook
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                // Say goodbye to the mixer; otherwise BlueZ keeps the link open
                // and the next start trips over it.
                hang_up(&exit_engine);
                tray::remove_kwin_placement();
            }
        });
}
