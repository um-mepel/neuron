use crate::db::NoteRecord;
use crate::AppState;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{Manager, State};
use uuid::Uuid;

#[derive(serde::Serialize)]
pub struct NoteEntry {
    pub id: String,
    pub title: String,
    pub path: String,
    pub is_folder: bool,
    pub children: Vec<NoteEntry>,
    pub updated_at: i64,
}

fn hash_content(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    hex::encode(hasher.finalize())
}

fn title_from_path(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string()
}

fn vault_dir(state: &State<AppState>) -> Result<PathBuf, String> {
    let vault = state.vault_path.lock().map_err(|e| e.to_string())?;
    vault
        .as_ref()
        .map(PathBuf::from)
        .ok_or_else(|| "No vault selected".to_string())
}

#[tauri::command]
pub fn get_vault_path(state: State<AppState>) -> Result<Option<String>, String> {
    let vault = state.vault_path.lock().map_err(|e| e.to_string())?;
    Ok(vault.clone())
}

#[tauri::command]
pub fn set_vault_path(
    app: tauri::AppHandle,
    state: State<AppState>,
    path: String,
) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;

    let notemind_dir = Path::new(&path).join(".neuron");
    fs::create_dir_all(&notemind_dir).map_err(|e| e.to_string())?;

    {
        let mut vault = state.vault_path.lock().map_err(|e| e.to_string())?;
        *vault = Some(path.clone());
    }

    let app_data_dir = app.path().app_data_dir().map_err(|e: tauri::Error| e.to_string())?;
    let config_path = app_data_dir.join("config.json");
    let config = serde_json::json!({ "vault_path": path });
    fs::write(&config_path, serde_json::to_string_pretty(&config).unwrap())
        .map_err(|e| e.to_string())?;

    let db = state.db.lock().map_err(|e| e.to_string())?;
    sync_vault_to_db(&db, &path).map_err(|e| e.to_string())?;

    Ok(())
}

fn sync_vault_to_db(
    db: &crate::db::Database,
    vault_path: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let vault = Path::new(vault_path);
    sync_directory(db, vault, vault)?;
    Ok(())
}

