mod commands;
mod db;
mod sidecar;
mod watcher;

use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub struct AppState {
    pub db: Mutex<db::Database>,
    pub vault_path: Mutex<Option<String>>,
    pub sidecar: sidecar::SharedSidecar,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to get app data dir");
            std::fs::create_dir_all(&app_data_dir).ok();

            let db_path = app_data_dir.join("neuron.db");
            let database = db::Database::new(&db_path)?;

            let config_path = app_data_dir.join("config.json");
            let vault_path = load_vault_path(&config_path);

            let sidecar_mgr = sidecar::SidecarManager::new();

            app.manage(AppState {
                db: Mutex::new(database),
                vault_path: Mutex::new(vault_path),
                sidecar: Mutex::new(sidecar_mgr),
            });

            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                if let Err(e) = auto_setup_ml(&app_handle) {
                    log::error!("ML setup failed: {}", e);
                    let _ = app_handle.emit("ml-setup-progress", format!("error:{}", e));
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::notes::create_note,
            commands::notes::read_note,
            commands::notes::update_note,
            commands::notes::delete_note,
            commands::notes::list_notes,
            commands::notes::get_vault_path,
            commands::notes::set_vault_path,
            commands::notes::create_folder,
            commands::notes::move_note_to_folder,
            commands::clusters::get_clusters,
            commands::clusters::get_cluster_notes,
            commands::search::search_notes,
            commands::ml::stop_sidecar,
            commands::ml::sidecar_status,
            commands::ml::embed_note,
            commands::ml::recluster,
            commands::ml::get_topics,
            commands::ml::get_neighbors,
            commands::ml::semantic_search,
            commands::ml::extract_tags,
            commands::ml::merge_clusters,
            commands::ml::get_umap_coords,
            commands::ml::get_hierarchy,
            commands::ml::save_ml_state,
            commands::ml::load_ml_state,
            commands::backlinks::get_backlinks,
            commands::backlinks::parse_and_store_backlinks,
            commands::canvas::list_canvases,
            commands::canvas::create_canvas,
            commands::canvas::read_canvas,
            commands::canvas::save_canvas,
            commands::canvas::delete_canvas,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn load_vault_path(config_path: &std::path::Path) -> Option<String> {
    let data = std::fs::read_to_string(config_path).ok()?;
    let config: serde_json::Value = serde_json::from_str(&data).ok()?;
    config.get("vault_path")?.as_str().map(String::from)
}

fn emit_progress(app: &tauri::AppHandle, msg: &str) {
    log::info!("ML setup: {}", msg);
    let _ = app.emit("ml-setup-progress", msg.to_string());
}

fn auto_setup_ml(app: &tauri::AppHandle) -> Result<(), String> {
    let ml_dir = resolve_ml_sidecar_dir()?;
    let main_py = ml_dir.join("main.py");
    let requirements = ml_dir.join("requirements.txt");

    if !main_py.exists() {
        return Err(format!("ml-sidecar/main.py not found at {:?}", main_py));
    }

    emit_progress(app, "Finding Python...");
    let system_python = find_python()?;

    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let venv_dir = app_data.join("ml-venv");
    let venv_python = if cfg!(target_os = "windows") {
        venv_dir.join("Scripts").join("python.exe")
    } else {
        venv_dir.join("bin").join("python3")
    };

    if !venv_python.exists() {
        emit_progress(app, "Creating Python environment...");
        let output = Command::new(&system_python)
            .args(["-m", "venv", venv_dir.to_str().unwrap()])
            .output()
            .map_err(|e| format!("Failed to create venv: {}", e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("venv creation failed: {}", stderr));
        }
    }

    let marker = venv_dir.join(".deps-installed-v1");
    if !marker.exists() {
        emit_progress(app, "Installing ML dependencies (first launch, may take a few minutes)...");

        let pip = if cfg!(target_os = "windows") {
            venv_dir.join("Scripts").join("pip.exe")
        } else {
            venv_dir.join("bin").join("pip")
        };

        let _ = Command::new(&venv_python)
            .args(["-m", "pip", "install", "--upgrade", "pip"])
            .output();

        let output = Command::new(&pip)
            .args(["install", "-r", requirements.to_str().unwrap()])
            .output()
            .map_err(|e| format!("pip install failed: {}", e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Dependency install failed: {}", stderr));
        }

        std::fs::write(&marker, "ok").map_err(|e| e.to_string())?;
    }

    emit_progress(app, "Starting ML engine...");

    {
        let state = app.state::<AppState>();
        let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
        sidecar.start(
            venv_python.to_str().unwrap(),
            main_py.to_str().unwrap(),
        )?;
    }

    emit_progress(app, "ready");

    // Bulk-index existing notes
    if let Err(e) = bulk_index_vault(app) {
        log::warn!("Bulk index skipped: {}", e);
    }

    Ok(())
}

fn bulk_index_vault(app: &tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();

    let vault_path = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.clone() {
            Some(p) => p,
            None => return Err("No vault selected".to_string()),
        }
    };

    let notes = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.get_all_notes().map_err(|e| e.to_string())?
    };

    if notes.is_empty() {
        log::info!("No notes in DB to index");
        return Ok(());
    }

    emit_progress(app, &format!("Indexing {} notes...", notes.len()));

    let vault = PathBuf::from(&vault_path);
    let mut embedded = 0;

    {
        let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;

        for note in &notes {
            let full_path = vault.join(&note.path);
            let raw = match std::fs::read_to_string(&full_path) {
                Ok(c) => c,
                Err(_) => continue,
            };

            // Extract embeddable text from either legacy `.md` notes or new structured `.note` files.
            let mut text = String::new();
            if full_path
                .extension()
                .map_or(false, |ext| ext == "note")
            {
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(title) = json.get("title").and_then(|t| t.as_str()) {
                        if !title.trim().is_empty() {
                            text.push_str(title.trim());
                            text.push_str("\n\n");
                        }
                    }
                    if let Some(content) = json.get("content").and_then(|c| c.as_str()) {
                        text.push_str(content);
                    }
                }
            } else {
                text = raw;
            }

            if text.trim().len() < 15 {
                continue;
            }

            let cmd = sidecar::SidecarCommand::Embed {
                id: note.id.clone(),
                text,
            };

            match sidecar.send_command(&cmd) {
                Ok(_) => {
                    embedded += 1;
                    log::info!("Indexed note: {} ({})", note.title, note.id);
                }
                Err(e) => {
                    log::warn!("Failed to embed {}: {}", note.title, e);
                }
            }
        }

        // Embed folders by concatenating their children's content
        let vault_root = vault.clone();
        embed_folders_recursive(&vault_root, &vault_root, &notes, &mut sidecar, &mut embedded);

        if embedded >= 2 {
            emit_progress(app, "Clustering...");
            log::info!("Sending recluster command for {} embedded notes+folders", embedded);
            match sidecar.send_command(&sidecar::SidecarCommand::Recluster) {
                Ok(response) => {
                    let status = response.get("status").and_then(|s| s.as_str()).unwrap_or("unknown");
                    let topic_count = response
                        .get("topic_count")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    log::info!("Clustered {} notes into {} topics", embedded, topic_count);
                    if status == "error" {
                        let msg = response.get("message").and_then(|m| m.as_str()).unwrap_or("no message");
                        log::error!("Recluster error: {}", msg);
                    }

                    // Persist clusters to DB
                    if let Ok(db) = state.db.lock() {
                        let _ = db.clear_all_clusters();

                        if let Some(clusters) = response.get("clusters").and_then(|c| c.as_array()) {
                            let now = chrono::Utc::now().timestamp();
                            for cluster in clusters {
                                let cluster_id = cluster
                                    .get("id")
                                    .and_then(|i| i.as_i64())
                                    .unwrap_or(0)
                                    .to_string();
                                let topic = cluster
                                    .get("topic")
                                    .and_then(|t| t.as_str())
                                    .unwrap_or("")
                                    .to_string();
                                let keywords = cluster
                                    .get("keywords")
                                    .and_then(|k| k.as_str())
                                    .unwrap_or("")
                                    .to_string();

                                let _ = db.upsert_cluster(&db::ClusterRecord {
                                    id: cluster_id,
                                    topic_label: topic,
                                    keyword_summary: keywords,
                                    is_auto: true,
                                    created_at: now,
                                });
                            }
                        }

                        if let Some(assignments) = response.get("assignments").and_then(|a| a.as_array()) {
                            for assignment in assignments {
                                if let Ok(a) = serde_json::from_value::<sidecar::ClusterAssignment>(assignment.clone()) {
                                    if a.cluster_id >= 0 {
                                        let _ = db.set_note_cluster(
                                            &a.note_id,
                                            &a.cluster_id.to_string(),
                                            a.probability,
                                        );
                                    }
                                }
                            }
                        }
                    }

                    // Send results to frontend
                    let _ = app.emit("ml-sync-complete", response);
                }
                Err(e) => {
                    log::warn!("Recluster failed: {}", e);
                }
            }
        }
    }

    log::info!("Bulk index complete: {} of {} notes embedded", embedded, notes.len());
    emit_progress(app, "ready");

    Ok(())
}

