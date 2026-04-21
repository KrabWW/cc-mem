#!/usr/bin/env node
// cc-mem SessionStart hook — outputs recent memories for context injection
// Usage: node cc-mem-hook.mjs [project_name] [limit]
import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

const dbPath = process.env.CC_MEM_DB_PATH || path.join(os.homedir(), '.cc-mem', 'memories.db');
const explicitProject = process.argv[2] || '';
const limit = parseInt(process.argv[3] || '5', 10);

// Auto-detect project from cwd when not explicitly provided
function detectProject() {
  try {
    const repoRoot = execSync('git rev-parse --show-toplevel 2>/dev/null', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    return path.basename(repoRoot);
  } catch {
    return path.basename(process.cwd());
  }
}
const project = explicitProject || detectProject();

if (!fs.existsSync(dbPath)) {
  console.log('[cc-mem] No memories database found yet — will be created on first use.');
  process.exit(0);
}

async function main() {
  const SQL = await initSqlJs();
  const buf = fs.readFileSync(dbPath);
  const db = new SQL.Database(buf);

  // Get total counts
  const stats = db.exec('SELECT COUNT(*) FROM observations');
  const total = stats[0]?.values[0]?.[0] || 0;

  if (total === 0) {
    console.log('[cc-mem] Database is empty — no observations yet.');
    db.close();
    return;
  }

  // Get project list
  const projects = db.exec(
    'SELECT project, COUNT(*) as cnt FROM observations GROUP BY project ORDER BY MAX(created_at) DESC'
  );

  console.log(`[cc-mem] Loaded: ${total} observations across ${projects[0]?.values.length || 0} projects`);

  // Show recent observations (optionally filtered by project)
  let query, params;
  if (project) {
    query = 'SELECT type, title, project, created_at FROM observations WHERE project = ? ORDER BY created_at DESC LIMIT ?';
    params = [project, limit];
  } else {
    query = 'SELECT type, title, project, created_at FROM observations ORDER BY created_at DESC LIMIT ?';
    params = [limit];
  }

  const recent = db.exec(query, params);
  if (recent[0]?.values.length) {
    console.log(`[cc-mem] Recent ${recent[0].values.length} observations:`);
    for (const row of recent[0].values) {
      const [type, title, proj, createdAt] = row;
      const time = new Date(/** @type {string} */ (createdAt)).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      console.log(`  [${time}] (${type}) ${title} — ${proj}`);
    }
  }

  // Show knowledge count if available
  try {
    const knowledge = db.exec('SELECT COUNT(*) FROM knowledge WHERE status = \'active\'');
    const kCount = knowledge[0]?.values[0]?.[0] || 0;
    if (kCount > 0) {
      console.log(`[cc-mem] Knowledge base: ${kCount} active knowledge entries`);
    }
  } catch {
    // knowledge table may not exist yet (pre-Phase 2)
  }

  // Show projects summary
  if (projects[0]?.values.length) {
    const projectList = projects[0].values.map((r) => `${r[0]}(${r[1]})`).join(', ');
    console.log(`[cc-mem] Projects: ${projectList}`);
  }

  db.close();
}

main().catch(() => {
  // Silently fail — don't break session startup
});
