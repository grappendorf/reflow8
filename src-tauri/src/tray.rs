//! KDE system tray (StatusNotifierItem), the mini main-volume window and the
//! "start with the desktop" switch.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use ksni::blocking::TrayMethods;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::i18n::tr;
use super::{Shared, UiCommand};
use flow8_model::MixBusId;

/// True once the tray icon is up; only then may the main window hide instead of quit.
pub static TRAY_ACTIVE: AtomicBool = AtomicBool::new(false);
static MINI_HIDDEN_AT: AtomicU64 = AtomicU64::new(0);
static MINI_SHOWN_AT: AtomicU64 = AtomicU64::new(0);

const MINI_SIZE: (f64, f64) = (168.0, 470.0);

/// Wayland only lets a window come to the front with a token that proves the
/// user just clicked something; the tray click carries one.
fn click_token() -> Option<String> {
    ksni::current_xdg_activation_token().or_else(|| {
        std::thread::sleep(std::time::Duration::from_millis(2));
        ksni::current_xdg_activation_token()
    })
}

fn present(window: &tauri::WebviewWindow, token: Option<&str>) {
    if let (Some(token), Ok(gtk_window)) = (token, window.gtk_window()) {
        use gtk::prelude::GtkWindowExt;
        gtk_window.set_startup_id(token);
    }
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// What the tray shows; refreshed by the pump thread when it changes.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Summary {
    pub status: String,
    pub ready: bool,
    pub main_muted: bool,
    pub main_db: Option<f32>,
}

pub struct Flow8Tray {
    app: AppHandle,
    engine: Shared,
    icon: Vec<ksni::Icon>,
    pub summary: Summary,
}

impl Flow8Tray {
    fn set_main_mute(&self, enabled: bool) {
        if let Ok(mut engine) = self.engine.lock() {
            let _ = engine.dispatch(UiCommand::SetBusMute { bus: MixBusId::Main, enabled });
        }
    }

    fn nudge_main(&self, steps: i32) {
        if let Ok(mut engine) = self.engine.lock() {
            let Some(current) = engine.store.state.buses[0].master_level.effective().copied() else {
                return;
            };
            let normalized = (current + steps as f32 * 0.015).clamp(0.0, 1.0);
            let _ = engine.dispatch(UiCommand::SetDestinationMaster {
                destination: flow8_model::MixDestination::Main,
                normalized,
            });
        }
    }
}

impl ksni::Tray for Flow8Tray {
    fn id(&self) -> String {
        "reflow8".into()
    }
    fn title(&self) -> String {
        "Reflow 8".into()
    }
    fn icon_name(&self) -> String {
        // Installed by scripts/install.sh; the pixmap below is the fallback.
        "reflow8".into()
    }
    fn icon_pixmap(&self) -> Vec<ksni::Icon> {
        self.icon.clone()
    }
    fn tool_tip(&self) -> ksni::ToolTip {
        let level = match (self.summary.ready, self.summary.main_muted, self.summary.main_db) {
            (false, _, _) => String::new(),
            (true, true, _) => tr("Main: muted", "Main: stumm").into(),
            (true, false, Some(db)) if db > -90.0 => format!("Main: {db:+.1} dB"),
            (true, false, _) => tr("Main: off", "Main: aus").into(),
        };
        ksni::ToolTip {
            title: "Reflow 8".into(),
            description: [self.summary.status.as_str(), level.as_str()]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
            ..Default::default()
        }
    }
    /// Left click: the little main-volume window.
    fn activate(&mut self, x: i32, y: i32) {
        toggle_mini(&self.app, Some((x, y)), click_token());
    }
    /// Middle click: mute / unmute main.
    fn secondary_activate(&mut self, _x: i32, _y: i32) {
        self.set_main_mute(!self.summary.main_muted);
    }
    /// Mouse wheel over the icon: main volume.
    fn scroll(&mut self, delta: i32, orientation: ksni::Orientation) {
        if matches!(orientation, ksni::Orientation::Vertical) && delta != 0 {
            self.nudge_main(-delta.signum());
        }
    }
    fn menu(&self) -> Vec<ksni::MenuItem<Self>> {
        use ksni::menu::*;
        vec![
            StandardItem {
                label: tr("Open mixer window", "Mixer-Fenster öffnen").into(),
                icon_name: "window".into(),
                activate: Box::new(|tray: &mut Self| show_main_with(&tray.app, click_token())),
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: tr("Mini fader (Main)", "Mini-Regler (Main)").into(),
                icon_name: "audio-volume-medium".into(),
                activate: Box::new(|tray: &mut Self| toggle_mini(&tray.app, None, click_token())),
                ..Default::default()
            }
            .into(),
            MenuItem::Separator,
            CheckmarkItem {
                label: tr("Mute main", "Main stumm").into(),
                enabled: self.summary.ready,
                checked: self.summary.main_muted,
                activate: Box::new(|tray: &mut Self| tray.set_main_mute(!tray.summary.main_muted)),
                ..Default::default()
            }
            .into(),
            MenuItem::Separator,
            CheckmarkItem {
                label: tr("Start at login (in the tray)", "Beim Anmelden starten (im Tray)").into(),
                checked: autostart_enabled(),
                activate: Box::new(|_tray: &mut Self| {
                    let _ = set_autostart(!autostart_enabled());
                }),
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: tr("Quit", "Beenden").into(),
                icon_name: "application-exit".into(),
                activate: Box::new(|tray: &mut Self| tray.app.exit(0)),
                ..Default::default()
            }
            .into(),
        ]
    }
}

