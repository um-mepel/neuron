use crate::db::NoteRecord;
use crate::AppState;
use tauri::State;

#[tauri::command]
pub fn search_notes(state: State<AppState>, query: String) -> Result<Vec<NoteRecord>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.search_notes_fts(&query).map_err(|e| e.to_string())
}
