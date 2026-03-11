use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "cmd")]
pub enum SidecarCommand {
    #[serde(rename = "embed")]
    Embed { id: String, text: String },
    #[serde(rename = "search")]
    Search { query: String, k: usize },
    #[serde(rename = "recluster")]
    Recluster,
    #[serde(rename = "get_topics")]
    GetTopics,
    #[serde(rename = "get_neighbors")]
    GetNeighbors { id: String, k: usize },
    #[serde(rename = "extract_tags")]
    ExtractTags { id: String, text: String },
    #[serde(rename = "merge_clusters")]
    MergeClusters { cluster_ids: Vec<String> },
    #[serde(rename = "get_umap_coords")]
    GetUmapCoords,
    #[serde(rename = "get_hierarchy")]
    GetHierarchy,
    #[serde(rename = "remove")]
    Remove { id: String },
    #[serde(rename = "save_state")]
    SaveState { path: String },
    #[serde(rename = "load_state")]
    LoadState { path: String },
    #[serde(rename = "ping")]
    Ping,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Neighbor {
    pub id: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClusterInfo {
    pub id: i32,
    pub topic: String,
    pub keywords: String,
    pub notes: Vec<String>,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClusterAssignment {
    pub note_id: String,
    pub cluster_id: i32,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UmapCoord {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub cluster: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagInfo {
    pub tag: String,
    pub score: f64,
}

pub struct SidecarManager {
    process: Option<Child>,
    stdin: Option<std::process::ChildStdin>,
    reader: Option<BufReader<std::process::ChildStdout>>,
}

impl SidecarManager {
    pub fn new() -> Self {
        SidecarManager {
            process: None,
            stdin: None,
            reader: None,
        }
    }

    pub fn start(&mut self, python_path: &str, script_path: &str) -> Result<(), String> {
        let mut child = Command::new(python_path)
            .arg(script_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|e| format!("Failed to start ML sidecar: {}", e))?;

        let stdin = child.stdin.take().ok_or("Failed to open stdin")?;
        let stdout = child.stdout.take().ok_or("Failed to open stdout")?;
        let reader = BufReader::new(stdout);

        self.process = Some(child);
        self.stdin = Some(stdin);
        self.reader = Some(reader);

        let ready = self.read_response()?;
        if ready.get("status").and_then(|s| s.as_str()) != Some("ok") {
            return Err("Sidecar did not send ready signal".to_string());
        }

        log::info!("ML sidecar started successfully");
        Ok(())
    }

    pub fn send_command(&mut self, cmd: &SidecarCommand) -> Result<serde_json::Value, String> {
        let json = serde_json::to_string(cmd).map_err(|e| e.to_string())?;

        if let Some(ref mut stdin) = self.stdin {
            writeln!(stdin, "{}", json).map_err(|e| format!("Write failed: {}", e))?;
            stdin.flush().map_err(|e| format!("Flush failed: {}", e))?;
        } else {
            return Err("Sidecar not started".to_string());
        }

        self.read_response()
    }

    fn read_response(&mut self) -> Result<serde_json::Value, String> {
        if let Some(ref mut reader) = self.reader {
            let mut line = String::new();
            reader
                .read_line(&mut line)
                .map_err(|e| format!("Read failed: {}", e))?;

            if line.is_empty() {
                return Err("Sidecar closed connection".to_string());
            }

            serde_json::from_str(&line).map_err(|e| format!("Invalid JSON response: {}", e))
        } else {
            Err("Sidecar not started".to_string())
        }
    }

    pub fn is_running(&mut self) -> bool {
        if let Some(ref mut proc) = self.process {
            proc.try_wait().ok().flatten().is_none()
        } else {
            false
        }
    }

    pub fn stop(&mut self) {
        if let Some(ref mut proc) = self.process {
            let _ = proc.kill();
            let _ = proc.wait();
        }
        self.process = None;
        self.stdin = None;
        self.reader = None;
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.stop();
    }
}

pub type SharedSidecar = Mutex<SidecarManager>;
