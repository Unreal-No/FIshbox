//! Settings file in the app data folder.
//!
//! The frontend owns the format (and repairs broken values); this side only guarantees that what is
//! stored is valid JSON of a sane size, written atomically, with the previous version kept as a backup.

use std::{fs, path::Path};

use tauri::{AppHandle, Manager};

const FILE: &str = "settings.json";
const BACKUP: &str = "settings.json.bak";
const MAX_BYTES: usize = 64 * 1024;

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<Option<String>, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(read_valid(&dir.join(FILE)).or_else(|| read_valid(&dir.join(BACKUP))))
}

#[tauri::command]
pub fn store_settings(app: AppHandle, json: String) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    write_atomic(&dir, &json)
}

fn read_valid(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    validate(&text).ok()?;
    Some(text)
}

pub fn validate(json: &str) -> Result<(), String> {
    if json.len() > MAX_BYTES {
        return Err(format!("settings too large ({} bytes)", json.len()));
    }
    let value: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    if !value.is_object() {
        return Err("settings must be a JSON object".into());
    }
    Ok(())
}

pub fn write_atomic(dir: &Path, json: &str) -> Result<(), String> {
    validate(json)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let target = dir.join(FILE);
    let tmp = dir.join("settings.json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    if target.exists() {
        // keep the last good file; ignore failure (backup is best effort)
        let _ = fs::copy(&target, dir.join(BACKUP));
    }
    fs::rename(&tmp, &target).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{read_valid, validate, write_atomic, BACKUP, FILE};

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("fishbox-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn rejects_non_objects_garbage_and_huge_files() {
        assert!(validate(r#"{"count":5}"#).is_ok());
        assert!(validate("[1,2]").is_err());
        assert!(validate("not json").is_err());
        assert!(validate(&format!(r#"{{"x":"{}"}}"#, "a".repeat(70_000))).is_err());
    }

    #[test]
    fn writes_atomically_and_keeps_a_backup() {
        let dir = temp_dir("write");
        write_atomic(&dir, r#"{"count":1}"#).unwrap();
        write_atomic(&dir, r#"{"count":2}"#).unwrap();
        assert_eq!(read_valid(&dir.join(FILE)).unwrap(), r#"{"count":2}"#);
        assert_eq!(read_valid(&dir.join(BACKUP)).unwrap(), r#"{"count":1}"#);
        assert!(write_atomic(&dir, "oops").is_err());
        assert_eq!(read_valid(&dir.join(FILE)).unwrap(), r#"{"count":2}"#);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_corrupted_file_is_not_returned() {
        let dir = temp_dir("corrupt");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(FILE), "{broken").unwrap();
        assert!(read_valid(&dir.join(FILE)).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
