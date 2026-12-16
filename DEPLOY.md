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
apps. Set aside about 45 minutes. Everything happens on websites: supabase.com,
github.com and vercel.com. You don't need a terminal or the Supabase CLI.

---

## A. Supabase (once, on supabase.com)

1. **Project.** Use your existing TaskMind project. If you have none, choose
   **New project**, pick the region nearest you (Mumbai for India), and keep
   the database password somewhere safe.
2. **TaskMind schema.** Run these files from the `tm2` repository, in order.
   Skip any you have already run; each is safe to run twice.

   `supabase/schema.sql`, then `schema_v2.sql`, `schema_v3.sql`,
   `schema_v4.sql`, `schema_v5.sql`, `schema_v6.sql`, `schema_v7.sql`.

   For each one:
   1. On github.com, open the file in `tm2` and press **Copy raw file** (the
      copy icon above the code).
   2. In Supabase, open **SQL Editor → New query**, paste, and press **Run**.
      "Success. No rows returned" means it worked.

   `schema_v7.sql` adds `tasks.web_origin_id`, which lets PM link the tasks it
   sends to the phone exactly.
3. **Login.** Go to **Authentication → Users → Add user → Create new user**,
   enter an email and password, and tick **Auto Confirm User**. Skip this if
   TaskMind already has your user.
4. **Copy four values** into a note. You need them in B and D.

   | Value | Where |
   | --- | --- |
   | Project ID | **Project Settings → General**: the 20 letters, e.g. `abcdefghijklmnopqrst` |
   | Project URL | **Project Settings → Data API** (or the **Connect** button): `https://<project-id>.supabase.co` |
   | anon key | **Project Settings → API Keys**: the `anon` / publishable key |
   | Access token | Click your avatar → **Account preferences → Access Tokens → Generate new token**. Name it "GitHub deploy". It is shown once. |

   Never put the `service_role` key or the access token in Vercel, the phone or
   any browser code.

## B. Database changes and server functions (from GitHub, once)

The `pm` repository has a **Deploy to Supabase** button (a GitHub Action). It
installs PM's database tables and its seven server functions into your
project. You never run them by hand.

1. **Give GitHub the two values.** On github.com, open the `pm` repository,
   then **Settings → Secrets and variables → Actions → New repository
   secret**. Add two secrets:

   | Name | Secret |
   | --- | --- |
   | `SUPABASE_ACCESS_TOKEN` | the access token from A4 |
   | `SUPABASE_PROJECT_ID` | the Project ID from A4 |

   GitHub keeps them encrypted; nobody can read them back, including you.
2. **Press the button.** Open the **Actions** tab, choose **Deploy to
   Supabase** on the left, then **Run workflow**. The first time, tick **Also
   make new web-push keys**. Press the green **Run workflow**.
3. **Wait for the green tick**, about three minutes. Open the run. Its summary
   shows the **web-push public key**. Copy it for D.

   A red cross means a step failed. Open it to read why. Usually the access
   token was mistyped or revoked; make a new one in A4 and update the secret.
4. **From now on it runs itself**: whenever a change to the database or the
   functions lands on `main`, GitHub deploys it within minutes. You can still
   press **Run workflow** at any time. It is safe to run again; anything
   already installed is skipped.

What it installs:
- the PM tables, in `supabase/migrations/`, applied in order after TaskMind's.
  The sync file adds its triggers only if `public.tasks` exists, so if you set
  up TaskMind later, press **Run workflow** again.
- the functions `ai`, `reminders`, `calendar`, `ai-background`, `link-preview`,
  `api` and `inbound`. `api` and `inbound` are called by your scripts, your
  mail provider and Slack, none of which have a Supabase login, so they check
  their own credentials: `api` a personal access token, `inbound` the private
  token in its address plus Slack's signature.

**Email reminders (optional).** In Supabase, open **Edge Functions →
Secrets** and add:

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | your key from resend.com |
| `REMINDER_FROM` | `PM Workspace <reminders@your-domain>` |
| `VAPID_SUBJECT` | `mailto:` and your email, e.g. `mailto:me@example.com` |

