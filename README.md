# PM Workspace

A personal project-management web app (installable PWA) for running projects,
commitments, deliverables and personal tasks as a PM. It shares a Supabase
project and sign-in with **TaskMind** and keeps tasks in two-way sync with it.

- Requirements (BRD, FRS, SRS): [`docs/requirements.md`](docs/requirements.md)
- Setup and deployment: [`SETUP.md`](SETUP.md)
- Deploying and connecting both apps: [`DEPLOY.md`](DEPLOY.md)
- User manual (deploy, connect, use): [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md)

## What's in it

**Daily work**
- **Today:** the same sections as TaskMind's Today on the phone: to decide,
  maybes, your day (shared with the phone, drag to order), suggestions with
  reasons, and who to chase.
  - Unfinished days carry over with one tap.
  - AI day plan.
- **Inbox:** the screen for decisions, kept apart from your task list, like the phone's Inbox.
  - "Maybe" tasks from TaskMind: add to tasks, or turn down.
  - Captured items: brain dump (one line, one item), AI split, filing, and
    CSV/JSON import.
  - Tasks without a project ("Needs a home"), which is tidying and never
    counted on the badge.
- **Discarded:** dropped tasks, turned-down TaskMind maybes, dismissed notes and
  deleted items, each with a way back.
- **One list at a time:** every task is in exactly one of **To confirm**
  (the phone captured it and you have not decided), **Active**, **Waiting**,
  **Later** or **Done**. Deciding in PM clears the "undecided" mark on the
  phone too, and a phone-side Later arrives as Later. One rule
  (`src/lib/taskLists.ts`) drives Today, the task tabs, the drawer and the
  review count.
- **Tidy headings:** a chatty or long title becomes a short heading with the
  original text kept as the description (the same rules as the phone).
- **Task types:** every task is marked task, commitment, deliverable or
  follow-up from its title and notes (rule-based, no AI key needed, also for
  tasks arriving from the phone). It can be overridden per task.
- **Work and Personal:** every project or area belongs to one of the two, with
  starter areas for each, and the task list filters by both type and domain.
- **India time:** profile time zone defaults to Asia/Kolkata; the header shows
  the live time in IST and warns if the device is in another zone.
- **Quick add** (`q`): natural-language dates, priorities, tags and spaces, plus
  "owe / owed" markers that create commitments.
- **Command bar** (`Ctrl/Cmd-K`): search, navigation, and Ask AI.

**Projects**
- Each project runs one of four methodologies: **Scrum, Kanban, Waterfall
  (phase-gate) or Simple**.
- Its tabs follow the methodology:
  - **Board:** WIP limits, swimlanes and quick add per column.
  - **Backlog** and **Sprints:** planning, burndown, velocity, close with
    carry-over and retro.
  - **Timeline:** phases and gates.
  - **Deliverables**, **RAID**, **Decisions** and **Status updates**.
  - **Metrics:** cycle time, throughput, CFD and WIP age.
  - **People** and **Settings:** your own workflow and statuses.
- **Portfolio:** every project's status and health, with suggested health and
  reasons.

**Commitments, people, notes, calendar, review**
- **Commitments:** what you owe and what you're owed, with renegotiation
  history and nudges.
- **People:** pages per person.
- **Meeting notes:** turn lines into tasks, commitments or decisions.
- **Calendar:** drag items to another day to reschedule.
- **Weekly review:** a 7-step wizard.

**Reports**
- Choose any scope and period, and add an optional AI narrative.
- Export to PDF, Word, Excel, Markdown or CSV, or print.
- Save report templates.

**AI everywhere, on your own key**
- Each module has its own actions.
- Every request is shown before it is sent.
- Every change the AI proposes is a checklist you accept item by item.
- Accepted changes go into history with actor `ai` and can be undone.
- **Fill in details** completes bare tasks (description, type, priority, area,
  tags) on its own, blanks only, as one undoable AI change; switch it off in
  Settings → AI.
- Replies are capped and asked for as JSON, reasoning models are turned down
  where the provider allows it, and each call reports how long it took.
- Your key stays in Supabase Vault and is used only by the `ai` Edge Function.
- **Settings → AI** has a primary and a backup key, a daily cap, redaction,
  per-action switches and prompt overrides, and a call log.

**TaskMind sync**
- Status and field changes flow both ways through database triggers, so sync
  keeps working with the app closed.
- TaskMind areas and tags map to projects.
- **Sync now** (header chip and Settings) reconciles both sides on demand, and
  shows how many tasks are waiting for the phone.
