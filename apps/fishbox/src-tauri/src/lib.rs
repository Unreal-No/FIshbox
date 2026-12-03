//! FIshbox desktop shell
//!
//! Rust side responsibilities:
//! - a transparent overlay window covering the primary monitor (always on top, never steals focus)
//! - click-through everywhere except where the frontend says a creature is
//! - cursor position for the frontend (creatures flee the pointer even while clicks pass through)
//! - system tray menu (the only UI of the app)
//! - hide while a full-screen app or game is in front
//! - settings file in the app data folder (atomic write + backup)
//! - start with Windows (optional) and single instance

mod fullscreen;
mod overlay;
mod settings;
mod tray;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use serde::Deserialize;
use tauri::{Manager, State};

/// Interactive area in CSS px relative to the overlay's top-left corner.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(untagged)]
pub enum HitShape {
    Circle { x: f64, y: f64, r: f64 },
    Rect { x: f64, y: f64, w: f64, h: f64 },
}

impl HitShape {
    pub fn contains(&self, px: f64, py: f64) -> bool {
        match *self {
            Self::Circle { x, y, r } => {
                let (dx, dy) = (px - x, py - y);
                dx * dx + dy * dy <= r * r
            }
            Self::Rect { x, y, w, h } => px >= x && px <= x + w && py >= y && py <= y + h,
        }
    }
}

pub struct OverlayState {
    pub shapes: Mutex<Vec<HitShape>>,
    /// user chose to show the creatures (tray)
    pub user_visible: AtomicBool,
    /// hide automatically while a full-screen app is in front
    pub hide_on_fullscreen: AtomicBool,
    /// currently hidden because of a full-screen app
    pub auto_hidden: AtomicBool,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            shapes: Mutex::new(Vec::new()),
            user_visible: AtomicBool::new(true),
            hide_on_fullscreen: AtomicBool::new(true),
            auto_hidden: AtomicBool::new(false),
        }
    }
}

/// Settings as the frontend saved them; used to tick the right tray items.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSettings {
    pub count: u32,
    pub color: String,
    pub clarity: f64,
    pub paused: bool,
    pub hide_on_fullscreen: bool,
}

/// At most this many shapes are accepted (10 creatures + room for future widgets).
const MAX_SHAPES: usize = 64;

#[tauri::command]
fn set_hit_shapes(state: State<'_, OverlayState>, shapes: Vec<HitShape>) {
    if let Ok(mut current) = state.shapes.lock() {
        *current = shapes.into_iter().take(MAX_SHAPES).collect();
    }
}

#[tauri::command]
fn sync_menu_state(
    state: State<'_, OverlayState>,
    items: State<'_, tray::TrayItems>,
    settings: MenuSettings,
) {
    state
        .hide_on_fullscreen
        .store(settings.hide_on_fullscreen, Ordering::Relaxed);
    items.apply(&settings);
}

#[tauri::command]
fn get_desktop_layout(window: tauri::WebviewWindow) -> Result<overlay::DesktopLayout, String> {
    overlay::layout(&window).map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_now(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {}))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(OverlayState::default())
        .invoke_handler(tauri::generate_handler![
            set_hit_shapes,
            sync_menu_state,
            get_desktop_layout,
            quit_now,
            settings::load_settings,
            settings::store_settings
        ])
        .setup(|app| {
            let window = app
                .get_webview_window("main")
                .expect("main window is declared in tauri.conf.json");
            overlay::fit_to_primary_monitor(&window)?;
            // click-through everywhere until the frontend reports where the creatures are
            window.set_ignore_cursor_events(true)?;
            window.show()?;
            overlay::spawn_cursor_poll(app.handle().clone());
            fullscreen::spawn(app.handle().clone());
            tray::build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FIshbox");
}

#[cfg(test)]
mod tests {
    use super::{HitShape, MenuSettings};

    #[test]
    fn circle_contains_points_inside_radius_only() {
        let shape = HitShape::Circle {
            x: 100.0,
            y: 50.0,
            r: 10.0,
        };
        assert!(shape.contains(100.0, 50.0));
        assert!(shape.contains(110.0, 50.0));
        assert!(shape.contains(106.0, 58.0));
        assert!(!shape.contains(111.0, 50.0));
        assert!(!shape.contains(108.0, 58.0));
    }

    #[test]
    fn shapes_from_the_frontend_parse_by_their_fields() {
        let shapes: Vec<HitShape> =
            serde_json::from_str(r#"[{"x":1,"y":2,"r":3},{"x":4,"y":5,"w":6,"h":7}]"#).unwrap();
        assert!(matches!(shapes[0], HitShape::Circle { r, .. } if r == 3.0));
        assert!(matches!(shapes[1], HitShape::Rect { w, h, .. } if w == 6.0 && h == 7.0));
        assert!(serde_json::from_str::<HitShape>(r#"{"x":1,"y":2}"#).is_err());
    }

    #[test]
    fn menu_settings_parse_from_the_frontend_and_ignore_extra_fields() {
        let s: MenuSettings = serde_json::from_str(
            r#"{"version":1,"count":5,"color":"mix","clarity":0.7,"paused":false,"hideOnFullscreen":true}"#,
        )
        .unwrap();
        assert_eq!((s.count, s.color.as_str(), s.paused), (5, "mix", false));
        assert!(s.hide_on_fullscreen);
    }
}
