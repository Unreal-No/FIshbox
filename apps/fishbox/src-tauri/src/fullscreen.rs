//! Hide the creatures while a full-screen app or game is in front (ported from the Mochimon shell).

use tauri::AppHandle;

/// A rectangle in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Bounds {
    pub fn covers(&self, other: &Bounds) -> bool {
        self.left <= other.left
            && self.top <= other.top
            && self.right >= other.right
            && self.bottom >= other.bottom
    }
}

/// System windows that are not "programs" (desktop, taskbar…): never count as full screen.
pub fn is_shell_class(class: &str) -> bool {
    matches!(
        class,
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "XamlExplorerHostIslandWindow"
            | "Windows.UI.Core.CoreWindow"
            | "ForegroundStaging"
            | "MultitaskingViewFrame"
    )
}

#[cfg(not(windows))]
pub fn spawn(_app: AppHandle) {}

#[cfg(windows)]
pub fn spawn(app: AppHandle) {
    imp::spawn(app);
}

#[cfg(windows)]
mod imp {
    use std::{ffi::c_void, mem, sync::atomic::Ordering, thread, time::Duration};

    use tauri::{AppHandle, Manager};
    use windows_sys::Win32::{
        Foundation::{HWND, RECT},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS},
            Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        },
        System::Threading::GetCurrentProcessId,
        UI::WindowsAndMessaging::{
            GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect,
            GetWindowThreadProcessId, GWL_STYLE, WS_CAPTION,
        },
    };

    use super::{is_shell_class, Bounds};
    use crate::OverlayState;

    fn class_name(hwnd: HWND) -> String {
        let mut buffer = [0u16; 128];
        // SAFETY: the buffer holds 128 UTF-16 units and the same length is passed
        let len = unsafe { GetClassNameW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
        String::from_utf16_lossy(&buffer[..len.max(0) as usize])
    }

    fn is_own_process(hwnd: HWND) -> bool {
        let mut pid = 0u32;
        // SAFETY: pid points to a live stack variable
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
            pid == GetCurrentProcessId()
        }
    }

    fn bounds_of(hwnd: HWND) -> Option<Bounds> {
        let mut rect: RECT = unsafe { mem::zeroed() };
        // SAFETY: rect has the size passed to the call
        let ok = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                (&mut rect as *mut RECT).cast::<c_void>(),
                mem::size_of::<RECT>() as u32,
            ) == 0
                || GetWindowRect(hwnd, &mut rect) != 0
        };
        (ok && rect.right > rect.left && rect.bottom > rect.top).then_some(Bounds {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
        })
    }

    /// Is the foreground window truly full screen (no caption, covers its whole monitor) on the
    /// same monitor as the overlay? A normal maximized window does not count.
    fn fullscreen_app(overlay_origin: (i32, i32)) -> bool {
        // SAFETY: every call receives a handle the system just returned; struct sizes are set
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() || is_own_process(hwnd) || is_shell_class(&class_name(hwnd)) {
                return false;
            }
            if GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION {
                return false;
            }
            let mut info: MONITORINFO = mem::zeroed();
            info.cbSize = mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut info) == 0 {
                return false;
            }
            let monitor = Bounds {
                left: info.rcMonitor.left,
                top: info.rcMonitor.top,
                right: info.rcMonitor.right,
                bottom: info.rcMonitor.bottom,
            };
            if (monitor.left, monitor.top) != overlay_origin {
                return false;
            }
            bounds_of(hwnd).is_some_and(|bounds| bounds.covers(&monitor))
        }
    }

    pub fn spawn(app: AppHandle) {
        thread::spawn(move || {
            let mut streak = 0u8;
            loop {
                thread::sleep(Duration::from_millis(250));
                let Some(window) = app.get_webview_window("main") else {
                    break;
                };
                let Ok(origin) = window.outer_position() else {
                    continue;
                };
                let state = app.state::<OverlayState>();
                let wanted = state.hide_on_fullscreen.load(Ordering::Relaxed);
                // seen twice in a row: avoids flicker while switching windows
                streak = if wanted && fullscreen_app((origin.x, origin.y)) {
                    streak.saturating_add(1)
                } else {
                    0
                };
                let hide = streak >= 2;
                if hide != state.auto_hidden.load(Ordering::Relaxed) {
                    state.auto_hidden.store(hide, Ordering::Relaxed);
                    let _ = if hide {
                        window.hide()
                    } else if state.user_visible.load(Ordering::Relaxed) {
                        window.show()
                    } else {
                        Ok(())
                    };
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{is_shell_class, Bounds};

    const MONITOR: Bounds = Bounds {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
    };

    #[test]
    fn fullscreen_window_covers_the_monitor_but_a_maximized_one_does_not() {
        assert!(MONITOR.covers(&MONITOR));
        assert!(Bounds {
            left: -8,
            top: -8,
            right: 1928,
            bottom: 1088
        }
        .covers(&MONITOR));
        assert!(!Bounds {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032
        }
        .covers(&MONITOR));
    }

    #[test]
    fn desktop_and_taskbar_are_not_programs() {
        assert!(is_shell_class("Progman"));
        assert!(is_shell_class("Shell_TrayWnd"));
        assert!(!is_shell_class("Notepad"));
    }
}
