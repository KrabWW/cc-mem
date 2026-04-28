import type { Database as SqlJsDatabase } from 'sql.js'

const MIGRATIONS: Record<number, string[]> = {
  1: [
    `CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      project TEXT NOT NULL,
      project_path TEXT,
      started_at TEXT,
      ended_at TEXT,
      summary TEXT,
      discovery_tokens INTEGER DEFAULT 0
    )`,
    `CREATE TABLE observations (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      narrative TEXT,
      facts TEXT,
      concepts TEXT,
      files_read TEXT,
      files_modified TEXT,
      project TEXT NOT NULL,
      content_hash TEXT,
      prompt_number INTEGER,
      status TEXT NOT NULL DEFAULT 'confirmed',
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      discovery_tokens INTEGER DEFAULT 0
    )`,
    `CREATE INDEX idx_observations_project ON observations(project)`,
    `CREATE INDEX idx_observations_session ON observations(session_id)`,
    `CREATE INDEX idx_observations_created ON observations(created_at)`,
    `CREATE INDEX idx_observations_type ON observations(type)`,
    `CREATE INDEX idx_observations_status ON observations(status)`,
    `CREATE INDEX idx_observations_hash ON observations(content_hash)`,
    `CREATE INDEX idx_sessions_project ON sessions(project)`,
    `CREATE VIRTUAL TABLE observations_fts USING fts5(title, narrative, facts, concepts)`,
    `CREATE TRIGGER observations_fts_insert AFTER INSERT ON observations BEGIN
      INSERT INTO observations_fts(rowid, title, narrative, facts, concepts)
      VALUES (NEW.rowid, NEW.title, NEW.narrative, NEW.facts, NEW.concepts);
    END`,
    `CREATE TRIGGER observations_fts_update AFTER UPDATE ON observations BEGIN
      DELETE FROM observations_fts WHERE rowid = OLD.rowid;
      INSERT INTO observations_fts(rowid, title, narrative, facts, concepts)
      VALUES (NEW.rowid, NEW.title, NEW.narrative, NEW.facts, NEW.concepts);
    END`,
    `CREATE TRIGGER observations_fts_delete AFTER DELETE ON observations BEGIN
      DELETE FROM observations_fts WHERE rowid = OLD.rowid;
    END`,
    `CREATE TABLE user_prompts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT REFERENCES sessions(id),
      content TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE schema_versions (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )`,
  ],
  2: [
    `PRAGMA foreign_keys = ON`,
    `CREATE TABLE knowledge (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      entity TEXT NOT NULL,
      summary TEXT NOT NULL,
      detail TEXT,
      source_observation_id TEXT REFERENCES observations(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active',
      project TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_knowledge_kind ON knowledge(kind)`,
    `CREATE INDEX idx_knowledge_entity ON knowledge(entity)`,
    `CREATE INDEX idx_knowledge_project ON knowledge(project)`,
    `CREATE INDEX idx_knowledge_status ON knowledge(status)`,
    `CREATE INDEX idx_knowledge_source_obs ON knowledge(source_observation_id)`,
    `CREATE VIRTUAL TABLE knowledge_fts USING fts5(summary, detail, kind, entity)`,
    `CREATE TRIGGER knowledge_fts_insert AFTER INSERT ON knowledge BEGIN
      INSERT INTO knowledge_fts(rowid, summary, detail, kind, entity)
      VALUES (NEW.rowid, NEW.summary, NEW.detail, NEW.kind, NEW.entity);
    END`,
    `CREATE TRIGGER knowledge_fts_update AFTER UPDATE ON knowledge BEGIN
      DELETE FROM knowledge_fts WHERE rowid = OLD.rowid;
      INSERT INTO knowledge_fts(rowid, summary, detail, kind, entity)
      VALUES (NEW.rowid, NEW.summary, NEW.detail, NEW.kind, NEW.entity);
    END`,
    `CREATE TRIGGER knowledge_fts_delete AFTER DELETE ON knowledge BEGIN
      DELETE FROM knowledge_fts WHERE rowid = OLD.rowid;
    END`,
  ],
  3: [
    // Utility scoring columns
    `ALTER TABLE observations ADD COLUMN utility_score INTEGER NOT NULL DEFAULT 5`,
    `ALTER TABLE observations ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE observations ADD COLUMN last_accessed_at TEXT`,
    `ALTER TABLE observations ADD COLUMN score_updated_at TEXT`,
    `ALTER TABLE knowledge ADD COLUMN utility_score INTEGER NOT NULL DEFAULT 5`,
    `ALTER TABLE knowledge ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE knowledge ADD COLUMN last_accessed_at TEXT`,
    `ALTER TABLE knowledge ADD COLUMN score_updated_at TEXT`,
    // Verification columns (knowledge only)
    `ALTER TABLE knowledge ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'unverified'`,
    `ALTER TABLE knowledge ADD COLUMN verification_detail TEXT`,
    // Indexes for new columns
    `CREATE INDEX idx_observations_utility ON observations(utility_score)`,
    `CREATE INDEX idx_observations_access ON observations(access_count)`,
    `CREATE INDEX idx_knowledge_utility ON knowledge(utility_score)`,
    `CREATE INDEX idx_knowledge_verification ON knowledge(verification_status)`,
    // Embedding storage
    `CREATE TABLE embeddings (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      embedding TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_embeddings_target ON embeddings(target_type, target_id)`,
    // Pipeline audit log
    `CREATE TABLE pipeline_log (
      id TEXT PRIMARY KEY,
      observation_id TEXT NOT NULL,
      phase TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_pipeline_log_obs ON pipeline_log(observation_id)`,
  ],
  4: [
    // Quality signal columns for multi-signal composed scoring
    `ALTER TABLE knowledge ADD COLUMN quality_relevance REAL NOT NULL DEFAULT 0.5`,
    `ALTER TABLE knowledge ADD COLUMN quality_durability REAL NOT NULL DEFAULT 0.5`,
    `ALTER TABLE knowledge ADD COLUMN quality_compactness REAL NOT NULL DEFAULT 0.5`,
    `ALTER TABLE knowledge ADD COLUMN quality_uniqueness REAL NOT NULL DEFAULT 1.0`,
  ],
  5: [
    // Feedback reward loop columns
    `ALTER TABLE knowledge ADD COLUMN feedback_score REAL NOT NULL DEFAULT 0.0`,
    `ALTER TABLE knowledge ADD COLUMN positive_feedback_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE knowledge ADD COLUMN negative_feedback_count INTEGER NOT NULL DEFAULT 0`,
  ],
  6: [
    `CREATE TABLE IF NOT EXISTS working_memory (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      content TEXT NOT NULL,
      importance REAL DEFAULT 0.5,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_working_memory_session ON working_memory(session_id)`,
    `CREATE INDEX IF NOT EXISTS idx_working_memory_expires ON working_memory(expires_at)`,
  ],
  7: [
    `CREATE TABLE IF NOT EXISTS knowledge_relations (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES knowledge(id),
      target_id TEXT NOT NULL REFERENCES knowledge(id),
      relation_type TEXT NOT NULL,
      strength REAL DEFAULT 1.0,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_kr_source ON knowledge_relations(source_id)`,
    `CREATE INDEX IF NOT EXISTS idx_kr_target ON knowledge_relations(target_id)`,
    `CREATE INDEX IF NOT EXISTS idx_kr_type ON knowledge_relations(relation_type)`,
  ],
  8: [
    // Pipeline quality tracking columns
    `ALTER TABLE pipeline_log ADD COLUMN quality_score REAL`,
    `ALTER TABLE pipeline_log ADD COLUMN quality_detail TEXT`,
  ],
}

