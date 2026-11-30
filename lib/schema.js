// Create the log tables automatically the first time they're needed.
let schemaReady = null;
export function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, session_id TEXT, turn INTEGER, created_at TEXT, user_message TEXT, assistant_reply TEXT, model TEXT, response_ms INTEGER, status TEXT)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS feedback (message_id TEXT, rating INTEGER, created_at TEXT)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_feedback_message ON feedback(message_id)`),
    ]).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}