pub type Handle = ksni::blocking::Handle<Flow8Tray>;

pub fn spawn(app: &AppHandle, engine: Shared) -> Option<Handle> {
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/64x64.png"))
        .map(|image| {
            // RGBA -> ARGB (network byte order), as the tray protocol wants it.
            let data = image
                .rgba()
                .chunks_exact(4)
                .flat_map(|p| [p[3], p[0], p[1], p[2]])
                .collect();
            vec![ksni::Icon { width: image.width() as i32, height: image.height() as i32, data }]
        })
        .unwrap_or_default();
    let tray = Flow8Tray { app: app.clone(), engine, icon, summary: Summary::default() };
    match tray.spawn() {
        Ok(handle) => {
            TRAY_ACTIVE.store(true, Ordering::Release);
            Some(handle)
        }
        Err(error) => {
            eprintln!("[reflow8] no system tray available: {error}");
            None
        }
    }
}

pub fn show_main(app: &AppHandle) {
    show_main_with(app, None);
}

pub fn show_main_with(app: &AppHandle, token: Option<String>) {
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window("main") {
            present(&window, token.as_deref());
        }
    });
}

/// Show or hide the mini window. `near` is the click position when the desktop
/// tells us; on Wayland the compositor decides where the window lands.
pub fn toggle_mini(app: &AppHandle, near: Option<(i32, i32)>, token: Option<String>) {
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window("mini") {
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
                return;
            }
            // The click on the tray icon just took the focus away and hid the
            // window: that click meant "close", so do not reopen it.
            if now_ms().saturating_sub(MINI_HIDDEN_AT.load(Ordering::Acquire)) < 350 {
                return;
            }
            place(&window, near);
            MINI_SHOWN_AT.store(now_ms(), Ordering::Release);
            present(&window, token.as_deref());
            return;
        }
        let built = WebviewWindowBuilder::new(&app, "mini", WebviewUrl::App("index.html".into()))
            .title("Reflow 8 Main")
            .initialization_script("window.__FLOW8_MINI__ = true;")
            .inner_size(MINI_SIZE.0, MINI_SIZE.1)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build();
        match built {
            Ok(window) => {
                place(&window, near);
                let hide = window.clone();
                window.on_window_event(move |event| {
                    // Clicking elsewhere closes it, like a popup. Ignore the
                    // focus shuffle right after it appears.
                    if let tauri::WindowEvent::Focused(false) = event {
                        if now_ms().saturating_sub(MINI_SHOWN_AT.load(Ordering::Acquire)) > 600 {
                            MINI_HIDDEN_AT.store(now_ms(), Ordering::Release);
                            let _ = hide.hide();
                        }
                    }
                });
                MINI_SHOWN_AT.store(now_ms(), Ordering::Release);
                present(&window, token.as_deref());
            }
            Err(error) => eprintln!("[reflow8] mini window: {error}"),
        }
    });
}

