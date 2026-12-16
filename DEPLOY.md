# Deploying and connecting TaskMind and PM Workspace

Both apps share **one Supabase project**, which holds both apps' data. On top
of it run:

- TaskMind's web page and PM Workspace, as two Vercel projects;
- the TaskMind Android app.

```
 Android phone (TaskMind 1.44+)
      │  pushes tasks, pulls browser edits and web_new_tasks
      ▼
 Supabase project ─────────────────────────────────────────────
   public.tasks, web_new_tasks, ...      (TaskMind schema v1..v7)
   public.pm_*                           (PM Workspace migrations)
   triggers: tasks ⇄ pm_task             (two-way sync, in the database)
   Edge Functions: ai, reminders, calendar, ai-background,
                   api, inbound, link-preview
      ▲                                ▲
      │                                │
 TaskMind web (Vercel, root: web/)   PM Workspace (Vercel, repo root)
```

Use one login: the same Supabase user signs in on the phone and in both web
apps. Set aside about 45 minutes, all of it in a browser and a terminal.

---

## A. Supabase (once)

1. **Project.** Use your existing TaskMind project. If you have none, create
   one at supabase.com in the region nearest you (Mumbai for India).
2. **TaskMind schema.** In **SQL Editor**, run these files from the `tm2`
   repository in order. Skip any you have already run; each is safe to run
   twice.

   `supabase/schema.sql`, then `schema_v2.sql`, `schema_v3.sql`,
   `schema_v4.sql`, `schema_v5.sql`, `schema_v6.sql`, `schema_v7.sql`.

   `schema_v7.sql` adds `tasks.web_origin_id`, which lets PM link the tasks it
   sends to the phone exactly.
3. **PM Workspace migrations.** From the `pm` repository:

   ```bash
   npm i -g supabase
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push
   ```

   Or paste each file in `supabase/migrations/` into the SQL editor, **in
   file-name order**.
   - Run them after the TaskMind schema. The sync file adds its triggers only
     if `public.tasks` exists; if you set up TaskMind later, run
     `20261215000200_pm_taskmind_sync.sql` again.
   - Already on Release 2? Run only `20261216000700_pm_r3.sql`.
4. **Login.** Go to **Authentication → Users → Add user**, enter an email and
   password, and tick **Auto Confirm**. Skip this if TaskMind already has your
   user.
5. **Copy two values** from **Project Settings → API**:
   - the Project URL;
   - the anon (publishable) key.

   Never put the `service_role` key in Vercel, the phone or any browser code.

## B. Edge Functions (once, then after each release)

Run these from the `pm` repository:

```bash
supabase functions deploy ai
supabase functions deploy reminders
supabase functions deploy calendar
supabase functions deploy ai-background
supabase functions deploy link-preview
supabase functions deploy api --no-verify-jwt
supabase functions deploy inbound --no-verify-jwt
```

`api` and `inbound` are called by your scripts, your mail provider and Slack,
none of which have a Supabase login. They check their own credentials:
- `api` takes a personal access token;
- `inbound` takes the private token in its address, plus Slack's signature.

That is why they are deployed with `--no-verify-jwt`.

Optional secrets:

```bash
# web push
npx web-push generate-vapid-keys
supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<you>
# email reminders and briefs (Resend)
supabase secrets set RESEND_API_KEY=<key> REMINDER_FROM="PM Workspace <reminders@your-domain>"
```

**Scheduled calls.** Go to **Integrations → Cron → Create job**, choose the
type **Supabase Edge Function** and the method **POST**, and set
`Authorization: Bearer <service_role key>` in the job's HTTP headers. The key
then lives only inside Supabase.

| Function | Schedule | Does |
| --- | --- | --- |
| `reminders` | `* * * * *` | push and email reminders, briefs, scheduled report drafts, webhook deliveries and retries |
| `calendar` | `*/5 * * * *` | reads the ICS calendars you added |
| `ai-background` | `0 * * * *` | Inbox and promise suggestions, only for users who turned them on |

The migrations schedule the database-only jobs themselves (`pg_cron`):
reminders, sprint snapshots, trash, briefs and routines.

## C. TaskMind web page (Vercel)

1. On vercel.com, go to **Add New → Project** and import `tm2`.
2. Set **Root Directory** to `web`.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and tick
   Production, Preview and Development.
4. Deploy, open the URL and sign in.

## D. PM Workspace (Vercel)

1. Go to **Add New → Project** and import `pm`. Keep the Root Directory as the
   repository root, and keep Next.js's defaults.
2. Add these environment variables, ticking all three environments:

   | Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | the Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the anon key |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | optional, the VAPID public key from B |

3. Deploy.
4. In Supabase, open **Authentication → URL Configuration**:
   - set **Site URL** to the PM Workspace URL;
   - add both apps' URLs, and `https://<pm-app>/reset`, under **Redirect
     URLs**.
5. Open the site and choose **Install app**. On iPhone, use **Share → Add to
   Home Screen** instead.

## E. The phone (TaskMind 1.44 or later)

1. Install the 1.44 build:
   - from the `tm2` repository's GitHub Actions build, or
   - by running `./gradlew assembleRelease` yourself.
2. In TaskMind, open **Settings → Web access**, paste the Project URL and the
   anon key, sign in with the same user, and tap **Connect**.
3. Tap **Sync now** once. The phone pushes everything. It then:
   - pulls browser edits and tasks queued by the web apps;
   - stamps each task it makes from PM with `web_origin_id`;
   - from then on, moves a task to another matter when PM refiles it.

