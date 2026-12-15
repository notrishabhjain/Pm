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

## 2. Your account

Sign-up is closed. Use the account you already use for TaskMind; if you don't
have one, create it under **Authentication → Users → Add user**. The first
sign-in creates your PM profile, default statuses and an Inbox.

Turn on two-step sign-in later from **Settings → Account** in the app.

## 3. Edge Functions

```bash
supabase functions deploy ai
supabase functions deploy reminders
```

- **`ai`** is the only code that talks to an AI provider. It reads your key
  from Vault and needs no secrets of its own.
- **`reminders`** sends web push and email. It needs secrets only for the
  channels you want.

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
3. **Settings → Notifications:** turn on push for this device and set quiet
   hours.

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
