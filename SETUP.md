# Setting up PM Workspace

PM Workspace runs on the **same Supabase project as TaskMind**, with the web app
hosted on Vercel. Each step is done once. Allow about 30 minutes.

> Setting up both apps, or connecting them? [DEPLOY.md](DEPLOY.md) walks
> through Supabase, both Vercel projects, the phone and the integrations end
> to end. This file has the detail for PM Workspace alone.

## What you need

- The TaskMind Supabase project, with TaskMind's schema (`schema.sql` to
  `schema_v7.sql`) already applied.
- A GitHub account with access to this repository. GitHub deploys the
  database changes and functions for you, so you don't need the Supabase CLI.
- A Vercel account linked to GitHub.
- Optional, for AI: an API key from Anthropic or from any OpenAI-compatible
  provider. You add it in the app itself, not here.

## 1. Database

The **Deploy to Supabase** GitHub Action (`.github/workflows/deploy-supabase.yml`)
applies the migrations in `supabase/migrations/` in file-name order. Set it up
once:

1. In Supabase, copy the **Project ID** (Project Settings → General) and make
   an **access token** (your avatar → Account preferences → Access Tokens).
2. On github.com, add them under **Settings → Secrets and variables → Actions**
   as `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_ID`.
3. Open **Actions → Deploy to Supabase → Run workflow**.

After that, it runs by itself whenever a change under `supabase/` lands on
`main`. It skips migrations it has already applied. Without GitHub Actions,
paste each migration file into the dashboard's SQL Editor, in file-name order.

The newest file, `20261217000800_pm_clarity.sql`, adds task types, Work and
Personal areas and the list of turned-down TaskMind maybes. It labels your
existing tasks without marking them as edited, and gives an existing account
three Work areas once (archive any you do not want). The Deploy to Supabase
action applies it with the rest.

Every file is safe to run again. Every table starts with `pm_`, and nothing in
TaskMind's own tables changes shape. The sync file adds triggers on
`public.tasks` only if that table exists, so if you ever set up TaskMind
after PM Workspace, run `20261215000200_pm_taskmind_sync.sql` again.

`20261218000900_pm_instant_sync.sql` adds the **Sync now** button and the status chip,
and switches on Supabase Realtime for TaskMind's `tasks`, `web_new_tasks` and
`review_items` tables. That is what lets the phone pick up PM changes in seconds
instead of waiting for its timer. If TaskMind is set up later, run it again.

`20261219001000_pm_details.sql` sharpens the type rules (more follow-up, promise and
deliverable wording, in English and Hinglish), lets the AI record a type it set
(`kind_source = 'ai'`) and stamps `ai_enriched_at` on tasks it has filled in.
It re-labels only tasks whose type was never set by you or the AI.

`20261220001100_pm_lists.sql` gives every task one clear list. It mirrors the phone's
"captured, not decided yet" mark into PM (`tm_inbox`), adds Later (`later_at`), and makes
a decision made in PM clear the mark on the phone as well, so a task you have dealt with
no longer waits on the phone's review list. It also marks tasks the phone is still
holding for review as **To confirm**.

`20261221001200_pm_approve.sql` lets **Add to my tasks** on a TaskMind maybe put the task
on your list at once (`pm_tm_approve`), instead of waiting for the phone. It records the
new task's id on the maybe (`review_items.web_origin_id`) so the phone's own copy links to
it rather than adding a second task. It also lets Today hold up to 30 items (default 10;
a profile still on the old default of 5 moves to 10).

The migrations turn on `pgcrypto`, `pg_trgm` and `pg_cron`. They also use
Supabase Vault, which every Supabase project has.

They also schedule these jobs:

| Job | When | What it does |
| --- | --- | --- |
| `pm-collect-reminders` | every minute | queues due reminders |
| `pm-snapshot-sprints` | 23:55 IST | records burndown points |
| `pm-purge-trash` | 03:00 IST | empties trash older than 30 days |
| `pm-collect-briefs` | every minute | morning, evening and weekly briefs, and meeting prompts |
| `pm-run-routines` | hourly, at :05 | makes routine checklists that have come round |

