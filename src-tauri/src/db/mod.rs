use rusqlite::{Connection, Result, params};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteRecord {
    pub id: String,
    pub title: String,
    pub path: String,
    pub content_hash: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ClusterRecord {
    pub id: String,
    pub topic_label: String,
    pub keyword_summary: String,
    pub is_auto: bool,
    pub created_at: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteClusterRecord {
    pub note_id: String,
    pub cluster_id: String,
    pub probability: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BacklinkRecord {
    pub source_id: String,
    pub target_id: String,
    pub context_snippet: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TagRecord {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteTagRecord {
    pub note_id: String,
    pub tag_id: String,
    pub is_inferred: bool,
    pub confidence: f64,
}

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn new(path: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let conn = Connection::open(path)?;
        let db = Database { conn };
        db.initialize_schema()?;
        Ok(db)
    }

    fn initialize_schema(&self) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                content_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS embeddings_cache (
                note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
                embedding BLOB NOT NULL,
                model_version TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS clusters (
                id TEXT PRIMARY KEY,
                topic_label TEXT NOT NULL DEFAULT '',
                keyword_summary TEXT NOT NULL DEFAULT '',
                is_auto INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS note_clusters (
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                cluster_id TEXT NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
                probability REAL NOT NULL DEFAULT 0.0,
                PRIMARY KEY (note_id, cluster_id)
            );

            CREATE TABLE IF NOT EXISTS backlinks (
                source_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                target_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                context_snippet TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (source_id, target_id)
            );

            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE
            );

            CREATE TABLE IF NOT EXISTS note_tags (
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                is_inferred INTEGER NOT NULL DEFAULT 0,
                confidence REAL NOT NULL DEFAULT 0.0,
                PRIMARY KEY (note_id, tag_id)
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                title,
                content,
                content_rowid='rowid'
            );
            ",
        )?;
        Ok(())
    }

    pub fn upsert_note(&self, note: &NoteRecord) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute(
            "INSERT INTO notes (id, title, path, content_hash, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                content_hash = excluded.content_hash,
                updated_at = excluded.updated_at",
            params![
                note.id,
                note.title,
                note.path,
                note.content_hash,
                note.created_at,
                note.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_note(&self, id: &str) -> Result<(), Box<dyn std::error::Error>> {
        self.conn
            .execute("DELETE FROM notes WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn get_note_by_path(&self, path: &str) -> Result<Option<NoteRecord>, Box<dyn std::error::Error>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, title, path, content_hash, created_at, updated_at FROM notes WHERE path = ?1")?;

        let result = stmt
            .query_row(params![path], |row| {
                Ok(NoteRecord {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    path: row.get(2)?,
                    content_hash: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })
            .ok();

        Ok(result)
    }

    pub fn get_all_notes(&self) -> Result<Vec<NoteRecord>, Box<dyn std::error::Error>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, path, content_hash, created_at, updated_at FROM notes ORDER BY updated_at DESC",
        )?;

        let notes = stmt
            .query_map([], |row| {
                Ok(NoteRecord {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    path: row.get(2)?,
                    content_hash: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(notes)
    }

    pub fn upsert_cluster(&self, cluster: &ClusterRecord) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute(
            "INSERT INTO clusters (id, topic_label, keyword_summary, is_auto, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
                topic_label = excluded.topic_label,
                keyword_summary = excluded.keyword_summary",
            params![
                cluster.id,
                cluster.topic_label,
                cluster.keyword_summary,
                cluster.is_auto,
                cluster.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_all_clusters(&self) -> Result<Vec<ClusterRecord>, Box<dyn std::error::Error>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, topic_label, keyword_summary, is_auto, created_at FROM clusters ORDER BY created_at DESC",
        )?;

        let clusters = stmt
            .query_map([], |row| {
                Ok(ClusterRecord {
                    id: row.get(0)?,
                    topic_label: row.get(1)?,
                    keyword_summary: row.get(2)?,
                    is_auto: row.get(3)?,
                    created_at: row.get(4)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(clusters)
    }

    pub fn set_note_cluster(
        &self,
        note_id: &str,
        cluster_id: &str,
        probability: f64,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute(
            "INSERT INTO note_clusters (note_id, cluster_id, probability)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(note_id, cluster_id) DO UPDATE SET probability = excluded.probability",
            params![note_id, cluster_id, probability],
        )?;
        Ok(())
    }

    pub fn get_cluster_notes(&self, cluster_id: &str) -> Result<Vec<(NoteRecord, f64)>, Box<dyn std::error::Error>> {
        let mut stmt = self.conn.prepare(
            "SELECT n.id, n.title, n.path, n.content_hash, n.created_at, n.updated_at, nc.probability
             FROM notes n
             JOIN note_clusters nc ON n.id = nc.note_id
             WHERE nc.cluster_id = ?1
             ORDER BY nc.probability DESC",
        )?;

        let results = stmt
            .query_map(params![cluster_id], |row| {
                Ok((
                    NoteRecord {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        path: row.get(2)?,
                        content_hash: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                    },
                    row.get(6)?,
                ))
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(results)
    }

    pub fn upsert_backlink(&self, backlink: &BacklinkRecord) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute(
            "INSERT INTO backlinks (source_id, target_id, context_snippet)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(source_id, target_id) DO UPDATE SET context_snippet = excluded.context_snippet",
            params![
                backlink.source_id,
                backlink.target_id,
                backlink.context_snippet
            ],
        )?;
        Ok(())
    }

    pub fn get_backlinks_for(&self, note_id: &str) -> Result<Vec<(NoteRecord, String)>, Box<dyn std::error::Error>> {
        let mut stmt = self.conn.prepare(
            "SELECT n.id, n.title, n.path, n.content_hash, n.created_at, n.updated_at, b.context_snippet
             FROM notes n
             JOIN backlinks b ON n.id = b.source_id
             WHERE b.target_id = ?1",
        )?;

        let results = stmt
            .query_map(params![note_id], |row| {
                Ok((
                    NoteRecord {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        path: row.get(2)?,
                        content_hash: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                    },
                    row.get(6)?,
                ))
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(results)
    }

    pub fn search_notes_fts(&self, query: &str) -> Result<Vec<NoteRecord>, Box<dyn std::error::Error>> {
        let mut stmt = self.conn.prepare(
            "SELECT n.id, n.title, n.path, n.content_hash, n.created_at, n.updated_at
             FROM notes n
             WHERE n.title LIKE '%' || ?1 || '%'
             ORDER BY n.updated_at DESC
             LIMIT 50",
        )?;

        let results = stmt
            .query_map(params![query], |row| {
                Ok(NoteRecord {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    path: row.get(2)?,
                    content_hash: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(results)
    }

    pub fn clear_note_clusters(&self, note_id: &str) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute(
            "DELETE FROM note_clusters WHERE note_id = ?1",
            params![note_id],
        )?;
        Ok(())
    }

    pub fn clear_all_clusters(&self) -> Result<(), Box<dyn std::error::Error>> {
        self.conn.execute_batch(
            "DELETE FROM note_clusters; DELETE FROM clusters;",
        )?;
        Ok(())
    }
}
