# Bailey WhatsApp Bot

Step-by-step instructions for setting up Bailey with a Node.js bot on Render, session storage in Supabase, and the optional Next.js dashboard on Vercel.

## What Bailey does

Bailey connects an existing WhatsApp account as a linked device using Baileys. It lets you send messages through an API or the web dashboard, and stage paced bulk sends in a queue. Supabase stores the linked-device session and queue so the bot can reconnect after restarts.

## What you need

- GitHub account with this repository
- Supabase, Render, and Vercel accounts
- A phone with WhatsApp to link as a device
- Node.js 20 or later for local development

The bot and dashboard are separate deployments:

| Part | Deploy location | Purpose |
| --- | --- | --- |
| Bot API and WhatsApp connection | Render | Keeps the WhatsApp connection and handles API requests and the send queue |
| Database and optional file storage | Supabase | Stores WhatsApp session keys, queue data, and uploaded attachments |
| Web dashboard | Vercel | Lets you check status and send or queue messages from a browser |

## 1. Create the Supabase project

1. Create a project in Supabase and wait for it to finish provisioning.
2. Open **SQL Editor** and run:

   ```sql
   create table if not exists baileys_auth (
     session_id text not null,
     key text not null,
     value jsonb not null,
     updated_at timestamptz default now(),
     primary key (session_id, key)
   );

   create table if not exists baileys_queue (
     session_id text primary key,
     value jsonb not null default '{"items":[],"paused":false,"settings":{}}'::jsonb,
     updated_at timestamptz default now()
   );
   ```

3. Open **Project Settings -> API** (or **API Keys**, depending on the Supabase dashboard) and copy:
   - Project URL
   - The `service_role` secret key

   Keep the service role key private. It grants elevated access to your database and storage.

### Optional: enable dashboard attachment uploads

If you want to upload image or document files through the dashboard:

1. Open **Storage** in Supabase.
2. Create a bucket named `whatsapp-temp` and leave it **private**.
3. The dashboard server will upload files to this bucket and create temporary signed URLs for the bot.

You can skip this section if you will send files only by URL or send text messages.

## 2. Deploy the bot to Render

1. In Render, choose **New -> Web Service** and connect this GitHub repository.
2. Use these settings:

   | Setting | Value |
   | --- | --- |
   | Root Directory | `.` (repository root) |
   | Runtime | Node |
   | Build Command | `npm install` |
   | Start Command | `npm start` |
   | Region | Choose the region nearest you, such as Singapore |

3. Add these environment variables under the service's **Environment** settings:

   | Name | Value |
   | --- | --- |
   | `SUPABASE_URL` | Your Supabase project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Your private Supabase service role key |
   | `SESSION_ID` | `main` |
   | `ADMIN_TOKEN` | A long, random secret that you create |
   | `GROUP_API_KEYS` | Optional JSON array of scoped keys and their allowed group JIDs |

   Render provides `PORT` automatically. Optional queue settings are `QUEUE_BATCH_SIZE`, `QUEUE_BATCH_WAIT_MS`, and `QUEUE_SEND_DELAY_MS`.

4. Create the service and wait for the first deploy to finish.
5. Copy the service URL, for example `https://your-service.onrender.com`.
6. Check the public health endpoint in a browser:

   ```text
   https://your-service.onrender.com/health
   ```

   It should return JSON. `starting` means the service is still connecting; `connected` means WhatsApp is linked.

### Link WhatsApp the first time

1. Set up the dashboard in the next section. Sign in and click **QR Page**.
2. On your phone, open **WhatsApp -> Settings -> Linked devices -> Link a device**.
3. Scan the QR code displayed in the browser.
4. Wait until the page says WhatsApp is connected.

The QR page refreshes its status and QR automatically. After the first successful link, the bot stores the session in Supabase and should reconnect after normal restarts without another scan. If the page says it is already connected, no scan is needed.

## 3. Deploy the dashboard to Vercel (optional)

