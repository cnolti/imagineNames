import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'data', 'imgine.db');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    context_keywords TEXT DEFAULT '[]',
    custom_prompt TEXT DEFAULT '',
    generation_paused INTEGER DEFAULT 0,
    awaiting_direction INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS generated_names (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    name TEXT NOT NULL,
    reasoning TEXT,
    batch_number INTEGER,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
  );

  CREATE TABLE IF NOT EXISTS favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    name TEXT NOT NULL,
    reasoning TEXT,
    research_status TEXT DEFAULT 'pending',
    FOREIGN KEY (session_id) REFERENCES sessions(id)
  );

  CREATE TABLE IF NOT EXISTS research_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    favorite_id INTEGER NOT NULL,
    gmbh_exists INTEGER,
    trademark_exists INTEGER,
    summary TEXT,
    raw_results TEXT,
    FOREIGN KEY (favorite_id) REFERENCES favorites(id)
  );

  CREATE TABLE IF NOT EXISTS direction_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    suggestion TEXT NOT NULL,
    accepted INTEGER DEFAULT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
  );

  CREATE INDEX IF NOT EXISTS idx_generated_names_session ON generated_names(session_id);
  CREATE INDEX IF NOT EXISTS idx_favorites_session ON favorites(session_id);
  CREATE INDEX IF NOT EXISTS idx_direction_suggestions_session ON direction_suggestions(session_id);

  CREATE TABLE IF NOT EXISTS token_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    call_type TEXT NOT NULL,
    prompt_tokens INTEGER DEFAULT 0,
    candidates_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
  );

  CREATE INDEX IF NOT EXISTS idx_token_usage_session ON token_usage(session_id);

  CREATE TABLE IF NOT EXISTS gemerkt_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    name TEXT NOT NULL,
    reasoning TEXT,
    score INTEGER DEFAULT 0,
    permanent INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
  );

  CREATE INDEX IF NOT EXISTS idx_gemerkt_session ON gemerkt_items(session_id);

  CREATE TABLE IF NOT EXISTS domain_check_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    favorite_id INTEGER NOT NULL,
    domain TEXT NOT NULL,
    fetch_status TEXT NOT NULL,
    http_status INTEGER,
    content_snippet TEXT,
    llm_analysis TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (favorite_id) REFERENCES favorites(id)
  );

  CREATE INDEX IF NOT EXISTS idx_domain_check_favorite ON domain_check_results(favorite_id);
