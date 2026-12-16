# Setting up PM Workspace

PM Workspace runs on the **same Supabase project as TaskMind**, with the web app
hosted on Vercel. Each step is done once. Allow about 30 minutes.

## What you need

- The TaskMind Supabase project, with TaskMind's schema (`schema.sql` to
  `schema_v6.sql`) already applied.
- The Supabase CLI (`npm i -g supabase`), logged in with `supabase login`.
- A Vercel account linked to GitHub.
- Optional, for AI: an API key from Anthropic or from any OpenAI-compatible
  provider. You add it in the app itself, not here.

## 1. Database

Run the migrations in `supabase/migrations/` **in file-name order**. Use the
SQL editor in the Supabase dashboard, or run:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Every file is safe to run again. Every table starts with `pm_`, and nothing in
TaskMind's own tables changes shape. The sync file adds triggers on
`public.tasks` only if that table exists, so if you ever set up TaskMind
after PM Workspace, run `20261215000200_pm_taskmind_sync.sql` again.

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

Already running Release 1? Run only the new file. Run it after the earlier
files, never before.

## 2. Your account

Sign-up is closed. Use the account you already use for TaskMind; if you don't
have one, create it under **Authentication → Users → Add user**. The first
sign-in creates your PM profile, default statuses and an Inbox.

Turn on two-step sign-in later from **Settings → Account** in the app.

## 3. Edge Functions

```bash
supabase functions deploy ai
supabase functions deploy reminders
supabase functions deploy calendar
supabase functions deploy ai-background
```

- **`ai`** is the only code that talks to an AI provider when you ask. It
  reads your key from Vault and needs no secrets of its own.
- **`reminders`** sends web push and email. It needs secrets only for the
  channels you want. It also removes attachment files 30 days after you
  delete them.
- **`calendar`** reads your calendars' ICS addresses. It accepts only
  `https` (or `webcal`) addresses on public hosts, reads at most 5 MB, and
  keeps meetings from 30 days back to 60 days ahead.
- **`ai-background`** makes the Inbox and promise suggestions you turn on in
  **Settings → AI**. It runs only for the scheduler, uses your key, honours
  your cap and switches, and never changes data: it leaves suggestions for
  you to apply.

### Web push

Generate the VAPID keys and set them as secrets:

```bash
npx web-push generate-vapid-keys
supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<you>
```

Put the same **public** key in Vercel as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (step 4).

### Email

Email goes through Resend. To use it:

```bash
supabase secrets set RESEND_API_KEY=<key> REMINDER_FROM="PM Workspace <reminders@your-domain>"
```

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

## 5. Install it

Open the site in Chrome, Edge or Safari and choose **Install app**. On iPhone
the option is **Share → Add to Home Screen**. Web push on iPhone works only
from the installed app.

## 6. In the app

1. **Settings → AI:** paste your key. It is written to Vault and can't be read
   back. Saving it asks for your password again if you signed in more than ten
   minutes ago. Use **Test** to check it. You can also set a backup key, a
   daily cap, redaction, and which actions are on.
2. **Settings → Sync:**
   - map each TaskMind area or tag to a project, or ignore it;
   - choose **Bring in all TaskMind tasks** to backfill.
3. **Settings → Calendar:** paste the secret ICS address of your work
   calendar. Outlook gives you one under **Publish a calendar**; Google
   Calendar calls it **Secret address in iCal format**. Meetings then appear on
   Today, the Calendar, and in meeting prep.
4. **Settings → Notifications:** turn on push for this device, set quiet
   hours, and choose your briefs.

## TaskMind: what changes on the phone side

Nothing needs to change in TaskMind for sync to work. Without changes:

- edits go both ways through `public.tasks`;
- tasks created here go through `public.web_new_tasks`, as TaskMind's own web
  page does.

One planned TaskMind update makes linking exact. Schema v7 makes the phone copy
the `web_origin_id` of a `web_new_tasks` row onto the task it creates. Until
that update ships, a new task is matched to its PM row by title, and the oldest
pending row with that title wins. **Settings → Sync** shows any task that is
still waiting to be linked.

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
