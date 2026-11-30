-- Anonymous research log for the Digital Shepherd.
-- No IP addresses, browser details, or accounts are stored. session_id is a random
-- ID created fresh each time someone opens the page.

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,   -- random ID for this question/answer pair
  session_id      TEXT,               -- random ID for one visit (groups a conversation)
  turn            INTEGER,            -- 1 = first question in the visit, 2 = second, ...
  created_at      TEXT,               -- UTC timestamp
  user_message    TEXT,               -- visitor's question (emails and phone numbers removed)
  assistant_reply TEXT,               -- Shepherd's answer
  model           TEXT,
  response_ms     INTEGER,            -- time from question to finished answer
  status          TEXT                -- ok, error, upstream_error
);

CREATE TABLE IF NOT EXISTS feedback (
  message_id  TEXT,                   -- matches messages.id
  rating      INTEGER,                -- 1 = helpful, -1 = not helpful
  created_at  TEXT
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_message ON feedback(message_id);