The Release 2 file (`20261215000600_pm_r2.sql`) also creates a private
Storage bucket, `pm-attachments`, with a 25 MB limit per file. Each user can
reach only their own folder. If your project has no Storage, the file skips
the bucket and attachments stay off.

The Release 3 file (`20261216000700_pm_r3.sql`) adds the following, and
schedules nothing new:
- Shape Up cycles and bets, OKRs, and scheduled report drafts;
- integrations, API tokens and webhooks.

The `reminders` function prepares the drafts and delivers the webhooks.

Upgrading from an earlier release? Run only the files you have not run yet.
Run them in order, after the earlier files.

## 2. Your account

Sign-up is closed. Use the account you already use for TaskMind; if you don't
have one, create it under **Authentication → Users → Add user**. The first
sign-in creates your PM profile, default statuses, India time zone, and starter Work and Personal areas.

Turn on two-step sign-in later from **Settings → Account** in the app.

## 3. Edge Functions

The same **Deploy to Supabase** run deploys all seven functions: `ai`,
`reminders`, `calendar`, `ai-background` and `link-preview`, then `api` and
`inbound` with JWT checking off (see below).

- **`ai`** is the only code that talks to an AI provider when you ask. It
  reads your key from Vault and needs no secrets of its own.
  It caps each answer, asks for JSON, and times out per action, so a slow or
  reasoning model fails with a readable message instead of hanging. After an
  update that touches it, run **Deploy to Supabase** again so `ai` and
  `ai-background` are redeployed.
- **`reminders`** sends web push and email. It needs secrets only for the
  channels you want. It also removes attachment files 30 days after you
  delete them.
- **`calendar`** reads your calendars' ICS addresses. It accepts only
  `https` (or `webcal`) addresses on public hosts, reads at most 5 MB, and
  keeps meetings from 30 days back to 60 days ahead.
- **`ai-background`** makes suggestions for To review and promise scanning you turn on in
  **Settings → AI**. It runs only for the scheduler, uses your key, honours
  your cap and switches, and never changes data: it leaves suggestions for
  you to apply.
- **`link-preview`** (Release 3) shows the title and state of Jira, Linear,
  GitHub and Google Docs links. It uses the read-only tokens you save in
  **Settings → Integrations**, and caches each answer for 6 hours. It fetches
  only public `https` hosts, and checks the host again on every redirect.
- **`api`** (Release 3) is the REST API for personal access tokens. It is
  scoped, revocable, limited to 120 calls a minute and logged. Its writes go
  through the same change sets as the app.
- **`inbound`** (Release 3) turns forwarded email and the Slack message
  shortcut into items under To review.

`api` and `inbound` check their own credentials (a token, a private address,
a Slack signature), so they are deployed with JWT checking off (`--no-verify-jwt`). Neither needs
a secret of its own. DEPLOY.md, section G, covers setting up email
forwarding, Slack, link previews, tokens and webhooks.

### Web push

