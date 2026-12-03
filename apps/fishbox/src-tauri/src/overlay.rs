use std::{thread, time::Duration};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::OverlayState;

/// CSS px relative to the overlay's top-left corner.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLayout {
    pub width: f64,
    pub height: f64,
    /// distance from the window top to the top edge of the taskbar (bottom of the work area)
    pub ground_y: f64,
}

pub fn layout(window: &WebviewWindow) -> tauri::Result<DesktopLayout> {
    let scale = window.scale_factor()?;
    let size = window.inner_size()?;
    let origin = window.outer_position()?;
    let window_height = f64::from(size.height);
    let ground = match window.primary_monitor()? {
        Some(monitor) => {
            let area = monitor.work_area();
            let bottom = i64::from(area.position.y) + i64::from(area.size.height);
            (bottom - i64::from(origin.y)) as f64
        }
        None => window_height,
    };
    Ok(DesktopLayout {
        width: f64::from(size.width) / scale,
        height: window_height / scale,
        // auto-hidden taskbar or taskbar on another edge → the window bottom is the floor
        ground_y: ground.clamp(0.0, window_height) / scale,
    })
}

#[derive(Debug, Clone, Serialize)]
struct CursorPayload {
    x: f64,
    y: f64,
}

/// Cover the whole primary monitor.
pub fn fit_to_primary_monitor(window: &WebviewWindow) -> tauri::Result<()> {
    if let Some(monitor) = window.primary_monitor()? {
        let position = monitor.position();
        let size = monitor.size();
        window.set_position(PhysicalPosition::new(position.x, position.y))?;
        // 1px shorter than the monitor: a borderless window exactly the monitor's size is treated by
        // Windows as a full-screen app (hides the taskbar, mutes notifications), which we don't want
        window.set_size(PhysicalSize::new(size.width, size.height.saturating_sub(1)))?;
    }
    Ok(())
}

/// Cursor watcher (~60 Hz).
///
/// A window that ignores cursor events receives no mouse events at all, so the cursor position is
/// polled from the system and the mode is switched: over a creature → receive the mouse, elsewhere →
/// click through. Ported from the Mochimon shell, which the user verified on Windows.
pub fn spawn_cursor_poll(app: AppHandle) {
    thread::spawn(move || {
        let mut interactive = false;
        let mut last = (f64::NAN, f64::NAN);
        let mut tick: u32 = 0;
        loop {
            thread::sleep(Duration::from_millis(16));
            let Some(window) = app.get_webview_window("main") else {
                break;
            };
            if !window.is_visible().unwrap_or(false) {
                continue;
            }
            let (Ok(cursor), Ok(origin), Ok(scale)) = (
                window.cursor_position(),
                window.outer_position(),
                window.scale_factor(),
            ) else {
                continue;
            };
            let x = (cursor.x - f64::from(origin.x)) / scale;
            let y = (cursor.y - f64::from(origin.y)) / scale;

            let hit = app
                .state::<OverlayState>()
                .shapes
                .lock()
                .map(|shapes| shapes.iter().any(|shape| shape.contains(x, y)))
                .unwrap_or(false);
            if hit != interactive && window.set_ignore_cursor_events(!hit).is_ok() {
                interactive = hit;
            }

            // ~30 Hz, only when it moved
            tick = tick.wrapping_add(1);
            if tick % 2 == 0 && (x, y) != last {
                last = (x, y);
                let _ = app.emit("cursor", CursorPayload { x, y });
            }
        }
    });
}