1. In Vercel, choose **Add New -> Project** and import this same GitHub repository.
2. Set **Root Directory** to `dashboard` and keep the detected Next.js framework and default build settings.
3. Add these environment variables:

   | Name | Value |
   | --- | --- |
   | `BAILEY_API_ORIGIN` | The Render HTTPS origin, such as `https://your-service.onrender.com` |
   | `ADMIN_TOKEN` | The same secret you set on Render, as a server-side variable |
   | `NEXT_PUBLIC_MAX_UPLOAD_MB` | `50` (optional; maximum dashboard upload size) |

4. If you enabled Supabase attachment uploads above, also add these **server-side** variables to Vercel:

   | Name | Value |
   | --- | --- |
   | `SUPABASE_URL` | Your Supabase project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Your private Supabase service role key |
   | `SUPABASE_STORAGE_BUCKET` | `whatsapp-temp` |
   | `SUPABASE_SIGNED_URL_TTL_SECONDS` | `1800` |

   Do not add `NEXT_PUBLIC_` to the service role key. Never expose it in browser code.

5. Deploy the project. After changing Vercel environment variables, redeploy for the new values to take effect.
6. Open the Vercel deployment URL. In the dashboard, enter the same `ADMIN_TOKEN` you configured on Render.
7. If you want a specific Vercel address, open **Project Settings -> Domains**, add the address to this project, and make sure Vercel shows it as valid and assigned to Production. Use the working deployment URL while a domain is not resolving.

Signing in creates an eight-hour HttpOnly session cookie. The dashboard sends requests to its own origin and forwards a fixed set of paths and methods to Bailey using a Bearer header. The QR page uses the same cookie. Sign out to clear it from the browser. Only enter the admin token on a device and browser you trust.

## 4. Check that everything works

Use the Render service URL in the examples below. Send the admin token in the `Authorization` header.

### Check bot status

```bash
curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  "https://your-service.onrender.com/status"
```

### Send a text message

Use the recipient's full international phone number, including the country code, or provide a WhatsApp JID. For example, a US number can be entered as `+1 202 555 0123`; Bailey removes the `+`, spaces, and punctuation before sending. Singapore numbers can be entered with `65` as the country code.

```bash
curl -X POST "https://your-service.onrender.com/send" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"phone":"6591234567","text":"Hello from Bailey"}'
```

Successful response:

```json
{
  "ok": true,
  "to": "6591234567@s.whatsapp.net",
  "type": "text",
  "text": "Hello from Bailey"
}
```

You can also send a JID instead of `phone`:

```json
{"jid":"6591234567@s.whatsapp.net","text":"Hello from Bailey"}
```

The recipient must be on WhatsApp and the bot must show `connected` in `/status`.

### Send an attachment by URL

```bash
curl -X POST "https://your-service.onrender.com/send" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"phone":"6591234567","type":"image","url":"https://example.com/image.jpg","text":"Photo caption"}'
```

For documents, use `"type":"document"`; you may also set `fileName` and `mimetype`. The bot can infer common file types from the URL.

For Python automation, install `requests` and call the same API:

```python
import os
import requests

response = requests.post(
    "https://your-service.onrender.com/send",
    headers={"Authorization": f"Bearer {os.environ['BAILEY_ADMIN_TOKEN']}"},
    json={"phone": "6591234567", "text": "Hello from Python"},
    timeout=30,
)
response.raise_for_status()
print(response.json())
```

For large batches, use the dashboard queue. It persists in Supabase, can be paused/resumed, and applies the configured pacing between sends.

Use **Remove** or **Clear All** in the dashboard to delete queue items. The bot keeps the queue in memory while it is running and saves the whole queue back to `baileys_queue`, so deleting the Supabase row directly can cause it to be recreated. Removing an item marked `sending` removes it from the queue, though a WhatsApp send already in progress may still complete.

### List and message WhatsApp groups

Both endpoints accept Render's `ADMIN_TOKEN` as a Bearer token over HTTPS. Group sends also accept a scoped credential. The linked WhatsApp account must be connected. Bailey uses the existing socket with the installed `@whiskeysockets/baileys@7.0.0-rc13`. See the [Baileys group reference](https://baileys.wiki/features/groups) and [message sending reference](https://baileys.wiki/messaging/sending-messages).

