# PM Workspace

A personal project-management web app (installable PWA) for running projects,
commitments, deliverables and personal tasks as a PM. It shares a Supabase
project and sign-in with **TaskMind** and keeps tasks in two-way sync with it.

- Requirements (BRD, FRS, SRS): [`docs/requirements.md`](docs/requirements.md)
- Setup and deployment: [`SETUP.md`](SETUP.md)

## What's in it

**Daily work**
- **Today:** a ranked Focus list you can drag to reorder, with overdue and due
  items and who to chase.
  - Suggestions come with reasons.
  - Close-out at the end of the day, which carries unfinished Focus items over.
  - AI morning brief and day plan.
- **Inbox:** brain dump (one line, one item), AI split, filing, and CSV/JSON
  import.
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
- Export to PDF, Markdown or CSV, or print.
- Save report templates.

**AI everywhere, on your own key**
- Each module has its own actions.
- Every request is shown before it is sent.
- Every change the AI proposes is a checklist you accept item by item.
- Accepted changes go into history with actor `ai` and can be undone.
- Your key stays in Supabase Vault and is used only by the `ai` Edge Function.
- **Settings → AI** has a primary and a backup key, a daily cap, redaction,
  per-action switches and prompt overrides, and a call log.

**TaskMind sync**
- Status and field changes flow both ways through database triggers, so sync
  keeps working with the app closed.
- TaskMind areas and tags map to projects.
- A sync log lets you send a change again or unlink a task.

**Everything else**
- Drag and drop throughout, including the keyboard.
- Undo for every change.
- Full history per item.
- Saved views and a 30-day trash.
- Reminders by web push and email, with quiet hours.
- Two-step sign-in, dark mode, and JSON export.

## How it is built

| Part | What |
| --- | --- |
| Web | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, dnd-kit, Recharts, jsPDF |
| Data | Supabase Postgres with row-level security on every `pm_` table |
| Writes | `pm_apply_changeset` only: one transaction per user action, with history and undo |
| Server code | Edge Functions `ai` and `reminders`; `pg_cron` jobs |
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

**Release 2: built so far.**
- Two-step sign-in.
- Share-to-Inbox from the phone.
- Task links (blocks / relates).
- Burndown and velocity.
- Flow metrics: cycle time, throughput, CFD and WIP age.
- Waterfall phases and gates on a timeline.
- Suggested project health.
- People's commitment record.
- Meeting templates.
- Saved report templates.
- Editable AI prompts.

**Release 2: still to do.**
- TaskMind "maybe" items.
- Space templates.
- Dragging bars on the timeline.
- Deliverable sign-off and version log.
- Priority matrix and weekly plan.
- Meeting prep view.
- Assumptions on Today.
- Calendar sync and routines.
- DOCX/XLSX export, period comparison and personal metrics.
- Scheduled briefs.
- Custom fields.
- Background AI.
- Attachments.

**Release 3: not started.**
- Integrations, public API, and Shape Up and OKR templates.

**TaskMind side: to be done separately.**
- Schema v7 `web_origin_id`, which makes linking of tasks created here exact.
  See SETUP.md.
