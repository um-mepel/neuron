use crate::db::{ClusterRecord, NoteRecord};
use crate::AppState;
use std::path::PathBuf;
use tauri::State;

#[derive(serde::Serialize)]
pub struct ClusterWithCount {
    pub cluster: ClusterRecord,
    pub note_count: usize,
}

#[tauri::command]
pub fn get_clusters(state: State<AppState>) -> Result<Vec<ClusterWithCount>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let clusters = db.get_all_clusters().map_err(|e| e.to_string())?;

    let vault: PathBuf = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let mut result = Vec::new();
    for cluster in clusters {
        let notes = db
            .get_cluster_notes(&cluster.id)
            .map_err(|e| e.to_string())?;

        // Only count notes whose files still exist on disk
        let count_existing = notes
            .iter()
            .filter(|(note, _)| vault.join(&note.path).exists())
            .count();

        result.push(ClusterWithCount {
            note_count: count_existing,
            cluster,
        });
    }

    Ok(result)
}

#[tauri::command]
pub fn get_cluster_notes(
    state: State<AppState>,
    cluster_id: String,
) -> Result<Vec<(NoteRecord, f64)>, String> {
    let vault: PathBuf = {
        let vp = state.vault_path.lock().map_err(|e| e.to_string())?;
        match vp.as_ref() {
            Some(p) => PathBuf::from(p),
            None => return Err("No vault selected".to_string()),
        }
    };

    let db = state.db.lock().map_err(|e| e.to_string())?;
    let notes = db
        .get_cluster_notes(&cluster_id)
        .map_err(|e| e.to_string())?;

    // Filter out any notes whose backing files no longer exist
    let filtered: Vec<(NoteRecord, f64)> = notes
        .into_iter()
        .filter(|(note, _)| vault.join(&note.path).exists())
        .collect();

    Ok(filtered)
}