`);

// Migration: Add custom_prompt column if it doesn't exist
try {
  db.exec(`ALTER TABLE sessions ADD COLUMN custom_prompt TEXT DEFAULT ''`);
} catch (e) {
  // Column already exists, ignore
}

// Migration: Add status column to generated_names if it doesn't exist
try {
  db.exec(`ALTER TABLE generated_names ADD COLUMN status TEXT DEFAULT 'pending'`);
} catch (e) {
  // Column already exists, ignore
}

// Migration: Add domain_check_status column to favorites if it doesn't exist
try {
  db.exec(`ALTER TABLE favorites ADD COLUMN domain_check_status TEXT DEFAULT 'pending'`);
} catch (e) {
  // Column already exists, ignore
}

// Session operations
export function createSession(id: string) {
  const stmt = db.prepare('INSERT INTO sessions (id) VALUES (?)');
  stmt.run(id);
  return getSession(id);
}

export function getSession(id: string) {
  const stmt = db.prepare('SELECT * FROM sessions WHERE id = ?');
  const session = stmt.get(id) as {
    id: string;
    context_keywords: string;
    custom_prompt: string;
    generation_paused: number;
    awaiting_direction: number;
    created_at: string;
  } | undefined;

  if (session) {
    return {
      ...session,
      context_keywords: JSON.parse(session.context_keywords) as string[],
      custom_prompt: session.custom_prompt || '',
      generation_paused: Boolean(session.generation_paused),
      awaiting_direction: Boolean(session.awaiting_direction)
    };
  }
  return null;
}

export function updateSessionKeywords(id: string, keywords: string[], customPrompt?: string) {
  if (customPrompt !== undefined) {
    const stmt = db.prepare('UPDATE sessions SET context_keywords = ?, custom_prompt = ? WHERE id = ?');
    stmt.run(JSON.stringify(keywords), customPrompt, id);
  } else {
    const stmt = db.prepare('UPDATE sessions SET context_keywords = ? WHERE id = ?');
    stmt.run(JSON.stringify(keywords), id);
  }
  return getSession(id);
}

export function updateSessionState(id: string, paused: boolean, awaitingDirection: boolean) {
  const stmt = db.prepare('UPDATE sessions SET generation_paused = ?, awaiting_direction = ? WHERE id = ?');
  stmt.run(paused ? 1 : 0, awaitingDirection ? 1 : 0, id);
}

// Generated names operations
export function addGeneratedNames(sessionId: string, names: { name: string; reasoning: string }[], batchNumber: number) {
  const stmt = db.prepare('INSERT INTO generated_names (session_id, name, reasoning, batch_number) VALUES (?, ?, ?, ?)');
  const insertMany = db.transaction((names: { name: string; reasoning: string }[]) => {
    for (const n of names) {
      stmt.run(sessionId, n.name, n.reasoning, batchNumber);
    }
  });
  insertMany(names);
}

export function getGeneratedNames(sessionId: string, limit?: number) {
  if (limit) {
    const stmt = db.prepare(`
      SELECT * FROM generated_names
      WHERE session_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `);
    return stmt.all(sessionId, limit) as {
      id: number;
      session_id: string;
      name: string;
      reasoning: string;
      batch_number: number;
      created_at: string;
    }[];
  }
  const stmt = db.prepare(`
    SELECT * FROM generated_names
    WHERE session_id = ?
    ORDER BY created_at DESC
  `);
  return stmt.all(sessionId) as {
    id: number;
    session_id: string;
    name: string;
    reasoning: string;
    batch_number: number;
    created_at: string;
  }[];
}

export function getLatestBatchNumber(sessionId: string): number {
  const stmt = db.prepare('SELECT MAX(batch_number) as max FROM generated_names WHERE session_id = ?');
  const result = stmt.get(sessionId) as { max: number | null };
  return result.max ?? 0;
}

export function markNameAsRejected(sessionId: string, name: string) {
  const stmt = db.prepare('UPDATE generated_names SET status = ? WHERE session_id = ? AND name = ?');
  stmt.run('rejected', sessionId, name);
}

export function markNameAsAccepted(sessionId: string, name: string) {
  const stmt = db.prepare('UPDATE generated_names SET status = ? WHERE session_id = ? AND name = ?');
  stmt.run('accepted', sessionId, name);
}

export function getRejectedNames(sessionId: string) {
  const stmt = db.prepare(`
    SELECT name FROM generated_names
    WHERE session_id = ? AND status = 'rejected'
    ORDER BY created_at DESC
  `);
  return stmt.all(sessionId) as { name: string }[];
}

export function getAcceptedNames(sessionId: string) {
  const stmt = db.prepare(`
    SELECT name FROM generated_names
    WHERE session_id = ? AND status = 'accepted'
    ORDER BY created_at DESC
  `);
  return stmt.all(sessionId) as { name: string }[];
}

// Favorites operations
export function addFavorite(sessionId: string, name: string, reasoning: string) {
  const stmt = db.prepare('INSERT INTO favorites (session_id, name, reasoning) VALUES (?, ?, ?)');
  const result = stmt.run(sessionId, name, reasoning);
  return getFavorite(result.lastInsertRowid as number);
}

export function getFavorite(id: number) {
  const stmt = db.prepare('SELECT * FROM favorites WHERE id = ?');
  return stmt.get(id) as {
    id: number;
    session_id: string;
    name: string;
    reasoning: string;
    research_status: string;
    domain_check_status: string;
  } | undefined;
}

export function getFavorites(sessionId: string) {
  const stmt = db.prepare('SELECT * FROM favorites WHERE session_id = ? ORDER BY id DESC');
  return stmt.all(sessionId) as {
    id: number;
    session_id: string;
    name: string;
    reasoning: string;
    research_status: string;
    domain_check_status: string;
  }[];
}

export function deleteFavorite(id: number) {
  // Also delete associated research results and domain check results
  db.prepare('DELETE FROM research_results WHERE favorite_id = ?').run(id);
  db.prepare('DELETE FROM domain_check_results WHERE favorite_id = ?').run(id);
  const stmt = db.prepare('DELETE FROM favorites WHERE id = ?');
  return stmt.run(id);
}

export function updateFavoriteResearchStatus(id: number, status: string) {
  const stmt = db.prepare('UPDATE favorites SET research_status = ? WHERE id = ?');
  stmt.run(status, id);
}

// Research results operations
export function addResearchResult(favoriteId: number, result: {
  gmbh_exists: boolean;
  trademark_exists: boolean;
  summary: string;
  raw_results: string;
}) {
  const stmt = db.prepare(`
    INSERT INTO research_results (favorite_id, gmbh_exists, trademark_exists, summary, raw_results)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(favoriteId, result.gmbh_exists ? 1 : 0, result.trademark_exists ? 1 : 0, result.summary, result.raw_results);
  updateFavoriteResearchStatus(favoriteId, 'completed');
}