## F. Connect the two apps (in PM Workspace)

1. **Settings → TaskMind sync:**
   - Map each TaskMind matter, area or tag to a PM project, or ignore it.
     Mapping a **matter** to a space makes the link two-way: filing a task into
     that space in PM moves it to the matter on the phone.
   - Choose **Bring in all TaskMind tasks** once to backfill.
   - Use **Pause** if you ever need the two to stop talking.
2. Check that it works:
   - Tick a task off on the phone, then open the app and leave it. Within a few
     seconds of the push, the task shows as done in PM.
   - Change a due date in PM. The phone takes the change on its next sync (when
     you open and leave the app, or hourly).
   - Add a task in PM to a synced space. It shows as waiting in **Settings →
     TaskMind sync** until the phone makes it, then it is linked exactly.
3. **Settings → AI:** paste your Anthropic or OpenAI-compatible key. It goes
   to Vault and cannot be read back.
4. **Settings → Calendar:** paste your calendar's secret ICS address.
5. **Settings → Notifications:** turn on push for this device and set your
   briefs.

## G. Integrations (Release 3, all optional; in Settings → Integrations)

**Forward email to your Inbox**
1. Choose **Make my addresses**, then copy the email address it shows.
2. In your inbound-mail provider, create an inbound route or webhook that
   POSTs to that address:

   | Provider | Where |
   | --- | --- |
   | Postmark | Servers → Inbound stream → Webhook URL. Forward to the inbound address it gives you. |
   | SendGrid | Settings → Inbound Parse → add host and URL. Leave "POST the raw, full MIME message" **off**. |
   | Mailgun | Receiving → Create route → match recipient → forward to the URL |
   | Resend | Domains → Inbound → webhook for `email.received` |
   | Cloudflare Email Routing | Email Worker that `fetch`es the URL with JSON `{from, subject, text}` |

3. Forward a mail to the provider's address. It appears in the Inbox with the
   subject and what was written.

Only your sign-in address and the addresses on the allow list are accepted.
Everything else is refused, and the refusal is logged on that screen.

The private token in the address is what keeps strangers out, because a
`From:` line can be forged. If the address leaks, choose **Make new
addresses**.

**Slack message shortcut**
1. On that screen, copy the manifest. Its Request URL is filled in already.
2. At api.slack.com/apps, choose **Create New App → From an app manifest**,
   paste the manifest and install the app.
3. Copy the app's **Signing Secret** and save it on that screen.
4. On any Slack message, choose **⋯ → Add to PM Inbox**.

**Link previews**
- Public GitHub links and public pages work without a token.
- For private repositories, and for Linear and Jira, save a **read-only**
  token. Jira also needs your site and email.
- Tokens go to Vault, and only the `link-preview` function reads them.

**API and personal access tokens**
1. Create a token. Choose read only, or read and write, and when it expires.
2. Copy it. It is shown once.
3. Call the API:

   ```bash
   curl -H "Authorization: Bearer pmw_…" \
     https://<project>.supabase.co/functions/v1/api/v1/tasks?category=todo,doing
   curl -X POST -H "Authorization: Bearer pmw_…" -H "Content-Type: application/json" \
     -d '{"title":"Send the deck","priority":"P1","due_at":"2026-12-18T10:00:00+05:30"}' \
     https://<project>.supabase.co/functions/v1/api/v1/tasks
   ```

- Writes go through the same change sets as the app, so they show up in
  history and can be undone.
- Calls are limited to 120 a minute and logged.
- Revoking a token takes effect on the next call.

**Webhooks**
1. Add an `https` address and pick the events.
2. Use **Test** to send a `ping`.

Every POST looks like this:

```json
{ "event": "task.completed", "at": "…", "delivery": "<uuid>", "data": { …the row… } }
```

It comes with the headers `X-PM-Event`, `X-PM-Delivery` and
`X-PM-Signature-256: sha256=<hex>`. To check one, compute HMAC-SHA256 of the
raw body with the webhook's secret (from **Secret**) and compare it with the
signature:

```js
const crypto = require("node:crypto");
const ok = crypto.timingSafeEqual(
  Buffer.from(req.headers["x-pm-signature-256"]),
  Buffer.from("sha256=" + crypto.createHmac("sha256", SECRET).update(rawBody).digest("hex")));
```

- Failed deliveries are retried with back-off, 8 times over about 4 hours.
- 20 failures in a row switch the webhook off.

**Scheduled report drafts**
1. Save a report as a template.
2. Open **Reports → Scheduled** and set its schedule.

When it is due, a notification links to the draft. Review it, then export it or
copy it. Nothing is ever sent on your behalf.

## H. Shape Up and OKRs (Release 3)

- **Shape Up:** create a space with the methodology **Shape Up**. Under
  **Cycles**:
  - write pitches and bet on them;
  - plan a six-week cycle and a two-week cool-down;
  - move bets on the hill.

  A cycle's end date is fixed once it starts. When you close it, unfinished
  bets go back to shaping. Nothing rolls over.
- **OKRs:** open **OKRs** in the sidebar, or the **OKRs** tab of a space. Each
  key result counts either its linked tasks (drag tasks onto it) or a number.
  Pace compares progress with how much of the period has passed.

## Updating later

1. Run any new SQL files: TaskMind's first, then PM's.
2. Redeploy the Edge Functions that changed.
3. Push to GitHub. Vercel redeploys both web apps.
4. Install the new phone build.

The web apps cope with a column that is not there yet, and the phone sends new
fields only once their columns exist. So a short gap between these steps does
no harm.