Run **Deploy to Supabase** once with **Also make new web-push keys** ticked.
It saves the VAPID key pair as function secrets and shows the **public** key
in the run's summary. Put that public key in Vercel as
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` (step 4). Tick the box again only to replace the
keys; every device then has to turn push on again.

Optionally add `VAPID_SUBJECT` (`mailto:` and your email) under **Edge
Functions → Secrets** in the dashboard.

### Email

Email goes through Resend. To use it, open **Edge Functions → Secrets** in the
Supabase dashboard and add `RESEND_API_KEY` (your Resend key) and
`REMINDER_FROM` (for example `PM Workspace <reminders@your-domain>`).

### Schedule the sender

In the dashboard, go to **Integrations → Cron → Create job** and set it up as
follows:

- **Type:** Supabase Edge Function
- **Function:** `reminders`
- **Method:** POST
- **Schedule:** `* * * * *`

The database job queues reminders. This job sends them, and it skips anything
inside your quiet hours.

### Schedule the calendar and background AI

Create two more jobs the same way:

| Function | Schedule | Notes |
| --- | --- | --- |
| `calendar` | `*/5 * * * *` | syncs every user's calendars |
| `ai-background` | `0 * * * *` | only does work for users who turned it on |

Both must be called with the service-role key, or they sync nothing (the
calendar) or refuse (background AI). In the job's **HTTP headers**, set
`Authorization` to `Bearer <service_role key>`. The key then lives in the
cron job, inside Supabase. Never put it anywhere else. Each user's
**Sync now** button calls `calendar` with their own sign-in, and syncs only
their calendars.

## 4. Web app on Vercel

1. Import the repository in Vercel. The framework is detected as Next.js; keep
   the default build settings.
2. Add these environment variables:

   | Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL (Settings → API) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | optional, from step 3 |

   **Never** add the service-role key to Vercel or to any `NEXT_PUBLIC_`
   variable. Row-level security protects the data, and only the Edge
   Functions use the service role.
3. Deploy.
4. In Supabase, open **Authentication → URL Configuration**:
   - set **Site URL** to the Vercel URL;
   - add `https://<your-app>/reset` under **Redirect URLs**, so password-reset
     emails work.

The `reminders` job also does two more things:
- it prepares scheduled report drafts;
- it delivers webhooks. Each request is signed with `X-PM-Signature-256`.

## 5. Install it

Open the site in Chrome, Edge or Safari and choose **Install app**. On iPhone
the option is **Share → Add to Home Screen**. Web push on iPhone works only
from the installed app.

## 6. In the app

1. **Settings → AI:** paste your key. It is written to Vault and can't be read
   back. Saving it asks for your password again if you signed in more than ten
   minutes ago. Use **Test** to check it. You can also set a backup key, a
   daily cap, redaction, and which actions are on.
2. **Settings → TaskMind sync:**
   - map each TaskMind area or tag to a project, or ignore it;
   - choose **Bring in all TaskMind tasks** to backfill;
   - press **Sync now** any time you want both sides reconciled at once.
3. **Settings → Calendar:** paste the secret ICS address of your work
   calendar. Outlook gives you one under **Publish a calendar**; Google
   Calendar calls it **Secret address in iCal format**. Meetings then appear on
   Today, the Calendar, and in meeting prep.
4. **Settings → Notifications:** turn on push for this device, set quiet
   hours, and choose your briefs.
5. **Settings → Integrations** (optional):
   - email forwarding and the Slack shortcut;
   - link-preview tokens;
   - API tokens and webhooks.

## TaskMind: what changes on the phone side

Sync works with any TaskMind build:
- edits go both ways through `public.tasks`;
- tasks created here go through `public.web_new_tasks`, as TaskMind's own web
  page does.

TaskMind 1.45, with `schema_v8.sql`, makes PM changes reach the phone within
seconds (the phone listens through Realtime) and lets you choose how often the
phone checks on its own. Without schema v8 everything still works; the phone just
relies on its timer (10 minutes by default) and on **Sync now**.

TaskMind 1.44, with `schema_v7.sql`, adds two things:

- **Exact linking.** The phone copies the `web_new_tasks` row id onto the task
  it makes, as `web_origin_id`, so each PM task is linked to the right phone
  task. With older builds, a new task is matched by title, and the oldest
  pending row wins. **Settings → TaskMind sync** shows any task still waiting to be
  linked.
- **Matters follow PM.** Filing a task into a space that is mapped to a
  TaskMind matter moves it to that matter on the phone. Moving it to an
  unmapped space leaves its matter alone; a task is never unfiled.

## Local development

```bash
cp .env.example .env.local   # fill in the two Supabase values
npm install
npm run dev
```

| Command | Runs |
| --- | --- |
| `npm run typecheck` | TypeScript, strict |
| `npm run lint` | ESLint |
| `npm test` | unit tests (Vitest) |
| `npm run test:sql` | database tests against a throwaway Postgres; needs Postgres 15+ binaries, or `DATABASE_URL` set |
| `npm run build` | production build |

Without the two Supabase variables, the app shows a setup screen instead of
failing.