**`GET /groups`** returns the joined group chats. Each record contains the group name, group JID, participant count, and the linked account's admin status. `isAdmin` is `null` when Bailey cannot determine the role. Individual participant records are private.

```bash
curl -fsS -H "Authorization: Bearer $BAILEY_ADMIN_TOKEN" \
  "$BAILEY_URL/groups"
```

```json
{
  "ok": true,
  "groups": [
    {
      "jid": "120363000000001@g.us",
      "name": "Waiting list notifications",
      "participantCount": 12,
      "isAdmin": true
    }
  ]
}
```

To retrieve a JID in the Vercel dashboard, open **Group Messaging**, search by name, select the group, and click **Copy JID**. Click **Refresh groups** after adding the linked account to a group or changing its role. You can also copy the `jid` from the API response above.

**`POST /send/group`** sends one message immediately. Pass a group chat `jid`, an explicit `type` (`text`, `image`, or `document`), and the corresponding message content. Text sends require a non-empty `text` string. Bailey verifies group membership and admin-only posting rules before sending. A success returns the Baileys message ID. The response does not confirm delivery or reading, and the group send does not enter the durable queue.

```bash
curl -fsS -X POST "$BAILEY_URL/send/group" \
  -H "Authorization: Bearer $BAILEY_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jid":"120363000000001@g.us","type":"text","text":"🔔 Someone new has joined the waiting list!"}'
```

```json
{
  "ok": true,
  "to": "120363000000001@g.us",
  "type": "text",
  "messageId": "MESSAGE_ID"
}
```

For API attachments, pass an inline `dataUrl` or standard padded `base64` with optional `fileName`, `mimetype`, and `caption`. You can put the file fields under `file`, as with the existing send API. The group endpoint accepts up to 10 MB of JSON including base64 encoding and supports inline files only. The dashboard group composer sends text.

#### Scoped keys for automations

Copy the destination JID from the signed-in dashboard. Generate a separate token for each automation with `openssl rand -hex 32` and set `GROUP_API_KEYS` on Render. Replace the placeholder and example JID with your own values.

```json
[{"token":"PASTE_64_HEX_CHARACTERS_HERE","groups":["120363000000001@g.us"]}]
```

A scoped key can call only `POST /send/group` for its configured destinations. Use it as `Authorization: Bearer GROUP_API_KEY`. To revoke a key, remove its entry and redeploy Render.

#### JavaScript fetch

Run this in Node.js with `BAILEY_URL` (the Render origin), `BAILEY_ADMIN_TOKEN`, and `BAILEY_GROUP_JID` set in the environment.

```js
const { BAILEY_URL, BAILEY_ADMIN_TOKEN, BAILEY_GROUP_JID } = process.env;
const headers = { Authorization: `Bearer ${BAILEY_ADMIN_TOKEN}` };

const list = await fetch(new URL("/groups", BAILEY_URL), { headers });
if (!list.ok) throw new Error(`Group lookup failed (HTTP ${list.status})`);
const { groups } = await list.json();
console.log(groups.map(({ name, jid }) => ({ name, jid })));

const send = await fetch(new URL("/send/group", BAILEY_URL), {
  method: "POST",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify({
    jid: BAILEY_GROUP_JID,
    type: "text",
    text: "*Waiting list*\nSomeone new has joined."
  })
});
const sent = await send.json();
if (!send.ok || !sent.ok) throw new Error(sent.error || `Send failed (HTTP ${send.status})`);
console.log(sent.messageId);
```

#### Google Forms with Apps Script

