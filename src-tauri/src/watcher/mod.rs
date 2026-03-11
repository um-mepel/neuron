use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::mpsc;
use tauri::Emitter;

pub fn start_watcher(
    app_handle: tauri::AppHandle,
    vault_path: String,
) -> Result<RecommendedWatcher, Box<dyn std::error::Error>> {
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();

    let mut watcher = RecommendedWatcher::new(tx, Config::default())?;
    watcher.watch(Path::new(&vault_path), RecursiveMode::Recursive)?;

    let handle = app_handle.clone();
    std::thread::spawn(move || {
        while let Ok(event) = rx.recv() {
            if let Ok(event) = event {
                match event.kind {
                    EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_) => {
                        let paths: Vec<String> = event
                            .paths
                            .iter()
                            .filter(|p| p.extension().map_or(false, |ext| ext == "md"))
                            .filter(|p| {
                                !p.components().any(|c| {
                                    c.as_os_str()
                                        .to_str()
                                        .map_or(false, |s| s.starts_with('.'))
                                })
                            })
                            .map(|p| p.to_string_lossy().to_string())
                            .collect();

                        if !paths.is_empty() {
                            let _ = handle.emit("vault-changed", paths);
                        }
                    }
                    _ => {}
                }
            }
        }
    });

    Ok(watcher)
}
