// Cloudflare Pages Function: POST /api/feedback
// Records an anonymous thumbs up (1) or thumbs down (-1) for one Shepherd answer.

import { ensureSchema } from "../../lib/schema.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function onRequestPost({ request, env }) {
  if (!env.DB) return new Response(null, { status: 204 });

  if (env.ALLOWED_ORIGINS) {
    const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
    const origin = request.headers.get("origin");
    if (origin && !allowed.includes(origin)) return new Response(null, { status: 403 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!UUID.test(body.messageId || "") || (body.rating !== 1 && body.rating !== -1)) {
    return new Response(null, { status: 400 });
  }

  try {
    await ensureSchema(env.DB);
    // One rating per answer: a changed vote replaces the earlier one.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM feedback WHERE message_id = ?1").bind(body.messageId),
      env.DB.prepare("INSERT INTO feedback (message_id, rating, created_at) VALUES (?1, ?2, ?3)")
        .bind(body.messageId, body.rating, new Date().toISOString()),
    ]);
  } catch (e) {
    console.log("Feedback write failed", e);
  }
  return new Response(null, { status: 204 });
}