fn place(window: &tauri::WebviewWindow, near: Option<(i32, i32)>) {
    let Some((x, y)) = near.filter(|(x, y)| *x > 0 || *y > 0) else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let (w, h) = (MINI_SIZE.0 * scale, MINI_SIZE.1 * scale);
    // Panel at the bottom: open above the icon; panel at the top: below it.
    let top = if (y as f64) > h + 60.0 { y as f64 - h - 14.0 } else { y as f64 + 14.0 };
    let _ = window.set_position(tauri::PhysicalPosition::new(
        (x as f64 - w / 2.0).max(0.0),
        top.max(0.0),
    ));
}

// ---------- start with the desktop session ----------

fn autostart_file() -> Option<std::path::PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|value| !value.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".config")))?;
    Some(base.join("autostart").join("reflow8.desktop"))
}

pub fn autostart_enabled() -> bool {
    autostart_file().is_some_and(|path| path.exists())
}

pub fn set_autostart(enabled: bool) -> Result<(), String> {
    let path = autostart_file().ok_or(tr("No configuration folder found", "Kein Konfigurationsordner gefunden"))?;
    if !enabled {
        return match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        };
    }
    // Inside an AppImage the real program path is in $APPIMAGE.
    let program = std::env::var_os("APPIMAGE")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .ok_or(tr("Program path unknown", "Programmpfad unbekannt"))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Reflow 8\nComment=Remote control for the Behringer FLOW 8 (starts in the tray)\nComment[de]=Fernbedienung für den Behringer FLOW 8 (startet im Tray)\nExec=\"{}\" --minimized\nIcon=reflow8\nTerminal=false\nX-KDE-autostart-after=panel\n",
        program.display()
    );
    std::fs::write(&path, entry).map_err(|error| error.to_string())
}

// ---------- window placement through KWin ----------

const KWIN_SCRIPT: &str = "reflow8-mini";

/// Ask KWin to keep the mini window next to the tray icon. Quietly does nothing
/// on desktops without KWin.
pub fn install_kwin_placement() {
    std::thread::spawn(|| {
        if let Err(error) = load_kwin_script() {
            eprintln!("[reflow8] KWin placement not available: {error}");
        }
    });
}

fn load_kwin_script() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::env::var_os("XDG_RUNTIME_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let path = dir.join("reflow8-kwin-mini.js");
    std::fs::write(&path, include_str!("kwin_place.js"))?;
    let connection = zbus::blocking::Connection::session()?;
    let scripting = (Some("org.kde.KWin"), "/Scripting", Some("org.kde.kwin.Scripting"));
    // A copy left behind by a crashed run would otherwise block the name.
    let _ = connection.call_method(scripting.0, scripting.1, scripting.2, "unloadScript", &(KWIN_SCRIPT,));
    let reply = connection.call_method(
        scripting.0,
        scripting.1,
        scripting.2,
        "loadScript",
        &(path.to_string_lossy().as_ref(), KWIN_SCRIPT),
    )?;
    let id: i32 = reply.body().deserialize()?;
    connection.call_method(
        Some("org.kde.KWin"),
        format!("/Scripting/Script{id}").as_str(),
        Some("org.kde.kwin.Script"),
        "run",
        &(),
    )?;
    Ok(())
}

pub fn remove_kwin_placement() {
    if let Ok(connection) = zbus::blocking::Connection::session() {
        let _ = connection.call_method(
            Some("org.kde.KWin"),
            "/Scripting",
            Some("org.kde.kwin.Scripting"),
            "unloadScript",
            &(KWIN_SCRIPT,),
        );
    }
}