fn embed_folders_recursive(
    dir: &std::path::Path,
    vault_root: &std::path::Path,
    notes: &[db::NoteRecord],
    sidecar: &mut sidecar::SidecarManager,
    embedded: &mut i32,
) {
    let Ok(read_dir) = std::fs::read_dir(dir) else { return };
    let mut items: Vec<_> = read_dir.filter_map(|e| e.ok()).collect();
    items.sort_by_key(|e| e.file_name());

    for entry in &items {
        let path = entry.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        if name.starts_with('.') || !path.is_dir() {
            continue;
        }

        embed_folders_recursive(&path, vault_root, notes, sidecar, embedded);

        let rel = path
            .strip_prefix(vault_root)
            .unwrap_or(&path)
            .to_string_lossy()
            .to_string();

        let mut combined = String::new();
        collect_folder_content(&path, vault_root, notes, &mut combined);

        if combined.trim().len() < 15 {
            continue;
        }

        let folder_id = format!("folder:{}", rel);
        let cmd = sidecar::SidecarCommand::Embed {
            id: folder_id.clone(),
            text: combined,
        };

        match sidecar.send_command(&cmd) {
            Ok(_) => {
                *embedded += 1;
                log::info!("Indexed folder: {} ({})", name, folder_id);
            }
            Err(e) => {
                log::warn!("Failed to embed folder {}: {}", name, e);
            }
        }
    }
}