- Creating or completing a task on either side reaches the other within seconds.
- A sync log lets you send a change again or unlink a task.

**Everything else**
- Drag and drop throughout, including the keyboard.
- Undo for every change.
- Full history per item.
- Saved views and a 30-day trash.
- Reminders by web push and email, with quiet hours.
- Two-step sign-in, dark mode, and export of all your data and files.

## How it is built

| Part | What |
| --- | --- |
| Web | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, dnd-kit, Recharts, jsPDF, docx, ExcelJS |
| Data | Supabase Postgres with row-level security on every `pm_` table |
| Writes | `pm_apply_changeset` only: one transaction per user action, with history and undo |
| Server code | Edge Functions `ai`, `ai-background`, `calendar` and `reminders`; `pg_cron` jobs |
| Hosting | Vercel (web) + Supabase (data, auth, functions) |

```
src/app/            routes: (app)/ for signed-in pages, login, reset
src/components/     shell, task drawer, board, sprints, timeline, records, AI panel
src/lib/            data store, change sets, ranks, parsing, AI context, reports
supabase/migrations SQL, run in file-name order
supabase/functions  Edge Functions; _shared/ holds code the browser imports too
supabase/tests      SQL tests (run.sh starts a throwaway Postgres)
tests/              unit tests (Vitest)
```

## Status

Against the release plan in the requirements doc:

**Foundation and Release 1: built.**
- Sign-in, the one-door change sets with undo and history, and TaskMind
  two-way sync.
- Spaces with four methodologies, boards and sprints.
- Commitments, deliverables, RAID and decisions.
- AI on your own key, reports, reminders and the PWA.

**Release 2: built.**
- Planning:
  - a weekly plan with outcomes per project and capacity against hours;
  - a priority matrix per space;
  - editable suggestion weights;
  - routines;
  - time blocks and free time beside Today.
- Spaces:
  - space templates and custom fields;
  - a timeline for every project: drag to move or resize, drag to link, and
    locked by passed phase gates.
- Sprints:
  - burnup, and velocity charts that open their rows;
  - a planning view;
  - a stand-up digest;
  - sprint review notes;
  - a retro board whose actions become tasks.
- Work items:
  - task dependencies with cycle checks and "unblocked" notices;
  - deliverable sign-off, which tracks reviewers as promises owed to you;
  - deliverable version logs;
  - nudge drafts for promises owed to you;
  - assumptions to confirm on Today.
- Meetings:
  - read-only calendar sync (ICS);
  - meeting prep sheets;
  - notes linked to events;
  - prep and "what was agreed?" prompts.
- Inbox: TaskMind "maybe" items to approve or reject, and background AI
  suggestions to apply or dismiss.
- Reports:
  - Word and Excel export;
  - period and sprint comparison;
  - personal metrics over 4, 12 or 52 weeks;
  - every number opens its rows.
- Everything else:
  - scheduled briefs;
  - attachments on tasks, deliverables, notes, commitments, risks and
    decisions;
  - a zip export with your files;
  - two-step sign-in, share-to-Inbox, flow metrics, phases and gates,
    suggested health, and editable AI instructions with reset.

**Release 3: built.**
- Shape Up spaces:
  - pitches and a bet list;
  - six-week cycles with a fixed end, and cool-downs;
  - a hill chart;
  - a circuit breaker that sends unfinished bets back to shaping.
- OKRs:
  - objectives per quarter, for one space or across spaces;
  - key results measured by linked tasks (drag tasks onto them) or by a number;
  - progress, pace and closing scores.
- Scheduled report drafts: a template on a weekly, monthly or weekday
  schedule. It prepares a draft and notifies you; nothing is sent for you.
- Link previews for Jira, Linear, GitHub and Google Docs, in task notes and
  the Inbox.
- Forward-to-Inbox email with a sender allow list. It works with Postmark,
  SendGrid, Mailgun, Resend and Cloudflare.
- A Slack "Add to PM Inbox" message shortcut. It checks Slack's signature.
- Personal access tokens:
  - a REST API (`/v1/tasks`, commitments, deliverables, objectives, inbox);
  - scoped, revocable, limited to 120 calls a minute and logged.
- Signed webhooks with retries.

**TaskMind side: done (TaskMind 1.44, schema v7).**
- Exact linking of tasks created here.
- PM's matter mapping applied on the phone.

See [DEPLOY.md](DEPLOY.md) to deploy and connect both apps.
