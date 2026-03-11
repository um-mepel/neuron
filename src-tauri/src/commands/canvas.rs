use crate::AppState;
use std::fs;
use std::path::Path;
use tauri::State;

#[derive(serde::Serialize)]
pub struct CanvasEntry {
    pub name: String,
    pub path: String,
}

#[tauri::command]
pub fn list_canvases(state: State<AppState>) -> Result<Vec<CanvasEntry>, String> {
    let vault = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => std::path::PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let mut entries = Vec::new();
    if let Ok(read_dir) = fs::read_dir(&vault) {
        for entry in read_dir.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.extension().map_or(false, |ext| ext == "canvas") {
                let name = path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                let rel = path
                    .strip_prefix(&vault)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .to_string();
                entries.push(CanvasEntry { name, path: rel });
            }
        }
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

#[tauri::command]
pub fn create_canvas(state: State<AppState>, name: String) -> Result<String, String> {
    let vault = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => std::path::PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let filename = format!("{}.canvas", sanitize(&name));
    let full_path = vault.join(&filename);

    if full_path.exists() {
        return Err(format!("Canvas '{}' already exists", name));
    }

    let empty = serde_json::json!({ "nodes": [], "edges": [] });
    fs::write(&full_path, serde_json::to_string_pretty(&empty).unwrap())
        .map_err(|e| e.to_string())?;

    Ok(filename)
}

#[tauri::command]
pub fn read_canvas(state: State<AppState>, path: String) -> Result<String, String> {
    let vault = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => std::path::PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let full_path = vault.join(&path);
    fs::read_to_string(&full_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_canvas(state: State<AppState>, path: String, data: String) -> Result<(), String> {
    let vault = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => std::path::PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let full_path = vault.join(&path);
    fs::write(&full_path, &data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_canvas(state: State<AppState>, path: String) -> Result<(), String> {
    let vault = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => std::path::PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let full_path = vault.join(&path);
    if full_path.exists() {
        fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn sanitize(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect()
}