fn collect_folder_content(
    dir: &std::path::Path,
    vault_root: &std::path::Path,
    notes: &[db::NoteRecord],
    output: &mut String,
) {
    let Ok(read_dir) = std::fs::read_dir(dir) else { return };

    for entry in read_dir.filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.is_dir() {
            collect_folder_content(&path, vault_root, notes, output);
        } else if path
            .extension()
            .map_or(false, |ext| ext == "md" || ext == "note")
        {
            if let Ok(raw) = std::fs::read_to_string(&path) {
                let mut content = String::new();
                if path
                    .extension()
                    .map_or(false, |ext| ext == "note")
                {
                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if let Some(title) = json.get("title").and_then(|t| t.as_str()) {
                            if !title.trim().is_empty() {
                                content.push_str(title.trim());
                                content.push_str("\n\n");
                            }
                        }
                        if let Some(body) = json.get("content").and_then(|c| c.as_str()) {
                            content.push_str(body);
                        }
                    }
                } else {
                    content = raw;
                }

                if !content.is_empty() {
                    if !output.is_empty() {
                        output.push_str("\n\n");
                    }
                    output.push_str(&content);
                }
            }
        }
    }
}

fn find_python() -> Result<String, String> {
    let candidates = ["python3", "python", "/usr/bin/python3", "/usr/local/bin/python3"];

    for candidate in &candidates {
        if let Ok(output) = Command::new(candidate).args(["--version"]).output() {
            if output.status.success() {
                let version = String::from_utf8_lossy(&output.stdout);
                if version.contains("Python 3") || String::from_utf8_lossy(&output.stderr).contains("Python 3") {
                    return Ok(candidate.to_string());
                }
            }
        }
    }

    let extra_paths = [
        format!("{}/.pyenv/shims/python3", std::env::var("HOME").unwrap_or_default()),
        "/opt/homebrew/bin/python3".to_string(),
    ];

    for candidate in &extra_paths {
        if let Ok(output) = Command::new(candidate).args(["--version"]).output() {
            if output.status.success() {
                return Ok(candidate.clone());
            }
        }
    }

    Err("Python 3 not found. Please install Python 3.10 or later.".to_string())
}

fn resolve_ml_sidecar_dir() -> Result<PathBuf, String> {
    let candidates = [
        std::env::current_dir().ok().map(|p| p.join("ml-sidecar")),
        std::env::current_dir().ok().map(|p| p.join("../ml-sidecar")),
        std::env::current_exe().ok().and_then(|p| {
            p.parent()
                .and_then(|p| p.parent())
                .and_then(|p| p.parent())
                .map(|p| p.join("ml-sidecar"))
        }),
    ];

    for candidate in candidates.iter().flatten() {
        if candidate.join("main.py").exists() {
            return candidate
                .canonicalize()
                .map_err(|e| format!("Path error: {}", e));
        }
    }

    Err("Could not find ml-sidecar directory. Searched relative to working directory and executable.".to_string())
}
