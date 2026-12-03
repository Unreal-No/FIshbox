use std::sync::atomic::Ordering;

use tauri::{
    menu::{
        CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, Submenu, SubmenuBuilder,
    },
    tray::TrayIconBuilder,
    App, Emitter, Manager, Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{MenuSettings, OverlayState};

const COUNTS: [u32; 5] = [1, 3, 5, 8, 10];
const COLORS: [(&str, &str); 6] = [
    ("mix", "คละสี"),
    ("blue", "ฟ้าคราม"),
    ("pink", "ชมพูลูกอม"),
    ("mint", "มิ้นต์"),
    ("violet", "ม่วง"),
    ("peach", "พีช"),
];
const CLARITIES: [(u32, &str); 4] = [(20, "ทึบแบบลูกอม"), (50, "กึ่งใส"), (70, "ใส"), (90, "ใสมาก")];

/// Check items whose ticks follow the frontend's saved settings.
pub struct TrayItems {
    groups: Vec<(String, CheckMenuItem<Wry>)>,
    paused: CheckMenuItem<Wry>,
    hide_on_fullscreen: CheckMenuItem<Wry>,
}

impl TrayItems {
    pub fn apply(&self, s: &MenuSettings) {
        let wanted = [
            format!("count-{}", s.count),
            format!("color-{}", s.color),
            format!("clarity-{}", clarity_percent(s.clarity)),
        ];
        for (id, item) in &self.groups {
            let _ = item.set_checked(wanted.iter().any(|w| w == id));
        }
        let _ = self.paused.set_checked(s.paused);
        let _ = self.hide_on_fullscreen.set_checked(s.hide_on_fullscreen);
    }
}

/// Snap a clarity value to the nearest menu choice.
pub fn clarity_percent(clarity: f64) -> u32 {
    let p = (clarity * 100.0).round();
    CLARITIES
        .iter()
        .map(|(v, _)| *v)
        .min_by(|a, b| {
            (f64::from(*a) - p)
                .abs()
                .partial_cmp(&(f64::from(*b) - p).abs())
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .unwrap_or(70)
}

fn group(
    app: &App,
    title: &str,
    entries: Vec<(String, String)>,
    out: &mut Vec<(String, CheckMenuItem<Wry>)>,
) -> tauri::Result<Submenu<Wry>> {
    let mut sub = SubmenuBuilder::new(app, title);
    for (id, label) in entries {
        let item = CheckMenuItemBuilder::with_id(id.clone(), label)
            .checked(false)
            .build(app)?;
        sub = sub.item(&item);
        out.push((id, item));
    }
    sub.build()
}

/// The tray menu is the app's only UI: the overlay has no window chrome and no taskbar button.
pub fn build(app: &App) -> tauri::Result<()> {
    let mut groups = Vec::new();
    let visible = CheckMenuItemBuilder::with_id("visible", "แสดงแมงกะพรุน")
        .checked(true)
        .build(app)?;
    let count = group(
        app,
        "จำนวน",
        COUNTS
            .iter()
            .map(|n| (format!("count-{n}"), format!("{n} ตัว")))
            .collect(),
        &mut groups,
    )?;
    let color = group(
        app,
        "สี",
        COLORS
            .iter()
            .map(|(id, name)| (format!("color-{id}"), (*name).to_string()))
            .collect(),
        &mut groups,
    )?;
    let clarity = group(
        app,
        "ความใส",
        CLARITIES
            .iter()
            .map(|(v, name)| (format!("clarity-{v}"), format!("{name} ({v}%)")))
            .collect(),
        &mut groups,
    )?;
    let paused = CheckMenuItemBuilder::with_id("pause", "หยุดชั่วคราว")
        .checked(false)
        .build(app)?;
    let hide_on_fullscreen = CheckMenuItemBuilder::with_id("fshide", "ซ่อนเมื่อมีแอป/เกมเต็มจอ")
        .checked(true)
        .build(app)?;
    let autostart = CheckMenuItemBuilder::with_id("autostart", "เปิดพร้อม Windows")
        .checked(app.autolaunch().is_enabled().unwrap_or(false))
        .build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "ออกจาก FIshbox").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&visible)
        .separator()
        .items(&[&count, &color, &clarity])
        .separator()
        .items(&[&paused, &hide_on_fullscreen, &autostart])
        .separator()
        .item(&quit)
        .build()?;

    let group_ids: Vec<String> = groups.iter().map(|(id, _)| id.clone()).collect();
    app.manage(TrayItems {
        groups,
        paused: paused.clone(),
        hide_on_fullscreen: hide_on_fullscreen.clone(),
    });

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip(match option_env!("BUILD_SHA") {
            Some(sha) if sha.len() >= 7 => format!("FIshbox · {}", &sha[..7]),
            _ => "FIshbox · dev".to_string(),
        })
        .menu(&menu)
        .show_menu_on_left_click(true);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(move |app, event| match event.id().as_ref() {
        "quit" => {
            // let the frontend save first; it calls quit_now. Exit anyway after 2 s.
            let _ = app.emit("tray", "quit");
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                handle.exit(0);
            });
        }
        "pause" => {
            let on = paused.is_checked().unwrap_or(false);
            let _ = app.emit("tray", if on { "pause-on" } else { "pause-off" });
        }
        "fshide" => {
            let on = hide_on_fullscreen.is_checked().unwrap_or(true);
            app.state::<OverlayState>()
                .hide_on_fullscreen
                .store(on, Ordering::Relaxed);
            let _ = app.emit("tray", if on { "fshide-on" } else { "fshide-off" });
        }
        "autostart" => {
            let launcher = app.autolaunch();
            let wanted = autostart.is_checked().unwrap_or(false);
            let result = if wanted {
                launcher.enable()
            } else {
                launcher.disable()
            };
            if result.is_err() {
                let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
            }
        }
        "visible" => {
            let show = visible.is_checked().unwrap_or(true);
            let state = app.state::<OverlayState>();
            state.user_visible.store(show, Ordering::Relaxed);
            if let Some(window) = app.get_webview_window("main") {
                let _ = if !show {
                    window.hide()
                } else if !state.auto_hidden.load(Ordering::Relaxed) {
                    window.show()
                } else {
                    Ok(())
                };
            }
        }
        // count-*, color-*, clarity-*: the frontend applies, saves, then calls sync_menu_state
        // which re-ticks exactly one item per group
        id if group_ids.iter().any(|g| g == id) => {
            let _ = app.emit("tray", id);
        }
        _ => {}
    })
    .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::clarity_percent;

    #[test]
    fn clarity_snaps_to_the_nearest_menu_choice() {
        assert_eq!(clarity_percent(0.7), 70);
        assert_eq!(clarity_percent(0.0), 20);
        assert_eq!(clarity_percent(0.58), 50);
        assert_eq!(clarity_percent(1.0), 90);
    }
}
