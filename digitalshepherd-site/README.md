# Digital Shepherd: new site

A replacement for digitalshepherd.org with no Framer and no Chatbase.
The page is plain HTML hosted free on Cloudflare Pages. The chat runs through a
small server function that calls Claude directly with your Anthropic API key.

```
public/index.html        the whole website (text, design, chat window)
public/images/           put about.jpg, drew.jpg and og.png here
functions/api/chat.js    the server piece that talks to Claude (keeps your key secret)
lib/prompt.js            the Digital Shepherd's instructions: edit this to change how it answers
```

## What it costs
- Hosting on Cloudflare Pages: free.
- Claude: pay per use through the Anthropic API (console.anthropic.com). For a site with
  modest traffic this is usually a few dollars a month on Opus, and much less if you set
  MODEL to claude-sonnet-5-5. Set a monthly spend limit in the Anthropic Console so
  there are never surprises.

## One-time setup (about 30 minutes)

1. **Get an API key.** Sign in at console.anthropic.com, add a payment method, set a
   monthly spend limit under Billing, then create an API key under API Keys.

2. **Add the images.** Save the photos from the current site (right-click, Save Image)
   into `public/images/` as `about.jpg` and `drew.jpg`. Add a 1200x630 `og.png` for
   social sharing previews if you like.

3. **Create the Cloudflare Pages project.** Make a free account at dash.cloudflare.com.
   Don't use the drag-and-drop upload: it skips the `functions` folder, so the chat
   wouldn't work. Use one of these instead:
   - Easiest: put this folder in a GitHub repo, then Pages > Connect to Git. Leave the
     build command empty and set the build output directory to `public`.
   - Or from a terminal in this folder: `npx wrangler pages deploy public`
     (Wrangler picks up the `functions` folder automatically).

4. **Add your settings.** In the Pages project, go to Settings > Variables and Secrets:
   - `ANTHROPIC_API_KEY` = your key (choose "Secret")
   - `ALLOWED_ORIGINS` = `https://digitalshepherd.org,https://www.digitalshepherd.org`
   - `MODEL` = `claude-opus-5-5` (or `claude-sonnet-5-5` to save money)
   Redeploy after adding them.

5. **Test** on the `*.pages.dev` address Cloudflare gives you. Ask a few questions.

6. **Point the domain.** In the Pages project, Custom domains > Set up a domain >
   `digitalshepherd.org` (and `www`). Follow the DNS instructions it shows at your domain
   registrar. Once the new site loads on digitalshepherd.org, cancel Framer and Chatbase.

## Research logging (anonymous)

Every question and answer is saved to a free Cloudflare D1 database, along with an
optional thumbs up/down rating. No IP addresses, browser details, or accounts are stored.
Each visit gets a random ID so you can read a conversation in order, and email addresses
and phone numbers are removed from questions before saving. The page tells visitors
that chats are saved anonymously for research.

Note: visitors can still type a name or personal story into a question, so treat the
data as sensitive. If this is part of IRB-approved research, check that this notice
matches your protocol.

### Setup (about 10 minutes, after the site is deployed)
1. In Cloudflare: Storage & Databases > D1 > Create database, name it `shepherd-log`.
2. Open the database > Console, paste in everything from `schema.sql`, and run it.
3. Your Pages project > Settings > Bindings > Add > D1 database.
   Variable name: `DB`, database: `shepherd-log`. Save, then redeploy.

If the `DB` binding isn't added, the site still works. It just doesn't save anything.

### Looking at the data
Run these in the D1 Console, or download everything with
`npx wrangler d1 export shepherd-log --remote --output=shepherd.sql`.

Conversations per day and questions per conversation (engagement):
```sql
SELECT substr(created_at,1,10) AS day,
       COUNT(DISTINCT session_id) AS conversations,
       ROUND(COUNT(*) * 1.0 / COUNT(DISTINCT session_id), 1) AS questions_per_conversation
FROM messages GROUP BY day ORDER BY day DESC;
```

Satisfaction ratings:
```sql
SELECT SUM(rating = 1) AS helpful, SUM(rating = -1) AS not_helpful,
       ROUND(100.0 * SUM(rating = 1) / COUNT(*), 1) AS pct_helpful
FROM feedback;
```

Answers rated not helpful, to review for errors:
```sql
SELECT m.created_at, m.user_message, m.assistant_reply
FROM feedback f JOIN messages m ON m.id = f.message_id
WHERE f.rating = -1 ORDER BY m.created_at DESC;
```

Response times and error rate:
```sql
SELECT ROUND(AVG(response_ms)/1000.0, 1) AS avg_seconds,
       ROUND(100.0 * SUM(status != 'ok') / COUNT(*), 1) AS pct_errors
FROM messages;
```

Read one full conversation:
```sql
SELECT turn, user_message, assistant_reply FROM messages
WHERE session_id = 'paste-a-session-id-here' ORDER BY created_at;
```

For topic frequency and sentiment, export the data and ask Claude to categorize the
questions. That works better than keyword counting in SQL.

## Optional: abuse protection
In Cloudflare, Security > WAF > Rate limiting rules, add a rule for path `/api/chat`
(for example, 20 requests per minute per IP). Combined with the API spend limit, this
keeps costs capped even if someone hammers the chat.