export function getResearchResult(favoriteId: number) {
  const stmt = db.prepare('SELECT * FROM research_results WHERE favorite_id = ?');
  const result = stmt.get(favoriteId) as {
    id: number;
    favorite_id: number;
    gmbh_exists: number;
    trademark_exists: number;
    summary: string;
    raw_results: string;
  } | undefined;

  if (result) {
    return {
      ...result,
      gmbh_exists: Boolean(result.gmbh_exists),
      trademark_exists: Boolean(result.trademark_exists)
    };
  }
  return null;
}

// Direction suggestions operations
export function addDirectionSuggestion(sessionId: string, suggestion: string) {
  const stmt = db.prepare('INSERT INTO direction_suggestions (session_id, suggestion) VALUES (?, ?)');
  const result = stmt.run(sessionId, suggestion);
  return result.lastInsertRowid as number;
}

export function respondToDirection(id: number, accepted: boolean) {
  const stmt = db.prepare('UPDATE direction_suggestions SET accepted = ? WHERE id = ?');
  stmt.run(accepted ? 1 : 0, id);
}

export function getAcceptedDirections(sessionId: string) {
  const stmt = db.prepare(`
    SELECT suggestion FROM direction_suggestions
    WHERE session_id = ? AND accepted = 1
    ORDER BY id DESC
  `);
  return stmt.all(sessionId) as { suggestion: string }[];
}

export function getPendingDirection(sessionId: string) {
  const stmt = db.prepare(`
    SELECT * FROM direction_suggestions
    WHERE session_id = ? AND accepted IS NULL
    ORDER BY id DESC LIMIT 1
  `);
  return stmt.get(sessionId) as {
    id: number;
    session_id: string;
    suggestion: string;
    accepted: number | null;
  } | undefined;
}

