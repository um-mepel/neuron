use crate::sidecar::{SidecarCommand, ClusterAssignment};
use crate::AppState;
use tauri::State;

#[tauri::command]
pub fn stop_sidecar(state: State<AppState>) -> Result<(), String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.stop();
    Ok(())
}

#[tauri::command]
pub fn sidecar_status(state: State<AppState>) -> Result<bool, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    Ok(sidecar.is_running())
}

#[tauri::command]
pub fn embed_note(
    state: State<AppState>,
    id: String,
    text: String,
) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    let response = sidecar.send_command(&SidecarCommand::Embed {
        id: id.clone(),
        text,
    })?;

    if response.get("status").and_then(|s| s.as_str()) == Some("error") {
        return Err(response
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Unknown error")
            .to_string());
    }

    Ok(response)
}

#[tauri::command]
pub fn recluster(state: State<AppState>) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    let response = sidecar.send_command(&SidecarCommand::Recluster)?;

    if response.get("status").and_then(|s| s.as_str()) == Some("ok") {
        if let Some(assignments) = response.get("assignments").and_then(|a| a.as_array()) {
            let db = state.db.lock().map_err(|e| e.to_string())?;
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

                    let _ = db.upsert_cluster(&crate::db::ClusterRecord {
                        id: cluster_id,
                        topic_label: topic,
                        keyword_summary: keywords,
                        is_auto: true,
                        created_at: now,
                    });
                }
            }

            for assignment in assignments {
                if let Ok(a) =
                    serde_json::from_value::<ClusterAssignment>(assignment.clone())
                {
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

    Ok(response)
}

#[tauri::command]
pub fn get_topics(state: State<AppState>) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::GetTopics)
}

#[tauri::command]
pub fn get_neighbors(
    state: State<AppState>,
    id: String,
    k: Option<usize>,
) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::GetNeighbors {
        id,
        k: k.unwrap_or(5),
    })
}

#[tauri::command]
pub fn semantic_search(
    state: State<AppState>,
    query: String,
    k: Option<usize>,
) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::Search {
        query,
        k: k.unwrap_or(10),
    })
}

#[tauri::command]
pub fn extract_tags(
    state: State<AppState>,
    id: String,
    text: String,
) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::ExtractTags { id, text })
}

#[tauri::command]
pub fn merge_clusters(
    state: State<AppState>,
    cluster_ids: Vec<String>,
) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::MergeClusters { cluster_ids })
}

#[tauri::command]
pub fn get_umap_coords(state: State<AppState>) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::GetUmapCoords)
}

#[tauri::command]
pub fn get_hierarchy(state: State<AppState>) -> Result<serde_json::Value, String> {
    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::GetHierarchy)
}

#[tauri::command]
pub fn save_ml_state(state: State<AppState>) -> Result<serde_json::Value, String> {
    let vault = state.vault_path.lock().map_err(|e| e.to_string())?;
    let vault_path = vault
        .as_ref()
        .ok_or("No vault selected")?;
    let state_path = format!("{}/.neuron/ml", vault_path);
    std::fs::create_dir_all(&state_path).map_err(|e| e.to_string())?;

    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::SaveState { path: state_path })
}

#[tauri::command]
pub fn load_ml_state(state: State<AppState>) -> Result<serde_json::Value, String> {
    let vault = state.vault_path.lock().map_err(|e| e.to_string())?;
    let vault_path = vault
        .as_ref()
        .ok_or("No vault selected")?;
    let state_path = format!("{}/.neuron/ml", vault_path);

    let mut sidecar = state.sidecar.lock().map_err(|e| e.to_string())?;
    sidecar.send_command(&SidecarCommand::LoadState { path: state_path })
}