export function runMigrations(db: SqlJsDatabase): void {
  let currentVersion = 0
  let fts5Supported = true

  try {
    const result = db.exec('SELECT MAX(version) FROM schema_versions')
    if (result[0]?.values[0]?.[0]) {
      currentVersion = result[0].values[0][0] as number
    }
  } catch {
    // Table doesn't exist yet
  }

  // Check if FTS5 is supported
  try {
    db.run('CREATE VIRTUAL TABLE IF NOT EXISTS fts5_test USING fts5(test)')
    db.run('DROP TABLE IF EXISTS fts5_test')
  } catch {
    fts5Supported = false
  }

  for (const [version, statements] of Object.entries(MIGRATIONS)) {
    const v = Number(version)
    if (v > currentVersion) {
      for (const sql of statements) {
        // Skip FTS5-related statements if not supported
        if (!fts5Supported && (sql.includes('fts5') || sql.includes('observations_fts') || sql.includes('knowledge_fts'))) {
          continue
        }
        try {
          db.run(sql)
        } catch (e) {
          // Skip FTS5 statements if not supported (e.g., in sql.js without FTS5)
          if (!String(e).includes('no such module') && !String(e).includes('no such table')) {
            throw e
          }
        }
      }
      db.run(
        'INSERT INTO schema_versions (version, applied_at) VALUES (?, ?)',
        [v, new Date().toISOString()]
      )
    }
  }
}