// Token usage operations
export function addTokenUsage(sessionId: string, callType: string, promptTokens: number, candidatesTokens: number, totalTokens: number) {
  const stmt = db.prepare(`
    INSERT INTO token_usage (session_id, call_type, prompt_tokens, candidates_tokens, total_tokens)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(sessionId, callType, promptTokens, candidatesTokens, totalTokens);
}

export function getTokenUsageBySession(sessionId: string) {
  const stmt = db.prepare(`
    SELECT
      SUM(prompt_tokens) as total_prompt_tokens,
      SUM(candidates_tokens) as total_candidates_tokens,
      SUM(total_tokens) as total_tokens,
      COUNT(*) as call_count
    FROM token_usage
    WHERE session_id = ?
  `);
  return stmt.get(sessionId) as {
    total_prompt_tokens: number;
    total_candidates_tokens: number;
    total_tokens: number;
    call_count: number;
  } | undefined;
}

export function getTokenUsageBySessionAndType(sessionId: string) {
  const stmt = db.prepare(`
    SELECT
      call_type,
      SUM(prompt_tokens) as prompt_tokens,
      SUM(candidates_tokens) as candidates_tokens,
      SUM(total_tokens) as total_tokens,
      COUNT(*) as call_count
    FROM token_usage
    WHERE session_id = ?
    GROUP BY call_type
  `);
  return stmt.all(sessionId) as {
    call_type: string;
    prompt_tokens: number;
    candidates_tokens: number;
    total_tokens: number;
    call_count: number;
  }[];
}

// Gemerkt items operations
export function addGemerktItem(sessionId: string, name: string, reasoning: string, score: number = 0) {
  const stmt = db.prepare('INSERT INTO gemerkt_items (session_id, name, reasoning, score) VALUES (?, ?, ?, ?)');
  const result = stmt.run(sessionId, name, reasoning, score);
  return getGemerktItem(result.lastInsertRowid as number);
}

export function getGemerktItem(id: number) {
  const stmt = db.prepare('SELECT * FROM gemerkt_items WHERE id = ?');
  const item = stmt.get(id) as {
    id: number;
    session_id: string;
    name: string;
    reasoning: string;
    score: number;
    permanent: number;
    created_at: string;
  } | undefined;

  if (item) {
    return {
      ...item,
      permanent: Boolean(item.permanent)
    };
  }
  return null;
}

export function getGemerktItems(sessionId: string) {
  const stmt = db.prepare('SELECT * FROM gemerkt_items WHERE session_id = ? ORDER BY created_at DESC');
  const items = stmt.all(sessionId) as {
    id: number;
    session_id: string;
    name: string;
    reasoning: string;
    score: number;
    permanent: number;
    created_at: string;
  }[];

  return items.map(item => ({
    ...item,
    permanent: Boolean(item.permanent)
  }));
}

export function updateGemerktScore(id: number, score: number, permanent: boolean) {
  const stmt = db.prepare('UPDATE gemerkt_items SET score = ?, permanent = ? WHERE id = ?');
  stmt.run(score, permanent ? 1 : 0, id);
  return getGemerktItem(id);
}

export function deleteGemerktItem(id: number) {
  const stmt = db.prepare('DELETE FROM gemerkt_items WHERE id = ?');
  return stmt.run(id);
}

// Domain check operations
export function updateFavoriteDomainCheckStatus(id: number, status: string) {
  const stmt = db.prepare('UPDATE favorites SET domain_check_status = ? WHERE id = ?');
  stmt.run(status, id);
}

export function addDomainCheckResult(favoriteId: number, result: {
  domain: string;
  fetch_status: string;
  http_status?: number;
  content_snippet?: string;
  llm_analysis?: string;
}) {
  const stmt = db.prepare(`
    INSERT INTO domain_check_results (favorite_id, domain, fetch_status, http_status, content_snippet, llm_analysis)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    favoriteId,
    result.domain,
    result.fetch_status,
    result.http_status || null,
    result.content_snippet || null,
    result.llm_analysis || null
  );
}

export function getDomainCheckResults(favoriteId: number) {
  const stmt = db.prepare('SELECT * FROM domain_check_results WHERE favorite_id = ? ORDER BY id ASC');
  return stmt.all(favoriteId) as {
    id: number;
    favorite_id: number;
    domain: string;
    fetch_status: string;
    http_status: number | null;
    content_snippet: string | null;
    llm_analysis: string | null;
    created_at: string;
  }[];
}

export function deleteDomainCheckResults(favoriteId: number) {
  const stmt = db.prepare('DELETE FROM domain_check_results WHERE favorite_id = ?');
  return stmt.run(favoriteId);
}

export default db;
