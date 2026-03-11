use crate::db::{BacklinkRecord, NoteRecord};
use crate::AppState;
use regex::Regex;
use std::fs;
use tauri::State;

#[derive(serde::Serialize)]
pub struct BacklinkEntry {
    pub note: NoteRecord,
    pub context: String,
}

#[tauri::command]
pub fn get_backlinks(
    state: State<AppState>,
    note_id: String,
) -> Result<Vec<BacklinkEntry>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let backlinks = db.get_backlinks_for(&note_id).map_err(|e| e.to_string())?;

    Ok(backlinks
        .into_iter()
        .map(|(note, context)| BacklinkEntry { note, context })
        .collect())
}

#[tauri::command]
pub fn parse_and_store_backlinks(
    state: State<AppState>,
    note_id: String,
    content: String,
) -> Result<Vec<String>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let all_notes = db.get_all_notes().map_err(|e| e.to_string())?;

    let link_re = Regex::new(r"\[\[([^\]]+)\]\]").map_err(|e| e.to_string())?;
    let mut linked_titles = Vec::new();

    for cap in link_re.captures_iter(&content) {
        let link_text = cap.get(1).unwrap().as_str().trim();
        linked_titles.push(link_text.to_string());

        let target = all_notes
            .iter()
            .find(|n| n.title.eq_ignore_ascii_case(link_text));

        if let Some(target_note) = target {
            let start = cap.get(0).unwrap().start();
            let context_start = content[..start]
                .rfind('\n')
                .map(|i| i + 1)
                .unwrap_or(0);
            let context_end = content[cap.get(0).unwrap().end()..]
                .find('\n')
                .map(|i| cap.get(0).unwrap().end() + i)
                .unwrap_or(content.len());
            let context = content[context_start..context_end].to_string();

            let _ = db.upsert_backlink(&BacklinkRecord {
                source_id: note_id.clone(),
                target_id: target_note.id.clone(),
                context_snippet: context,
            });
        }
    }

    Ok(linked_titles)
}