**Scheduled calls.** These wake the functions on a timer.
1. Copy the `service_role` key from **Project Settings → API Keys** (under
   **Legacy API keys** if your dashboard shows two tabs). Press **Reveal**.
2. Open **Integrations → Cron → Create job** for each row below. Choose the
   type **Supabase Edge Function**, the method **POST**, and the function. Under
   HTTP headers add `Authorization` with the value `Bearer ` followed by the
   key. The key then lives only inside Supabase.

| Name and function | Schedule | Does |
| --- | --- | --- |
| `reminders` | `* * * * *` (every minute) | push and email reminders, briefs, scheduled report drafts, webhook deliveries and retries |
| `calendar` | `*/5 * * * *` (every 5 minutes) | reads the ICS calendars you added |
| `ai-background` | `0 * * * *` (every hour) | Suggestions for the To review screen and promise scanning, only for users who turned them on |

The database schedules its own jobs too (reminders, sprint snapshots, trash,
briefs and routines). You don't add those.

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
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | the web-push public key from B3 (optional; without it, push is off) |

3. Deploy.
4. In Supabase, open **Authentication → URL Configuration**:
   - set **Site URL** to the PM Workspace URL;
   - add both apps' URLs, and `https://<pm-app>/reset`, under **Redirect
     URLs**.
5. Open the site and choose **Install app**. On iPhone, use **Share → Add to
   Home Screen** instead.

## E. The phone (TaskMind 1.44 or later)

1. On the phone, open the `tm2` repository on github.com, then **Releases**
   (on the right). Download `taskmind.apk` from the newest release, v1.44.0 or
   later, and open it to install. Android asks once to allow installs from
   your browser.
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
   - Use **Pause sync** if you ever need the two to stop talking.
   - Press **Sync now** (or the chip at the top of any screen) to reconcile both
     sides immediately.
2. Check that it works:
   - Tick a task off on the phone, then open the app and leave it. Within a few
     seconds of the push, the task shows as done in PM.
   - Tick a task off in PM. It shows as completed on the phone within seconds.
   - Change a due date in PM. The phone takes the change within seconds (or
     press **Sync now**).
   - Add a task in PM to a synced space. It shows as waiting in **Settings →
     TaskMind sync** until the phone makes it, then it is linked exactly.
3. **Settings → AI:** paste your Anthropic or OpenAI-compatible key. It goes
   to Vault and cannot be read back.
4. **Settings → Calendar:** paste your calendar's secret ICS address.
5. **Settings → Notifications:** turn on push for this device and set your
   briefs.

## G. Integrations (Release 3, all optional; in Settings → Integrations)

**Forward email to PM**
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

3. Forward a mail to the provider's address. It appears under To review → Captured with the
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

**API and personal access tokens** (for your own scripts; skip it if you
have none)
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

- **PM Workspace:** nothing to do. When a change lands on `main`, Vercel
  rebuilds the site and **Deploy to Supabase** updates the database and
  functions. A green tick on the repository's **Actions** tab means it is
  live. The run applies new migrations and redeploys the `ai` and
  `ai-background` functions, which is what makes AI answers faster after an
  update.
- **TaskMind:** if a release adds a `schema_v…sql` file, paste it into the SQL
  Editor as in A2. Vercel rebuilds TaskMind's web page by itself.
- **Phone:** download the newest `taskmind.apk` from the `tm2` Releases page.

The web apps cope with a column that is not there yet, and the phone sends new
fields only once their columns exist. So a short gap between these steps does
no harm.

## If you can't use GitHub Actions

Paste each file in the `pm` repository's `supabase/migrations/` into the SQL
Editor, **in file-name order**, after the TaskMind schema. The functions still
need the workflow (or the Supabase CLI, from a computer with it installed:
`supabase functions deploy`, with `--no-verify-jwt` for `api` and `inbound`).
