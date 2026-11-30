// Cloudflare Pages Function: POST /api/chat
// Keeps the Anthropic API key on the server, streams Claude's reply back to the page,
// and (if a D1 database is bound as DB) saves an anonymous copy of each exchange.
//
// Settings (Cloudflare dashboard > your Pages project > Settings):
//   Variables and Secrets:
//     ANTHROPIC_API_KEY  (required, add as a Secret)
//     MODEL              (optional, defaults to claude-opus-5-5; claude-sonnet-5-5 costs much less)
//     ALLOWED_ORIGINS    (optional, comma-separated, e.g. https://digitalshepherd.org,https://www.digitalshepherd.org)
//   Bindings:
//     DB                 (optional D1 database for anonymous research logging)

import { SYSTEM_PROMPT } from "../../lib/prompt.js";
import { ensureSchema } from "../../lib/schema.js";

const MAX_TURNS = 20;        // how much conversation history is sent each time
const MAX_CHARS = 4000;      // longest single message accepted
const MAX_TOKENS = 1200;     // longest reply Claude may write

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Strip contact details people sometimes type into chats.
function redact(text) {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone removed]");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function saveLog(db, row) {
  if (!db) return;
  try {
    await ensureSchema(db);
    await db
      .prepare(
        `INSERT INTO messages (id, session_id, turn, created_at, user_message, assistant_reply, model, response_ms, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
      )
      .bind(
        row.id, row.sessionId, row.turn, row.createdAt,
        redact(row.userMessage), row.reply, row.model, row.responseMs, row.status
      )
      .run();
  } catch (e) {
    console.log("Log write failed", e);
  }
}

// Read the copy of the stream, collect the reply text, then save it.
async function collectAndLog(stream, db, row, started) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "", reply = "", status = "ok";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const event = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of event.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            const data = JSON.parse(line.slice(5).trim());
            if (data.type === "content_block_delta" && data.delta?.type === "text_delta") {
              reply += data.delta.text;
            } else if (data.type === "error") {
              status = "error";
            }
          } catch {}
        }
      }
    }
  } catch {
    status = "error";
  }
  if (!reply && status === "ok") status = "error";
  await saveLog(db, { ...row, reply, status, responseMs: Date.now() - started });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const started = Date.now();

  if (!env.ANTHROPIC_API_KEY) {
    return json({ error: "The Digital Shepherd is not configured yet." }, 500);
  }

  // Only answer requests coming from the site itself.
  if (env.ALLOWED_ORIGINS) {
    const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
    const origin = request.headers.get("origin");
    if (origin && !allowed.includes(origin)) {
      return json({ error: "Not allowed." }, 403);
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad request." }, 400);
  }

  let messages = Array.isArray(body.messages) ? body.messages : [];
  messages = messages
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));

  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "Please ask a question." }, 400);
  }

  const model = env.MODEL || "claude-opus-5-5";
  const row = {
    id: crypto.randomUUID(),
    sessionId: UUID.test(body.sessionId || "") ? body.sessionId : crypto.randomUUID(),
    turn: Number.isInteger(body.turn) && body.turn > 0 && body.turn < 1000 ? body.turn : null,
    createdAt: new Date().toISOString(),
    userMessage: messages[messages.length - 1].content,
    model,
  };

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages,
      stream: true,
    }),
  });

  if (!upstream.ok || !upstream.body) {
    console.log("Anthropic error", upstream.status, await upstream.text());
    context.waitUntil(
      saveLog(env.DB, { ...row, reply: "", status: "upstream_error", responseMs: Date.now() - started })
    );
    return json(
      { error: "The Digital Shepherd is resting right now. Please try again in a moment." },
      502
    );
  }

  let clientStream = upstream.body;
  if (env.DB) {
    const [toClient, toLog] = upstream.body.tee();
    clientStream = toClient;
    context.waitUntil(collectAndLog(toLog, env.DB, row, started));
  }

  return new Response(clientStream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      "x-message-id": row.id,
    },
  });
}