1. Open the Google Form's bound Apps Script project. In **Project Settings → Script properties**, add `BAILEY_URL`, `BAILEY_GROUP_API_KEY`, and `BAILEY_GROUP_JID`. Use your Render URL and a scoped key for the destination group. [Apps Script Properties Service](https://developers.google.com/apps-script/guides/properties)
2. Add the function below. It sends a generic notification without including form answers.
3. In **Triggers**, add an installable trigger for `notifyBaileyOnFormSubmit` with the event source **From form** and the event type **On form submit**. Authorize the script, submit a test response through the form, and check **Executions** and the designated test group. No Apps Script web app deployment is required. [Installable triggers](https://developers.google.com/apps-script/guides/triggers/installable)

```js
function notifyBaileyOnFormSubmit() {
  const settings = PropertiesService.getScriptProperties();
  const url = settings.getProperty("BAILEY_URL");
  const token = settings.getProperty("BAILEY_GROUP_API_KEY");
  const jid = settings.getProperty("BAILEY_GROUP_JID");
  if (!url || !token || !jid) throw new Error("Missing Bailey script properties");

  const response = UrlFetchApp.fetch(url.replace(/\/$/, "") + "/send/group", {
    method: "post",
    headers: { Authorization: "Bearer " + token },
    contentType: "application/json",
    payload: JSON.stringify({
      jid,
      type: "text",
      text: "🔔 Someone new has joined the waiting list!"
    }),
    followRedirects: false,
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  if (status !== 200) throw new Error("Bailey group send failed (HTTP " + status + ")");
  const result = JSON.parse(response.getContentText());
  if (!result.ok || !result.messageId) throw new Error("Bailey did not confirm the group send");
  console.log("Bailey message ID " + result.messageId);
}
```

#### Group errors and rollout

| Status | What to check |
| --- | --- |
| `400` | Check the JSON, message type, required content, and exact JID from `GET /groups`. |
| `401` | Use the same admin token configured on Render. |
| `403` | Add the linked account to the group and confirm it is an admin if posting is restricted. |
| `413` | Send a smaller inline attachment. The JSON request limit is 10 MB. |
| `415` | Send the request as `application/json`. |
| `429` | WhatsApp rate limited the request. Reduce send frequency. |
| `502` | WhatsApp lookup or sending failed. After an uncertain send, check the group before retrying to avoid duplicates. |
| `503` | Wait for WhatsApp to reconnect and confirm `connected` on `/health`. |

Deploy the Render API first, then the Vercel dashboard. You can use the existing environment settings and Supabase session. Run `npm test` for mocked API coverage. Start with a designated test group before enabling the form trigger for the intended chat.

Baileys is an unofficial WhatsApp Web client. WhatsApp changes can disrupt operation. Render Free can also spin down, and group sends have no durable retry or deduplication. Monitor Apps Script execution failures, and check for delivery before retrying a timed-out request. [Baileys introduction](https://baileys.wiki/), [Render Free limitations](https://render.com/docs/free)

## 5. Keep the Render Free service awake (optional)

This repository includes `.github/workflows/keepalive.yml`, which requests `/health` every five minutes. The workflow currently uses `https://whatsappbotbailey.onrender.com`. If your Render URL is different, edit that workflow to use your service URL and push the change to GitHub.

Render Free services can still sleep or restart, and scheduled GitHub Actions may not run at an exact time. Supabase-backed session storage helps the bot reconnect after a restart. If you need consistently fast responses and uptime, use an always-on paid service.

## Run locally

### Bot

1. Copy `.env.example` to `.env` and fill in the Supabase values and an `ADMIN_TOKEN`.
2. From the repository root, run:

   ```bash
   npm install
   npm start
   ```

3. The bot API will listen at `http://localhost:3000` (or the `PORT` you set).

### Dashboard

1. Copy `dashboard/.env.example` to `dashboard/.env.local`.
2. Set `BAILEY_API_ORIGIN=http://localhost:3000` for local bot testing and use the same `ADMIN_TOKEN` as the bot. For uploads, also set the Supabase server-side variables described above.
3. In a second terminal, run:

   ```bash
   cd dashboard
   npm install
   npm run dev -- -p 3001
   ```

4. Open `http://localhost:3001` and enter the bot's admin token.

Run only one bot process per `SESSION_ID`. Running the local bot and Render bot with `SESSION_ID=main` at the same time can cause WhatsApp to disconnect one of them. Stop one bot or use a different `SESSION_ID` for testing.

## Bulk recipient file format

CSV and XLSX files can use headers such as:

```csv
Mobile Number,Name,text,ImageURL
91234567,Alice,"Dear {Name}, your number is {Mobile Number}.",https://example.com/image.png
98765432,Ben,"Dear {Name}, your number is {Mobile Number}.",
```

The dashboard replaces `{Column Name}` with values from each row. `Mobile Number` is supported. For numbers outside Singapore, include the full number with its country code, such as `+1 202 555 0123`. Eight-digit Singapore numbers without `+65` are prefixed automatically. Without headers, column 1 is treated as the phone number and column 2 as the message. A row's `ImageURL` is used unless you choose a shared attachment.

In the dashboard queue, use `/br` to send separate WhatsApp messages to the same recipient, for example `First message /br Second message`. All parts stay together as one queue item and send in order without the configured per-message delay between them. The batch wait is applied after the complete `/br` group, so it cannot pause between its parts. The immediate `POST /send` endpoint sends its text as provided and does not interpret `/br`.

The bulk message editor includes a live preview for WhatsApp text formatting. Type `*bold*`, `_italic_`, `~strikethrough~`, `` `monospace` ``, or a triple-backtick code block. Bailey sends these markers as written; WhatsApp renders the formatting in the chat. `/br` parts appear as separate bubbles in the preview.

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Basic server response |
| `GET` | `/health` | Public | Health and WhatsApp connection status |
| `GET` | `/status` | Admin token | Status, QR availability, and last bot error |
| `GET` | `/qr` | Admin token | QR login page |
| `POST` | `/send` | Admin token | Send one WhatsApp message immediately |
| `GET` | `/groups` | Admin token | List joined WhatsApp group chats and linked-account admin status |
| `POST` | `/send/group` | Admin token or group key | Send one WhatsApp group message immediately |
| `GET/POST` | `/queue` | Admin token | Read or add queue messages |
| `POST` | `/queue/start`, `/queue/pause`, `/queue/settings`, `/queue/remove` | Admin token | Control the send queue |
| `POST` | `/session/reset` | Admin token | Clear the linked session and request a new QR |

Direct API requests use `Authorization: Bearer ADMIN_TOKEN` or, for an approved group send, a scoped key in the same header. Open **QR Page** from the signed-in dashboard. API clients can request QR data at `/qr?format=json` with the admin Bearer header.

Rate limits run per instance. Group sends allow 30 requests per minute for the admin token and for each scoped key. The bot also limits QR reads, direct sends, queue inserts, and session resets. On Vercel the dashboard limits sign-in attempts by client IP. A rate-limited request returns `429` with `Retry-After`.

## Troubleshooting

- **Vercel domain does not open:** try the deployment URL from Vercel first. In **Project Settings -> Domains**, attach the desired domain to this project and Production. A browser DNS error happens before requests reach the app.
- **Dashboard says unauthorized:** check that Vercel and Render have the same server-side `ADMIN_TOKEN` and sign in again.
- **QR page says unauthorized:** sign in on the same dashboard domain and reopen **QR Page**.
- **QR page has no QR:** check `/health` and `/status`; the bot may still be starting, reconnecting, or already linked.
- **Send returns `WhatsApp is not connected`:** wait for `/status` to report `connected`. Check the Render logs for the connection error.
- **Supabase table error on startup:** confirm both SQL tables were created and Render has the correct project URL and service role key.
- **Uploads fail:** confirm the private `whatsapp-temp` bucket exists and that Vercel has the Supabase server-side variables.
- **WhatsApp disconnects with a conflict:** stop duplicate bot processes using the same `SESSION_ID`.

## Keep credentials private

- Do not commit `.env`, `.env.local`, auth files, Supabase service role keys, or the admin token.
- The Supabase service role key belongs only in Render and, if dashboard uploads are enabled, Vercel server-side environment variables.
- Treat the admin token and saved WhatsApp session as credentials. Anyone with them may be able to send messages from the linked account.
- If the admin token appeared in a URL or a capture, rotate it on Render and Vercel, then redeploy both. Give external automations their own scoped group keys. Redact authorization and cookie headers in any request logging.