fn sync_directory(
    db: &crate::db::Database,
    dir: &Path,
    vault_root: &Path,
) -> Result<(), Box<dyn std::error::Error>> {
    if !dir.exists() {
        return Ok(());
    }

    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();

        if path
            .file_name()
            .map_or(false, |n| n.to_str().map_or(false, |s| s.starts_with('.')))
        {
            continue;
        }

        if path.is_dir() {
            sync_directory(db, &path, vault_root)?;
        } else if path
            .extension()
            .map_or(false, |ext| ext == "md" || ext == "note")
        {
            let rel_path = path
                .strip_prefix(vault_root)
                .unwrap_or(&path)
                .to_string_lossy()
                .to_string();

            if db.get_note_by_path(&rel_path)?.is_none() {
                let mut title = title_from_path(&path);
                let mut content = String::new();

                if path.extension().map_or(false, |ext| ext == "note") {
                    if let Ok(raw) = fs::read_to_string(&path) {
                        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                            if let Some(t) = json.get("title").and_then(|t| t.as_str()) {
                                if !t.trim().is_empty() {
                                    title = t.to_string();
                                }
                            }
                            if let Some(c) = json.get("content").and_then(|c| c.as_str()) {
                                content = c.to_string();
                            }
                        }
                    }
                } else if let Ok(c) = fs::read_to_string(&path) {
                    content = c;
                }

                let now = chrono::Utc::now().timestamp();
                let record = NoteRecord {
                    id: Uuid::new_v4().to_string(),
                    title,
                    path: rel_path,
                    content_hash: hash_content(&content),
                    created_at: now,
                    updated_at: now,
                };
                db.upsert_note(&record)?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn create_note(
    state: State<AppState>,
    title: String,
    folder: Option<String>,
) -> Result<NoteRecord, String> {
    let vault = vault_dir(&state)?;

    // Store notes as structured `.note` files instead of raw markdown.
    let filename = format!("{}.note", sanitize_filename(&title));
    let rel_path = match &folder {
        Some(f) if !f.is_empty() => format!("{}/{}", f, filename),
        _ => filename,
    };
    let full_path = vault.join(&rel_path);

    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let initial_content = format!("# {}\n\n", title);

    let file_json = serde_json::json!({
        "version": 1,
        "title": title,
        "content": initial_content,
        "created_at": chrono::Utc::now().timestamp(),
        "updated_at": chrono::Utc::now().timestamp(),
    });

    fs::write(&full_path, serde_json::to_string_pretty(&file_json).unwrap())
        .map_err(|e| e.to_string())?;

    let record = NoteRecord {
        id: Uuid::new_v4().to_string(),
        title: title.clone(),
        path: rel_path,
        content_hash: hash_content(&initial_content),
        created_at: file_json["created_at"].as_i64().unwrap_or(0),
        updated_at: file_json["updated_at"].as_i64().unwrap_or(0),
    };

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.upsert_note(&record).map_err(|e| e.to_string())?;

    Ok(record)
}

#[tauri::command]
pub fn read_note(state: State<AppState>, path: String) -> Result<String, String> {
    let vault = vault_dir(&state)?;
    let full_path = vault.join(&path);
    let raw = fs::read_to_string(&full_path).map_err(|e| e.to_string())?;

    // Support both legacy `.md` files and new structured `.note` files.
    if full_path
        .extension()
        .map_or(false, |ext| ext == "note")
    {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(content) = json.get("content").and_then(|c| c.as_str()) {
                return Ok(content.to_string());
            }
        }
    }

    Ok(raw)
}

#[tauri::command]
pub fn update_note(
    state: State<AppState>,
    id: String,
    content: String,
) -> Result<NoteRecord, String> {
    let vault = vault_dir(&state)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let notes = db.get_all_notes().map_err(|e| e.to_string())?;
    let note = notes
        .iter()
        .find(|n| n.id == id)
        .ok_or("Note not found")?;

    let full_path = vault.join(&note.path);
    // If this is a structured `.note` file, update its JSON; otherwise write raw content.
    if full_path
        .extension()
        .map_or(false, |ext| ext == "note")
    {
        let mut json = if let Ok(raw) = fs::read_to_string(&full_path) {
            serde_json::from_str::<serde_json::Value>(&raw).unwrap_or_else(|_| serde_json::json!({}))
        } else {
            serde_json::json!({})
        };
        json["version"] = serde_json::json!(1);
        json["title"] = serde_json::json!(extract_title_from_content(&content).unwrap_or_else(|| note.title.clone()));
        json["content"] = serde_json::json!(content);
        json["created_at"] = serde_json::json!(note.created_at);
        json["updated_at"] = serde_json::json!(chrono::Utc::now().timestamp());

        fs::write(&full_path, serde_json::to_string_pretty(&json).unwrap())
            .map_err(|e| e.to_string())?;
    } else {
        fs::write(&full_path, &content).map_err(|e| e.to_string())?;
    }

    let title = extract_title_from_content(&content).unwrap_or_else(|| note.title.clone());
    let now = chrono::Utc::now().timestamp();
    let updated = NoteRecord {
        id: note.id.clone(),
        title,
        path: note.path.clone(),
        content_hash: hash_content(&content),
        created_at: note.created_at,
        updated_at: now,
    };

    db.upsert_note(&updated).map_err(|e| e.to_string())?;
    Ok(updated)
}

#[tauri::command]
pub fn delete_note(state: State<AppState>, id: String, path: String) -> Result<(), String> {
    let vault = vault_dir(&state)?;
    let full_path = vault.join(&path);

    if full_path.exists() {
        fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    }

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.delete_note(&id).map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
pub fn list_notes(state: State<AppState>) -> Result<Vec<NoteEntry>, String> {
    let vault = vault_dir(&state)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let notes = db.get_all_notes().map_err(|e| e.to_string())?;

    let tree = build_file_tree(&vault, &notes);
    Ok(tree)
}

fn build_file_tree(vault: &Path, notes: &[NoteRecord]) -> Vec<NoteEntry> {
    let mut entries: Vec<NoteEntry> = Vec::new();

    if !vault.exists() {
        return entries;
    }

    if let Ok(read_dir) = fs::read_dir(vault) {
        let mut items: Vec<_> = read_dir.filter_map(|e| e.ok()).collect();
        items.sort_by_key(|e| e.file_name());

        for entry in items {
            let path = entry.path();
            let name = path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();

            if name.starts_with('.') {
                continue;
            }

            if path.is_dir() {
                let rel = path
                    .strip_prefix(vault)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .to_string();
                let children = build_file_tree(&path, notes);
                entries.push(NoteEntry {
                    id: String::new(),
                    title: name,
                    path: rel,
                    is_folder: true,
                    children,
                    updated_at: 0,
                });
            } else if path
                .extension()
                .map_or(false, |ext| ext == "md" || ext == "note")
            {
                let rel = path
                    .strip_prefix(vault)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .to_string();

                let note = notes.iter().find(|n| n.path == rel);
                entries.push(NoteEntry {
                    id: note.map_or(String::new(), |n| n.id.clone()),
                    title: title_from_path(&path),
                    path: rel,
                    is_folder: false,
                    children: vec![],
                    updated_at: note.map_or(0, |n| n.updated_at),
                });
            }
        }
    }

    entries
}

#[tauri::command]
pub fn create_folder(
    state: State<AppState>,
    title: String,
    parent: Option<String>,
) -> Result<String, String> {
    let vault = vault_dir(&state)?;
    let folder_name = sanitize_filename(&title);
    let rel_path = match &parent {
        Some(p) if !p.is_empty() => format!("{}/{}", p, folder_name),
        _ => folder_name,
    };
    let full_path = vault.join(&rel_path);
    fs::create_dir_all(&full_path).map_err(|e| e.to_string())?;
    Ok(rel_path)
}

#[tauri::command]
pub fn move_note_to_folder(
    state: State<AppState>,
    note_id: String,
    folder_path: String,
) -> Result<(), String> {
    let vault = vault_dir(&state)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let notes = db.get_all_notes().map_err(|e| e.to_string())?;
    let note = notes
        .iter()
        .find(|n| n.id == note_id)
        .ok_or("Note not found")?;

    let old_full = vault.join(&note.path);
    let filename = Path::new(&note.path)
        .file_name()
        .ok_or("Invalid note path")?
        .to_string_lossy()
        .to_string();

    let new_rel = if folder_path.is_empty() {
        filename.clone()
    } else {
        format!("{}/{}", folder_path, filename)
    };
    let new_full = vault.join(&new_rel);

    if let Some(parent) = new_full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::rename(&old_full, &new_full).map_err(|e| e.to_string())?;

    let updated = crate::db::NoteRecord {
        id: note.id.clone(),
        title: note.title.clone(),
        path: new_rel,
        content_hash: note.content_hash.clone(),
        created_at: note.created_at,
        updated_at: note.updated_at,
    };
    db.upsert_note(&updated).map_err(|e| e.to_string())?;

    Ok(())
}

fn extract_title_from_content(content: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(title) = trimmed.strip_prefix("# ") {
            let title = title.trim();
            if !title.is_empty() {
                return Some(title.to_string());
            }
        }
    }
    None
}

fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect()
}
