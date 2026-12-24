# PM Workspace: BRD, FRS and SRS

Dec 15, 2026 · @RJ

## Summary

PM Workspace is a single-user, web-first system of record for everything you own as a product manager: tasks, commitments, deliverables and priorities across every project, plus your personal work. TaskMind keeps capturing from chats, calls and mail on your phone, and the two stay in step both ways: a status changed here changes in TaskMind, and the reverse. This app is where that work is organised, ranked and reported, with AI built into every module and run on your own key.

This document has three parts and a plan: the BRD says why the product exists and how success is measured, the FRS says what it does (numbered requirements with acceptance criteria), the SRS says how it is built, and the last section sets the release order and lists the decisions still open.

**How it is delivered.** An installable web app only, with sign-in, deployed the way TaskMind's web page is: Next.js on Vercel, and Supabase for the database, authentication and functions. It shares TaskMind's Supabase project and account, which is what makes two-way sync possible. Each project runs on a methodology you choose (Scrum, Kanban, Scrumban or waterfall), and every board and list supports drag and drop.

**Why a separate app.** TaskMind's unit of project work is a "matter": a name, a one-line summary and an open-task count. It has no deliverables, sprints, boards, milestones, risks, decisions, project health or status reports, and its areas are capped at ten. A PM running several projects needs those to answer "where does each project stand, and what do I owe next?" The findings come from the tm2 repo (README, build spec v2, user manual and the Supabase schemas).

**What carries over from TaskMind.** These ideas worked there and are kept on purpose:

- Every item can show where it came from, with the original words.
- A short, explainable Today list instead of an endless backlog.
- Promises are tracked in both directions: what you owe, and what you are waiting on.
- Nothing is sent to anyone automatically; the app drafts, you send.
- Every destructive action can be undone.

**Core concepts**

| Concept | What it is | Example |
| --- | --- | --- |
| Space | A project or a personal area; the container for everything else | Payments revamp; Home |
| Task | One unit of work you do, with a date, priority and optional sub-tasks | Draft the rollout plan |
| Commitment | A promise with a counterparty and a date, in either direction | You owe Priya the PRD by Friday; the dev lead owes you an estimate by Wednesday |
| Deliverable | A named output of a project that someone reviews or accepts | PRD v1, launch checklist |
| Priority | How much an item matters (P0 to P3), plus a short daily Focus list | PRD is P0 and sits on today's Focus |
| Methodology | How a project runs: Scrum, Kanban, Scrumban, waterfall or custom; sets its workflow, boards and sprints | Payments revamp runs Scrum in two-week sprints |
| Report | A summary of any scope over any period, exported as PDF, Markdown or CSV | Status of Payments revamp for 1 to 31 October |

## Business requirements (BRD)

The business case is one PM, several projects and no single place that shows what is owed, to whom, by when and in what order. The product succeeds if you trust it enough to stop keeping that picture in your head, chats and scattered docs.

### Problems to solve

- Commitments live in chats, calls and meeting notes, so promises are missed or renegotiated without a trace.
- Priorities are implicit: nothing says why one task beats another today.
- Deliverables are tracked in documents and memory, so "what is due next, per project" takes manual digging.
- There is no portfolio view: project health is rebuilt from scratch before every review.
- Weekly status updates are written by hand from half-remembered facts.
- Personal tasks and project work compete in one list or in separate apps.

### Business objectives and success measures

Targets are proposals. Baselines are measured during the first four weeks of use, then the targets are confirmed.

| ID | Objective | Measure | Proposed target |
| --- | --- | --- | --- |
| BO-1 | One trusted list | New commitments logged within one working day of being made | 95% |
| BO-2 | No silent misses | Commitments that pass their date without a recorded renegotiation or outcome | 0 per month |
| BO-3 | Faster status reporting | Time to produce the weekly update for all active projects | Under 15 minutes |
| BO-4 | Clear daily priorities | Working days with a Focus list set before 10:00 | 80% |
| BO-5 | Portfolio visibility | Active projects with a health rating updated in the last 7 days | 100% |
| BO-6 | Low upkeep | Time to capture one task, and daily admin time | Under 10 seconds; under 10 minutes |
| BO-7 | One truth with TaskMind | Linked tasks whose status differs between the two apps after a phone sync | 0 |
| BO-8 | Reports on demand | Time to produce a report for any scope and period, ready to share | Under 2 minutes |
| BO-9 | AI in every module, on your terms | Modules with at least one AI action; AI calls made without your own key | 100%; none |

### Stakeholders and users

| Who | Role | Interest |
| --- | --- | --- |
| You, the PM | Owner and only user in release 1 | Running every project and personal task from one place |
| Project stakeholders | Receive status updates and sign off deliverables | Accurate, on-time updates; no surprises |
| Counterparties | People who owe you, or are owed by you | Their promises are visible to you; yours are kept |
| TaskMind | Companion app and capture source | Statuses and edits flow both ways, with no double entry |
| Future co-PM or manager | Possible read-only viewer after release 3 | Seeing project status without asking you |

### Scope

| In scope (releases 1 to 3) | Out of scope |
| --- | --- |
| Spaces: projects and personal areas | Multi-user teams, roles and shared editing |
| Tasks, commitments, deliverables, priorities; Scrum, Kanban, Scrumban and waterfall projects with boards, backlog and sprints; drag and drop | Time tracking, billing, invoicing |
| Risks, issues, decisions, meetings, people | Resource and capacity planning across a team |
| Today, weekly review, portfolio and status reports | Replacing Jira or Linear for engineering tickets |
| Calendar read, reminders, digests | Native mobile apps (the web app is installable instead) |
| Two-way TaskMind sync, AI in every module on your own key, a report builder with exports, link previews | Budgets and financial tracking |

### Business rules

| ID | Rule |
| --- | --- |
| BR-1 | A commitment always has a counterparty and either a due date or an explicit "no date". |
| BR-2 | Moving a commitment's due date is a renegotiation: it is recorded with a reason and counted, never silently overwritten. |
| BR-3 | Every item belongs to exactly one space. Personal items never appear in project reports. |
| BR-4 | A deliverable cannot be marked Accepted before it has been marked Delivered. |
| BR-5 | The app never contacts anyone on your behalf. It drafts messages and reports; you send them. |
| BR-6 | Suggestions from rules or AI never change data until you confirm, and each shows the words or signals behind it. |
| BR-7 | Deleting is reversible for 30 days. Exports are available at any time. |
| BR-8 | The daily Focus list holds at most five items by default, so it stays a decision rather than a backlog. |
| BR-9 | A task linked to TaskMind is one task seen in two places. A change to its status or main fields on either side is mirrored to the other; when both sides changed it, the later edit wins and the value that lost is recorded. |
| BR-10 | AI runs only on your own key. With no key, no AI call is made and nothing leaves the app; every other feature still works. |
| BR-11 | Every project has a methodology that sets its workflow, but each status belongs to a category (To do, Doing, Waiting, Done, Dropped), so reports and sync read every project the same way. |

### Assumptions, constraints and dependencies

- One user, one workspace, India Standard Time by default; text in English, Hindi or Hinglish must display and search correctly.
- Built and run by one person, so the stack must be small and mostly managed services.
- The existing Supabase and Next.js experience from TaskMind's web page is reused.
- TaskMind and this app share one Supabase project and one account. Sync uses TaskMind's existing web-edit columns and task queue, plus one small additive change in the tm2 repository (see Two-way sync with TaskMind in the SRS).
- Free or low-cost tiers should cover hosting; AI usage, when enabled, is paid per use with your own key.

### Business risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Double entry with TaskMind | Two lists drift apart; the new one is abandoned | Two-way sync in release 1 with a visible sync log; the source label shows on every item that came from TaskMind |
| Scope grows before anything is usable | Months pass with no daily use | Release 1 is built in five slices, each usable on its own, and has a two-week real-use gate before release 2 starts |
| Upkeep feels heavier than the benefit | Items stop being logged | Capture in under 10 seconds, keyboard-first, a five-minute weekly review |
| Data loss or lock-in | Years of history at risk | Full JSON export, nightly backup, restore tested before release 2 |
| AI sends private text to a provider | Privacy exposure | Needs your own key, redaction on, a never-send switch per space, every call logged and viewable |
| Sync loop, duplicate or lost edit | Tasks duplicated or silently overwritten in either app | Database triggers with loop guards, the later-edit-wins rule, a conflict log, a pause switch, and randomised sync tests |
| AI key leaks or runs up cost | Account misuse and an unexpected bill | Key held in Supabase Vault and write-only, sign-in again to change it, daily usage cap, full call log |

## Functional requirements (FRS)

The product has 21 modules and 124 numbered requirements, each with an acceptance criterion that can be tested. IDs read FR-module-number and stay stable so tests, commits and tickets can cite them. The Rel. column says when a requirement ships: R1 is the version you run your day on, including sign-in, TaskMind sync, boards, AI on your own key and reports. R2 adds metrics, waterfall timelines, the calendar and richer exports. R3 adds outside integrations and further methods.

### Authentication (FR-AUT)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-AUT-1 | Sign in with email and password through Supabase Auth, on the same account TaskMind already uses. Sign-up is closed: the account is created in the Supabase dashboard, as in TaskMind's setup. | R1 | A wrong password shows one generic error. No sign-up link exists. The same email and password work in TaskMind and here. |
| FR-AUT-2 | Reset a forgotten password by email, and change the password while signed in. | R1 | The reset link works once and expires. Changing the password asks for the current one and warns that the TaskMind app needs the new password. |
| FR-AUT-3 | Sign out on this device or on every device. | R1 | After signing out everywhere, other sessions stop within the access-token lifetime, at most one hour. |
| FR-AUT-4 | Every page and every data call requires a session. Visitors without one see only the sign-in screen. | R1 | A direct link redirects to sign-in and returns to the page afterwards. Queries without a session return nothing (row-level security). |
| FR-AUT-5 | Sign in again before sensitive actions: viewing or changing the AI key, a full export, deleting data, changing the password. | R1 | If the last sign-in is older than 10 minutes, the action asks for the password first. |
| FR-AUT-6 | Optional TOTP two-factor sign-in. | R2 | Setup shows a QR code and recovery codes. Two-factor gates this web app only; the TaskMind app keeps signing in with the password. |

### TaskMind sync (FR-SYN)

Sync is two-way and needs TaskMind and this app to share one Supabase project and account (SRS, Two-way sync with TaskMind). The phone applies changes made here at its next sync run, which is at least hourly.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-SYN-1 | Every TaskMind task is mirrored here with title, notes, due date and time, reminder, priority, status, tags, area, Today date, source label and evidence quote. Tasks not yet filed arrive in the Inbox. | R1 | A task captured on the phone appears here within 5 seconds of the phone's sync, with its evidence quote. Repeated syncs create no duplicates. |
| FR-SYN-2 | Every task created here is mirrored to TaskMind, except in spaces set to "PM only". It reaches the phone through TaskMind's queue of web-created tasks, so TaskMind's own intake path still creates it. | R1 | The task shows in TaskMind after its next sync with title, notes, due date and priority, and stays linked to the same task here. |
| FR-SYN-3 | Status is mirrored both ways by category (SRS mapping table): Done completes the TaskMind task, Dropped archives it, Waiting adds its waiting-on tag, and the reverse. | R1 | For each of Done, reopened, Dropped, Waiting and deleted, a change on either side shows on the other after one phone sync. A recurring task completed here still creates its next occurrence in TaskMind. |
| FR-SYN-4 | Edits to title, notes, due date, reminder, priority, area and Today date are mirrored both ways. | R1 | Changing a due date here changes it in TaskMind after its next sync, and the reverse. No other TaskMind field is touched. |
| FR-SYN-5 | When both sides edit the same task, the later edit wins, as in TaskMind. The value that lost is kept in the item's history and in the sync log. | R1 | History shows the lost value and its time. A badge in Settings counts conflicts not yet seen. |
| FR-SYN-6 | Fields that exist only here (project, sprint, epic, story points, finer statuses such as In review) are never sent to TaskMind and are never changed by a sync. | R1 | After any number of phone edits, every PM-only field on the task is unchanged. |
| FR-SYN-7 | TaskMind matters map to projects and areas to spaces, through a mapping you confirm once. Tasks tagged waiting-on arrive with status Waiting and can be promoted to an Owed-to-me commitment in one click. | R1 | The mapping screen lists unmapped matters and areas. Confirming a mapping files all of its tasks. A new matter later raises one Inbox prompt. |
| FR-SYN-8 | A sync status screen shows the last run each way, counts mirrored, conflicts and unlinked items, with "Re-sync this task", "Unlink" and a pause switch. | R1 | Unlink stops mirroring that task and deletes neither copy. Pause stops both directions and resumes without losing changes made meanwhile. |
| FR-SYN-9 | TaskMind's maybes (review items) appear here with evidence and confidence. Approving or dropping one records the decision TaskMind carries out. | R2 | A decision made here is applied on the phone at its next sync, and the item leaves both lists. |
| FR-SYN-10 | If TaskMind erases its data, linked tasks here are kept and marked Unlinked instead of being deleted. | R2 | After "Erase everything" in TaskMind, no task here disappears; each shows an Unlinked mark. |
| FR-SYN-11 | When TaskMind finds a message saying a task is finished, ask here whether it is done, with the words. | R3 | Yes finishes it in both apps; Not yet leaves it open. Nothing is closed unasked. |

### Spaces (FR-SPC)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-SPC-1 | Create, rename, archive and restore spaces of type Project or Personal. | R1 | A new space shows in the sidebar at once. Archived spaces leave the sidebar but stay searchable and restorable. |
| FR-SPC-2 | A project space holds name, goal, methodology (FR-MTH-1), a TaskMind sync switch, lifecycle status (Idea, Planned, Active, On hold, Done, Cancelled), start and target dates, health (Green, Amber, Red, Unrated) and a colour. | R1 | Changing health stores the date and an optional note. The health history is visible on the project. |
| FR-SPC-3 | Personal spaces start as Home, Money, Health and Family, are editable, and support tasks, commitments and routines but not risks or status reports. | R1 | Project-only tabs are hidden in personal spaces. There is no cap on the number of spaces. |
| FR-SPC-4 | Rank active projects in a portfolio order by drag and drop. | R1 | The order persists. It sets the default sort of the portfolio and feeds the project-rank signal in priority scoring. |
| FR-SPC-5 | Space templates (for example Product launch, Discovery) that pre-create deliverables, tasks and routines. | R2 | Applying a template with a start date creates its items with due dates offset from that date. All of them stay editable. |

### Capture and Inbox (FR-CAP)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-CAP-1 | Quick-add from any screen by shortcut key or button. Typed markers set fields: date words, #space, @person, !priority. | R1 | Typing "Send PRD to @Priya fri #Payments !p1" shows a preview with those fields set and saves on Enter. The words aaj, kal and parso read as today, tomorrow and the day after. |
| FR-CAP-2 | The Inbox holds items not yet filed. Triage files an item to a space, converts it to a task, commitment or note, or dismisses it. | R1 | The Inbox count shows in the sidebar. Triage works from the keyboard. Inbox items never appear in Focus or in reports. |
| FR-CAP-3 | Brain dump: paste free text and each line becomes a draft item; tick the ones to keep. | R1 | No item exists until confirmed. Every draft's fields are editable in the preview. |
| FR-CAP-4 | Import CSV or JSON, including TaskMind exports, with a column-mapping step. | R1 | The preview maps TaskMind areas to spaces and matters to projects. Re-importing the same file creates no duplicates. |
| FR-CAP-5 | Receive text and links shared from the phone through the installed web app's share action. | R2 | Sharing a link from another Android app creates an Inbox item with that content and the source app noted. |

### Tasks (FR-TSK)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-TSK-1 | Create, edit, complete, reopen, archive and delete tasks with title, markdown notes, due date and time, start date, priority, estimate (minutes or story points), space, deliverable, tags and assignee (you or a person). | R1 | Saves finish within 500 ms at p95 and show in every view. Completing a task stamps the time. |
| FR-TSK-2 | Sub-tasks to three levels. | R1 | The parent shows done over total. Completing a parent with open sub-tasks asks whether to complete them too. |
| FR-TSK-3 | Status comes from the project's workflow (FR-MTH-3); the default is To do, In progress, Blocked, Waiting, Done, Dropped. Blocked and Waiting take a reason or a person, and a chase date. | R1 | A Waiting task appears in the Waiting-on view, and on Today on its chase date. |
| FR-TSK-4 | Recurring tasks: daily, weekly, monthly, custom interval, and N days after completion. | R1 | Completing an occurrence creates the next from the rule. One occurrence can be skipped. Editing offers "this one" or "all future". |
| FR-TSK-5 | Views: list, board by status, grouping by space, deliverable, due date or person. Multi-select with bulk complete, move, re-prioritise and tag. | R1 | A bulk action on 100 selected tasks finishes in under 2 seconds and is undone in one step. |
| FR-TSK-6 | Reschedule shortcuts: +1 day, next Monday, pick a date, and "Move all overdue to today". | R1 | Every reschedule keeps the previous due date in the item's history. |
| FR-TSK-7 | Dependencies: a task or deliverable can be blocked by another. | R2 | A blocked item shows its blocker. Completing the blocker highlights what became unblocked. Circular links are refused. |

### Methodologies (FR-MTH)

Methodology is a project setting, not a separate app. It chooses the vocabulary, the default workflow and which tabs appear, while every item stays a task that syncs, reports and prioritises the same way.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-MTH-1 | Each project chooses a methodology when created: Scrum, Kanban, Scrumban, Waterfall (phased) or Custom. The choice sets the default workflow, vocabulary and tabs, and can be changed later. | R1 | A Scrum project shows Board, Backlog and Sprints. A Kanban project shows Board only. Changing methodology keeps every item. |
| FR-MTH-2 | Work item types: Epic, Story, Task, Bug and Spike, nested as epic, story, task, sub-task. | R1 | The type shows as an icon and filters lists. An epic shows progress from its children. |
| FR-MTH-3 | Each project has an ordered workflow of statuses, and every status belongs to a category: To do, Doing, Waiting, Done or Dropped. Statuses can be added, renamed and reordered. | R1 | Deleting a status asks where its items go. The category drives sync, reports and metrics, so one report reads every project. |
| FR-MTH-4 | Board: columns are statuses, cards drag between columns, with optional swimlanes by epic, assignee or priority and a WIP limit per column for Kanban and Scrumban. | R1 | A column over its limit is highlighted. Dropping a card changes its status, writes history and syncs to TaskMind. |
| FR-MTH-5 | Backlog: a ranked list of items outside any sprint, with story-point or hour estimates, filters by epic and type, and a quick split of a large item. | R1 | Rank survives a reload. Estimates total for any selection. Splitting keeps the original as the parent. |
| FR-MTH-6 | Sprints for Scrum: name, goal, start, end and capacity. Plan by dragging backlog items in, start and close the sprint, and send unfinished items to the next sprint or back to the backlog. | R1 | One sprint is active per project. Closing asks about each unfinished item. Committed and completed points are stored at close. |
| FR-MTH-7 | Sprint metrics: burndown, burnup, velocity over past sprints, and committed against completed. | R2 | Each chart opens its rows. Capacity for the next sprint defaults to the average of the last three closed sprints. |
| FR-MTH-8 | Flow metrics for Kanban and Scrumban: cycle time, lead time, weekly throughput, cumulative flow, and the age of work in progress. | R2 | Computed from status-change history for a period you choose. Items older than the 85th percentile of cycle time are flagged. |
| FR-MTH-9 | Waterfall projects: phases with entry and exit gates, milestones and deliverables on a to-scale timeline, and dependencies between phases and items. | R2 | A gate lists its exit criteria as a checklist. Marking it Passed with unchecked criteria needs an override note. |
| FR-MTH-10 | Ceremony support: a sprint planning view (capacity against selection), a daily stand-up digest (done, doing, blocked), sprint review notes linked to accepted deliverables, and a retrospective board (went well, to improve, actions). | R2 | Retrospective actions become tasks in one click. The stand-up digest is built from status changes in the last working day. |
| FR-MTH-11 | Further methods as templates: Shape Up cycles (fixed-length cycles with a bet list) and OKRs (objectives and key results linked to tasks). | R3 | A cycle has a fixed end and a bet list. A key result shows progress from its linked tasks. |

### Drag and drop (FR-DND)

Dragging is the main way to organise work. Every drag has a keyboard and touch alternative (FR-DND-7).

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-DND-1 | Boards: move cards between columns and swimlanes and reorder them within a column. | R1 | The card moves on screen at once, saves within 500 ms and is undone in one step. A drop the workflow forbids snaps back with the reason. |
| FR-DND-2 | Backlog and sprints: drag to rank the backlog, from the backlog into a sprint and back, and a task onto an epic to attach it. | R1 | Rank and sprint membership update in one save. Dropping onto a closed sprint is refused. |
| FR-DND-3 | Today and Focus: drag tasks from Suggested, Due or Overdue into Focus, and reorder Focus. | R1 | A sixth item is refused with the Focus limit (BR-8) and offered as a swap. |
| FR-DND-4 | Organising: drag tasks onto a space in the sidebar to move them, Inbox items onto a space or onto Today, projects in the portfolio to rank them, and sub-tasks, statuses and checklist items to reorder them. | R1 | Each drop is one undoable action. Moving a task to another space keeps its history and its TaskMind link. |
| FR-DND-5 | Several selected items can be dragged together. Drop targets highlight, an insertion line shows where the item will land, and Esc cancels. | R1 | Dragging 20 selected cards into a column keeps their relative order. Esc during a drag changes nothing. |
| FR-DND-6 | Timeline: drag a bar to move it, drag its ends to change start and end, and drag between bars to add a dependency. | R2 | Dates snap to whole days. Each change writes history and respects phase gates. |
| FR-DND-7 | Every drag has a keyboard and touch equivalent: pick up with Space, move with the arrow keys, drop with Space; long-press on touch; a "Move to" menu on every card; screen-reader announcements. | R1 | Every operation in FR-DND-1 to FR-DND-5 can be completed without a pointer, checked by automated tests. |

### Commitments (FR-CMT)

Commitments are the feature TaskMind users will miss most elsewhere, so they are first-class here and not a tag on a task.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-CMT-1 | Record a commitment with direction (I owe, Owed to me), counterparty, what, due date, space, priority and source (a quote, a meeting note or a link). | R1 | The form refuses a missing counterparty (BR-1). The source shows on the commitment. |
| FR-CMT-2 | Status: Open, At risk, Kept, Broken, Renegotiated, Cancelled. | R1 | Kept stores the date. Broken asks for a one-line reason. Cancelled is left out of counts. |
| FR-CMT-3 | Renegotiate: changing the due date records old date, new date, reason and who asked, and adds one to the slip count. | R1 | The slip count shows on the commitment and in the ledger. The full history is listed (BR-2). |
| FR-CMT-4 | Ledger view: two lists, I owe and Owed to me, grouped by person, with age, overdue marks and a filter by space. | R1 | Totals per person are visible. An overdue item is marked without opening it. |
| FR-CMT-5 | Link a commitment to tasks and deliverables. When every linked task is done, ask whether to mark the commitment Kept. | R1 | The prompt appears once per commitment and can be dismissed with "not yet". |
| FR-CMT-6 | Draft a follow-up for an overdue waiting task or an Owed-to-me item from a template (English or Hinglish, friendly or firm); open it in WhatsApp or copy it, never send it. | R2 | The draft names the item and date and is editable. Opening or copying stamps the date on the commitment (BR-5). |
| FR-CMT-7 | Show each person's record: kept, late and broken counts over the last 90 days. | R2 | Shown on the person page once at least five commitments are closed. Each count links to its items. |
| FR-CMT-8 | A confirmed task from TaskMind that is a promise becomes a commitment by itself: waiting is Owed to me, said by the user is I owe. | R3 | Finishing, dropping or moving the date of either does the same to the other. One task never makes two commitments. |

### Deliverables (FR-DLV)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-DLV-1 | Create a deliverable in a project with name, type (Document, Release, Decision, Report, Milestone, Other), owner (you or a person), due date, acceptance criteria, reviewers, links (Docs, Figma, Jira) and version. | R1 | Name, type and due date are required. Links open in a new tab and show their host name. |
| FR-DLV-2 | Status: Not started, In progress, In review, Delivered, Accepted, Rework, Dropped. | R1 | Moving to In review, Delivered or Accepted stamps the date. Accepted before Delivered is refused (BR-4). |
| FR-DLV-3 | Progress rolls up from linked tasks (done over total), with a manual override. | R1 | The percentage and count show on the deliverable. A deliverable with an overdue linked task shows a warning. |
| FR-DLV-4 | A deliverable list per project, and a cross-project "due in the next 14 days" view. | R1 | Sorted by due date and filterable by status and space. Overdue ones come first. |
| FR-DLV-5 | Timeline of a project's deliverables, drawn to scale, with drag to change a date. | R2 | A date change keeps a history entry. Dependencies are drawn as links. |
| FR-DLV-6 | Sign-off tracking per reviewer: Pending, Approved or Changes requested, with a date. | R2 | A "review by" date creates an Owed-to-me commitment on the reviewer. When all reviewers approve, offer to mark the deliverable Accepted. |
| FR-DLV-7 | Version log per deliverable (v1, v2) with a note and a link. | R2 | Newest first. The current version shows on the list row. |

### Priorities and Focus (FR-PRI)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-PRI-1 | Priority P0 to P3 on tasks, commitments and deliverables, with editable definitions. Starting definitions: P0 do today, P1 this week, P2 this month, P3 someday. | R1 | Definitions appear as a tooltip wherever priority is set. New items default to P2. |
| FR-PRI-2 | Today view with five parts: Focus (at most five, BR-8), Due today, Overdue, Waiting-on chases due, and Suggested. | R1 | The Focus list survives a reload. At day close, unfinished Focus items offer roll-over or removal. |
| FR-PRI-3 | Each suggestion carries a one-line reason from visible rules: overdue, due soon, priority, project rank, blocks others, repeated slips, stale (see Scoring rules in the SRS). | R1 | Every suggestion shows its reason. "Add to Focus" takes one click. Weights are fixed in R1. |
| FR-PRI-4 | Editable scoring weights, and a priority matrix (urgent against important) per space. | R2 | Changing a weight re-ranks suggestions at once. Dragging an item in the matrix changes its priority. |
| FR-PRI-5 | Weekly plan: choose each project's top outcomes for the week and compare estimated minutes with available hours (working hours set in Settings). | R2 | A day or week over capacity shows the overage in minutes. Nothing is blocked. |

### Project hub and portfolio (FR-PRJ)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-PRJ-1 | Portfolio dashboard: one row per active project with health, next deliverable and date, open P0 and P1 count, overdue count, commitments you owe due this week, and date of the last update. | R1 | Rows follow project rank. A row with no update in 7 days is marked stale. It loads within the limit in NFR-PERF-2. |
| FR-PRJ-2 | Project page with tabs: Overview, Board, Backlog and Sprints (where the methodology uses them), Tasks, Deliverables, Commitments, RAID, Updates, Notes, People. | R1 | Each tab shows a count. Overview shows goal, health, the next three deliverables and open asks. |
| FR-PRJ-3 | Suggested health computed from signals (overdue deliverables, high risks, slipped commitments), shown beside the health you set. | R2 | The suggestion lists its reasons and never overwrites your rating (BR-6). |

### People and stakeholders (FR-PPL)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-PPL-1 | Person record: name, team or organisation, role, contact notes and importance (Key or Normal). The person page lists open commitments both ways, assigned tasks, deliverables they review and recent meetings. | R1 | Opening a person shows what you owe them and what they owe you, with no filtering needed. |
| FR-PPL-2 | Stakeholder list per project: role (Sponsor, Approver, Contributor, Informed), communication cadence and last contact date. | R1 | A person past their cadence is flagged on the project's People tab. |
| FR-PPL-3 | Prep view for a 1:1 or meeting: everything open with the chosen people, on one page. | R2 | One click from a person, a meeting note or a calendar event. Printable. |
| FR-PPL-4 | Everyone a confirmed TaskMind task came from becomes a person here, with the phone number the phone's contacts have. Two entries for one person can be merged. | R3 | No person is made for a task still to be decided. A merge keeps every task, promise and meeting. |

### Risks, issues and decisions (FR-RSK)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-RSK-1 | Risks with description, likelihood (1 to 3), impact (1 to 3), owner, mitigation, status (Open, Mitigating, Closed, Occurred) and review date. | R1 | Score is likelihood times impact. Open risks scoring 6 or more show on the portfolio row. |
| FR-RSK-2 | Issues and blockers with description, severity, owner, due date and status, linkable to the tasks they block. | R1 | A linked task shows its issue. Closing the issue offers to unblock the task. |
| FR-RSK-3 | Decision log: decision, context, options considered, decider, date, status (Proposed, Decided, Reversed) and links. A "decision needed by" date puts the item on Today. | R1 | A Decided item cannot be edited silently; every change is kept in its history. |
| FR-RSK-4 | Assumptions with a "validate by" date. | R2 | An assumption past its date shows on Today until marked Confirmed or Wrong. |

### Meetings and notes (FR-MTG)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-MTG-1 | Meeting note with title, date, attendees (people), space, agenda and markdown notes. | R1 | Attendees link to person pages. Each note belongs to one space. |
| FR-MTG-2 | Turn a selected line of a note into a task, a commitment (direction chosen) or a decision in one action. | R1 | The new item links back to the note and keeps the selected words as its source quote. |
| FR-MTG-3 | Meeting templates: 1:1, stand-up, steering committee, retro. | R2 | Choosing a template inserts its headings and an action section. |
| FR-MTG-4 | Link a calendar event to a note. Offer the prep view 30 minutes before, and ask "anything agreed?" after the event when no note exists. | R2 | Prompts respect quiet hours and can be switched off one by one. |

### Planning and reviews (FR-PLN)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-PLN-1 | Calendar view (week and month) of due dates for tasks, commitments and deliverables, coloured by space. | R1 | Dragging an item to another day reschedules it, with undo. |
| FR-PLN-2 | Read-only calendar sync (Google first, Outlook later): show the day's events beside Today, the free time between them, and time-blocks for tasks. | R2 | Events refresh within 5 minutes. Time-blocks are stored here and are not written to the external calendar unless you switch that on. |
| FR-PLN-3 | Daily close-out at a set time: roll over, reschedule or drop unfinished Focus items. | R1 | Takes under a minute, one click per action. A skipped day is not reported as a failure. |
| FR-PLN-4 | Weekly review wizard: clear the Inbox, check each project's health, check commitments both ways, handle stale items (untouched for 21 days), choose next week's top outcomes. | R1 | Finishing writes a review record. A week with no review is shown on the portfolio. |
| FR-PLN-5 | Routines: recurring checklists such as a monthly status pack, quarterly planning prep or bill reminders. | R2 | A routine creates its checklist as tasks on each occurrence date. |

### Reports and exports (FR-RPT)

The portal builds a report for any scope and any period from your own data, and exports it. Reports are generated in the browser.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-RPT-1 | Report builder: choose the scope (one project, several projects, all projects, my tasks across everything, one personal space, one person or one sprint), a period (this week, last week, this month, this quarter, a sprint, or a custom start and end) and the sections to include, with a live preview. | R1 | Any period from one day to several years works. The preview updates within 3 seconds at 10,000 tasks. Empty sections are hidden. |
| FR-RPT-2 | Section library: summary counts, completed work, in progress, upcoming and overdue, commitments kept, broken and open, deliverables and sign-offs, sprint outcomes, risks, issues and decisions, estimates, and waiting-on. Each section can be grouped by project, status, person, priority or week. | R1 | Summary totals equal the rows listed under them. Every row links to its item. |
| FR-RPT-3 | Two ready-made reports: Project status (for stakeholders) and My tasks summary (for yourself). | R1 | One click produces either for the chosen scope and period. |
| FR-RPT-4 | Export as PDF, Markdown or CSV (one file per section), and print. | R1 | A 1,000-task report exports within 10 seconds. CSV opens correctly in Excel with Devanagari text. The PDF fits A4 with page numbers and the period in the header. |
| FR-RPT-5 | Reports are built in the browser from your own data. Nothing is sent anywhere unless you ask for an AI narrative. | R1 | The network log shows no third-party request while a report is built or exported without AI. |
| FR-RPT-6 | AI narrative on your own key: a summary paragraph or a full status narrative for a chosen audience (stakeholder, manager, yourself) and tone. | R1 | Every sentence cites the items it used. Without a key the button opens key setup. Editing the narrative never changes the data. |
| FR-RPT-7 | Project updates: dated entries with health, progress summary, next steps, blockers and asks, shown as a timeline on the project and available as a report section. | R1 | Saving an update stamps the project's last-update date. |
| FR-RPT-8 | Saved report templates: keep scope, sections and a relative period such as "last 7 days", and reopen later with the period moved forward. | R2 | A saved template reruns on new dates with no edits. |
| FR-RPT-9 | Export as DOCX and XLSX. | R2 | XLSX has one sheet per section with filters on. DOCX keeps headings and tables. |
| FR-RPT-10 | Compare two periods (this sprint against last, this month against last): changes in completed, overdue, commitments kept and slips. | R2 | Each difference is shown as a number and opens the rows behind it. |
| FR-RPT-11 | Personal metrics: tasks done per week, commitments kept rate, overdue ageing, slip counts by person and by project. | R2 | Each chart opens its underlying rows. Periods of 4, 12 and 52 weeks. |
| FR-RPT-12 | A draft report prepared on a schedule (for example Friday 15:00), announced by a notification. | R3 | The draft is never sent; you review and copy it (BR-5). |

### Reminders and digests (FR-NTF)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-NTF-1 | Reminders for tasks, commitments and deliverables: at a time, a set interval before the due date, or on the chase date. Delivered in the app, as web push and by email. | R1 | A reminder fires within 60 seconds of its time. Snooze offers 1 hour, 3 hours, tomorrow 09:00 and custom. |
| FR-NTF-2 | Morning brief (default 09:00), evening wrap-up (default 18:30) and weekly review reminder (Sunday 18:00), each switchable. A brief with nothing to say is not sent. | R2 | Content matches the Today view. Times follow the time-zone setting. |
| FR-NTF-3 | Quiet hours and per-channel switches. | R1 | Nothing is delivered in quiet hours. Deferred reminders arrive when they end. |

### Search and saved views (FR-SRC)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-SRC-1 | Global search (Ctrl or Cmd K) across tasks, commitments, deliverables, people, notes, decisions and risks. | R1 | Results are grouped by type and appear within 300 ms at p95. Devanagari text matches. |
| FR-SRC-2 | Filters and saved views by space, priority, status, person, tag and date range; pin saved views to the sidebar. | R1 | A saved view reopens with the same filters and sort. |
| FR-SRC-3 | Tags and custom fields (text, select, date, number) per space. | R2 | A custom field can be filtered on, grouped by and shown as a column. |

### Other integrations (FR-INT)

> December 2026: FR-INT-1, FR-INT-2, and the calendar sync in FR-PLN-2 and FR-MTG-4 were built, never used, and removed to keep the app light. Time blocks, meeting notes and prep sheets stay.

TaskMind is covered by FR-SYN and the calendar by FR-PLN-2. These are the remaining connections.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-INT-1 | Link previews: paste a Jira, Linear, GitHub or Google Docs link and see its title and status badge. No two-way sync. | R3 | A failed preview falls back to the plain link. |
| FR-INT-2 | Forward-to-inbox by email address and a Slack message shortcut. Both create Inbox items that link to the source. | R3 | Email is accepted only from an allow list of senders. Slack uses an app installed in your own workspace. |
| FR-INT-3 | Personal access tokens, a REST API and webhooks for your own automations. | R3 | Tokens can be scoped and revoked. Calls are rate-limited and logged. |

### AI in every module (FR-AI)

AI is built into every module, runs only on your own key (BR-10), and proposes before it changes anything (BR-6). The first table is the shared AI layer. The second lists what AI does in each module; each action ships with its module.

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-AI-1 | Key setup under Settings, AI: add a key for an OpenAI-compatible endpoint (base URL, model, key) or for Anthropic, with an optional backup provider and a "Test connection" button. | R1 | The key is write-only: after saving, only its last four characters are shown. It is stored in Supabase Vault and used only by the AI function. Removing it stops all AI calls at once. Setup asks for the password again (FR-AUT-5). |
| FR-AI-2 | No key, no AI. Every module works fully without a key; AI buttons stay visible and open key setup. | R1 | With no key stored, no request goes to any AI endpoint, proven by an automated test. |
| FR-AI-3 | Command bar (Ctrl or Cmd K): type a request in English, Hindi or Hinglish to find, create, move, plan or report, and get an answer or a proposed change set. | R1 | "Move all P1 Payments tasks to Sprint 12" lists the exact tasks and fields, applies on one confirm and is undone in one step. Answers link to the items used. |
| FR-AI-4 | Change sets: every AI change is a reviewable list of proposed edits with a reason, accepted item by item or all at once. | R1 | Nothing is written before Apply. History marks the changes as made by AI. Undo reverts the whole set together. |
| FR-AI-5 | Evidence: tasks, commitments and decisions extracted from text show the exact quote they came from. | R1 | A proposal whose quote is not found verbatim in the source is dropped. |
| FR-AI-6 | Context control: a preview of exactly what will be sent, redaction of phone numbers and email addresses by default, and a "never send to AI" switch per space. | R1 | Spaces with the switch on are left out of every call. The preview matches what is sent. |
| FR-AI-7 | Call log and usage: the last 100 calls with text sent, raw reply, model and tokens; daily token use with an estimated cost; a daily cap; clear log. | R1 | At the cap, AI calls stop with a message and resume the next day. Clearing the log deletes it. |
| FR-AI-8 | Editable prompts for each AI action, with a reset and a note on what breaks if they are changed carelessly. | R2 | An edited prompt takes effect on the next call. Reset restores the shipped text. |
| FR-AI-9 | Background AI: triage of new Inbox items and a daily scan for at-risk commitments, off by default. | R2 | Shows how many calls ran and what they cost. Stops at the daily cap. |

| Module | What AI does there |
| --- | --- |
| Authentication and settings | Checks the setup and says what is missing: no key, no TaskMind link, no two-factor. |
| TaskMind sync | Suggests a space or project for each unfiled TaskMind task, and flags likely duplicates between the two apps. |
| Spaces | Drafts a project goal and a first structure (epics, deliverables, milestones) from a paragraph, and suggests a methodology. |
| Capture and Inbox | Splits pasted text into items in English, Hindi or Hinglish, proposes space, priority, due date and person for each, and flags duplicates. |
| Tasks | Breaks a task into sub-tasks, rewrites a vague title, suggests an estimate and a priority, and finds related tasks. |
| Methodologies | Refines the backlog (splits large stories, writes acceptance criteria, estimates), proposes a sprint that fits capacity, writes the stand-up digest and the retrospective summary, and flags ageing work. |
| Drag and drop | Suggests where a dragged item belongs (a space, sprint or column) and highlights it as a drop target. |
| Commitments | Finds promises in pasted notes and messages with their quotes, spots ones likely to slip, and drafts the nudge. |
| Deliverables | Drafts acceptance criteria and a checklist, and checks whether the linked tasks cover the criteria. |
| Priorities and Today | Plans the day or week around meetings and deadlines, explains each choice, and rebalances an overloaded day. |
| Portfolio and projects | Explains why a project is Amber or Red and lists what needs attention across all projects. |
| People | Summarises the relationship and prepares a brief before a meeting. |
| Risks and decisions | Proposes risks from project data and drafts decision records from notes. |
| Meetings | Summarises notes, extracts actions, commitments and decisions, and drafts an agenda from open items. |
| Planning and reviews | Runs the weekly review as a conversation: surfaces stale items and proposes closes or new dates. |
| Reports | Writes the narrative, answers questions such as "what did I complete in March?" with citations, and explains changes between periods. |
| Reminders and digests | Writes the morning brief so the three things that matter come first. |
| Search | Answers natural-language searches such as "things waiting on finance since October". |
| Data and history | Explains a change from an item's history, for example "why did this move?". |
| Other integrations | Summarises the status of a linked Jira, Linear or GitHub item in one sentence. |

### Data, history and settings (FR-DAT)

| ID | Requirement | Rel. | Acceptance criteria |
| --- | --- | --- | --- |
| FR-DAT-1 | Undo for destructive actions, and a Trash that keeps deleted items for 30 days (BR-7). | R1 | Undo is offered for 10 seconds. Restoring from Trash brings back links and history. |
| FR-DAT-2 | Item history: creation, field changes, status changes and reschedules, with who or what made each (you, import, rule, AI). | R1 | History shows old and new values and is read-only. |
| FR-DAT-3 | Export: the full workspace as JSON, any list as CSV, a project or report as markdown. | R1 | A full export imports into an empty workspace with no loss of links or history. |
| FR-DAT-4 | Settings: time zone (default Asia/Kolkata), week start, working hours, quiet hours, priority definitions, Focus size and theme. | R1 | Changes apply immediately without a reload. |
| FR-DAT-5 | Attachments up to 25 MB per file on any item. | R2 | Stored privately, shown with name and size, and included in a full export. |

## System requirements (SRS)

PM Workspace is a Next.js web app, installable as a progressive web app, over a Supabase Postgres database with row-level security. Every row is owned by a user id from day one, so read-only sharing can be added later without a rewrite. It runs in TaskMind's Supabase project and signs in as the same account, so the two apps meet in one task table.

### Architecture

The browser talks to Supabase directly for data and sign-in. Small server-side functions handle anything that needs a secret or a schedule: calendar sync, digests, imports and AI calls. Sync with TaskMind needs no function: it runs inside the database as triggers.

The web app and TaskMind share one account and one task table:

```mermaid
flowchart LR
  subgraph Clients
    PWA[PM web app - Next.js PWA on Vercel]
    TM[TaskMind Android app]
  end
  subgraph Supabase["Supabase project (shared with TaskMind)"]
    AUTH[Auth - one account]
    DB[(Postgres + RLS<br/>pm_* tables + public.tasks)]
    TRG[[Sync triggers<br/>pm_task <-> public.tasks]]
    EF[Edge Functions<br/>ai, digests, reminders]
    VAULT[(Vault - AI key)]
  end
  LLM[AI provider - your key]
  PWA --> AUTH
  PWA --> DB
  PWA --> EF
  TM --> AUTH
  TM --> DB
  DB --- TRG
  EF --> VAULT
  EF --> LLM
```

Edge Functions are the only part that holds secrets or contacts outside services. The browser never sees the service key or the AI key.

### Technology choices

| Layer | Choice | Reason |
| --- | --- | --- |
| Web app | Next.js 15 (App Router), React 19, TypeScript in strict mode | Same stack as TaskMind's web page; one language end to end |
| UI | Tailwind CSS, shadcn/ui components, dnd-kit for drag and drop (pointer, touch, keyboard), Recharts for charts, react-pdf for PDF export | Fast to build, accessible building blocks |
| Data access | Supabase JS client with TanStack Query and optimistic updates | Instant feel, simple caching |
| Database | Supabase Postgres, in TaskMind's project, with versioned SQL migrations (Supabase CLI) | TaskMind applied hand-run schema\_v2 to v6 files in the SQL editor; migrations run by CI are safer |
| Sign-in | Supabase Auth, email and password on the account TaskMind uses, optional TOTP | One account for both apps; Supabase handles hashing and resets |
| Live refresh | Supabase Realtime | Laptop and phone stay in step |
| Server logic | Supabase Edge Functions plus pg\_cron schedules | Keeps the AI key and other secrets off the client; runs digests, reminders and the AI function |
| Files | Supabase Storage, private buckets | Attachments and exports |
| Offline | Service worker (Serwist) caching the app shell and recent data; queued writes in R2 | Usable on a weak phone connection |
| Hosting | Vercel for the web app; Supabase project in the Mumbai region (ap-south-1) | Low cost, data stays in India |
| Email and push | Resend for email, Web Push with VAPID keys | Small, free tiers at this volume |
| Quality | Vitest, Playwright, ESLint, GitHub Actions with a preview deploy per pull request | Same CI home as TaskMind |
| Monitoring | Sentry free tier and a run record for every scheduled function | Failures are seen early |

### Data model

Every table also carries id (uuid), owner (default auth.uid(), the column name TaskMind uses), created\_at, updated\_at, deleted\_at for soft delete, and row\_version for conflict checks. The columns below are the ones that matter for behaviour.

| Entity | Key fields | Links |
| --- | --- | --- |
| space | name, kind (project or personal), methodology, status, health, goal, start\_date, target\_date, rank, colour, tm\_sync (on or off), never\_send\_ai, archived\_at | Parent of every item below |
| task | title, notes, item\_type, status\_id, priority, due\_at, start\_at, estimate\_min, story\_points, rank, recurrence\_rule, chase\_on, assignee\_person\_id | space; optional deliverable, sprint and workflow\_status; parent\_task\_id for sub-tasks and epics |
| commitment | direction (owe or owed), person\_id, what, due\_at, status, priority, slip\_count, source\_type, source\_quote, source\_ref | space; tasks and deliverables through link |
| commitment\_change | commitment\_id, old\_due, new\_due, reason, requested\_by | One row per renegotiation |
| deliverable | name, type, status, due\_at, owner\_person\_id, acceptance, version, progress\_override, delivered\_at, accepted\_at | space; tasks point to it |
| deliverable\_reviewer | deliverable\_id, person\_id, state, decided\_at | One row per reviewer |
| person | name, organisation, role, importance, notes | Referenced by tasks, commitments, deliverables, notes |
| project\_person | space\_id, person\_id, stakeholder role, cadence\_days, last\_contact\_at | Stakeholder list per project |
| raid\_item | space\_id, kind (risk, issue, assumption), title, likelihood, impact, severity, owner, status, review\_on, mitigation | May link to tasks it blocks |
| decision | space\_id, title, context, options, decider, decided\_on, status, needed\_by | space |
| note | space\_id, kind (meeting or general), title, body, held\_at, calendar\_event\_id | Attendees through note\_person |
| status\_update | space\_id, week\_of, health, summary, next\_steps, blockers, asks | space |
| inbox\_item | text, source (quick, share, email, import, taskmind), source\_ref, captured\_at | Becomes a task, commitment or note on triage |
| review | kind (daily or weekly), period\_start, completed\_at, notes | One per completed review |
| link | from\_type, from\_id, to\_type, to\_id, kind (blocks or relates) | Dependencies between any two items |
| tag, item\_tag | name; item\_type, item\_id, tag\_id | Many-to-many tagging |
| saved\_view | name, entity, filter (json), sort (json), pinned | Sidebar entries |
| activity | entity\_type, entity\_id, actor (user, import, rule, ai), field, old\_value, new\_value, at | Read-only item history |
| reminder | entity\_type, entity\_id, fire\_at, channel, sent\_at, snoozed\_until | Read by the minute scheduler |
| attachment | entity\_type, entity\_id, storage\_path, name, size\_bytes | Private storage |
| external\_ref | entity\_type, entity\_id, system, external\_id | Unique per owner, system and external\_id; makes imports idempotent |
| ai\_call\_log | feature, text\_sent, raw\_reply, tokens, at | Shown in Settings |
| profile | time\_zone, week\_start, working\_hours, quiet\_hours, focus\_size, priority\_labels, theme | One row per user |

Added for methodologies, sync, AI and reports:

| Entity | Key fields | Links |
| --- | --- | --- |
| workflow\_status | space\_id, name, category (todo, doing, waiting, done, dropped), position, wip\_limit | Board columns; the category drives sync and reports |
| sprint | space\_id, name, goal, start\_on, end\_on, capacity\_points, status (planned, active, closed), committed\_points, completed\_points | Tasks point to it |
| sprint\_snapshot | sprint\_id, day, remaining\_points, done\_points | Written daily for burndown |
| phase | space\_id, name, position, entry\_criteria, exit\_criteria (json), gate\_state, override\_note | Waterfall projects |
| tm\_link | pm\_task\_id, tm\_task\_id, last\_pm\_edit\_at, last\_tm\_updated\_at, state (linked, paused, unlinked) | One per mirrored task; unique on both ids |
| tm\_mapping | kind (matter or area), tm\_value, space\_id | Confirmed once on the mapping screen |
| sync\_log | at, direction, entity, tm\_task\_id, outcome, lost\_value, seen | Conflicts and errors |
| ai\_provider | kind (openai\_compatible or anthropic), base\_url, model, vault\_secret\_id, key\_last4, is\_backup | One primary and one optional backup row |
| ai\_setting | feature, enabled, prompt\_override, daily\_cap\_tokens | One per AI action |
| changeset | source (command bar or module action), created\_at, applied\_at, undone\_at, ops (json) | Groups AI changes for one-step undo |
| report\_template | name, scope (json), sections (json), relative\_period | Saved reports |

### Scoring rules

Suggestions on Today are the five highest scores among open items not already on Focus. The reason line names the two signals that contributed most. These are the starting weights; release 2 makes them editable (FR-PRI-4).

| Signal | Points |
| --- | --- |
| Overdue | +40, plus 2 for each day late, up to +20 more |
| Due today | +30 |
| Due within 3 days | +15 |
| Priority P0, P1, P2, P3 | +30, +20, +8, 0 |
| In a project ranked in the top three | +10 |
| Blocks another open item | +10 |
| Commitment slipped two or more times | +10 |
| Counterparty marked Key | +5 |
| Untouched for 21 days with no due date | -15 |

### Behaviour rules

- **Dates.** Phrases are parsed in the user's time zone: English (tomorrow, fri, next monday, in 3 days) and Hinglish (aaj, kal, parso). A preview always shows the parsed date before saving.
- **Recurrence.** Stored as a rule string. A database function creates the next occurrence when one is completed, and is safe to run twice.
- **Slip count.** Increases by one on every due-date change to a commitment. Tasks do not count slips; they keep a reschedule history.
- **Suggested project health.** Red if a deliverable is more than 7 days overdue or an open risk scores 9. Amber if any deliverable is overdue, an open risk scores 6 or more, or a commitment has slipped twice. Otherwise Green. Your own rating is never overwritten.
- **Conflicts.** Each update sends the row\_version it was based on. A mismatch shows "changed elsewhere" with a reload, and never overwrites silently.
- **Deletion.** Soft delete, then a nightly job purges rows deleted more than 30 days ago.
- **Reminders.** A scheduler runs every minute, takes due reminders with a row lock so none fires twice, sends them, and records sent\_at.
- **One door per item.** As in TaskMind, where one function is the only code that may create a task and a test fails the build if a second path appears, each item type here is created by one database function, and a test scans the source for direct inserts. This app never inserts into TaskMind's tasks table; new tasks go through its web\_new\_tasks queue.

### Two-way sync with TaskMind

Sync runs inside Postgres as triggers over two tables, TaskMind's tasks and this app's tasks, so it works with the browser closed. It follows the contract TaskMind already has: the phone creates tasks, the browser only edits them and stamps web\_updated\_at, and the later edit wins.

**What TaskMind does today**, from its sync code and web schema:

- The phone is where a task really lives. It pushes tasks to Supabase and pulls browser edits, pulling first and then pushing.
- Browser edits go to the same row with web\_updated\_at set. The phone applies them through its repository, so a recurring task completed in a browser still creates its next occurrence.
- Tasks typed in a browser go to the web\_new\_tasks table. The phone creates them through its intake funnel, under a new id.
- When both sides edit one task, the later edit wins, with no merge. The phone's background sync runs at least hourly.

**How this app uses that contract**

| Flow | Mechanism | Result |
| --- | --- | --- |
| TaskMind to this app | An after-insert-or-update trigger on tasks maps the row onto the linked task here, or creates an Inbox item and a link for an unknown task. It skips the write when the task here was edited after the row's updated\_at. | Appears within seconds of the phone's push; the browser refreshes through Realtime. |
| This app to TaskMind | An after-update trigger on this app's tasks writes the mapped fields to the linked TaskMind row and sets web\_updated\_at to now(), exactly as TaskMind's own web page does. | The phone applies it at its next sync, through its normal repository calls. |
| New task here | The trigger inserts into web\_new\_tasks with this app's task id. The phone creates the task and writes that id back to tasks.web\_origin\_id (see the changes below); the trigger then creates the link. | One task on each side, linked. |
| Loop prevention | Each trigger sets a transaction-local flag and the other trigger exits when it sees it. A write that changes nothing is skipped. | A mirrored change is never mirrored back. |

**How status maps**

| Category here | Written to TaskMind | Read back from TaskMind |
| --- | --- | --- |
| To do, Doing | ACTIVE, no waiting-on tag | ACTIVE keeps the status here if it is To do or Doing, otherwise moves it to To do |
| Waiting | ACTIVE with the waiting-on tag | ACTIVE with waiting-on becomes Waiting |
| Done | COMPLETED | COMPLETED becomes Done |
| Dropped | ARCHIVED | ARCHIVED becomes Dropped |
| Trash | DELETED | DELETED moves the task to Trash |

Finer statuses such as In review exist only here; TaskMind sees ACTIVE.

**Conflict rule.** Each link records last\_pm\_edit\_at and last\_tm\_updated\_at. An inbound change applies only if the TaskMind row's updated\_at is later than last\_pm\_edit\_at. An outbound change always stamps web\_updated\_at, and the phone compares it with its own updatedAt as it does now. The value that loses is written to the sync log with its time. As in TaskMind there is no merge, so editing one task on both sides within one sync window still loses one edit, but here the loss is recorded.

**Changes needed in the tm2 repository.** They are small and additive, and must ship before tasks created here can be linked:

1. schema\_v7.sql adds a nullable tasks.web\_origin\_id column.
2. The Android app sets web\_origin\_id to the web\_new\_tasks id when it creates a task from the queue and includes it in its push. That is a new nullable field on the task, a Room migration and one extra column in the push.
3. Optional: let the browser set matter\_id through the same web-edit path, so moving a task between projects here files it under a matter in TaskMind. Without this, matters are mapped read-only.

**Safety.**

- Tables here are prefixed pm\_ (pm\_task, pm\_space and so on) so they never collide with TaskMind's tasks, matters and review\_items. Entity names in this document drop the prefix.
- This app changes only the TaskMind columns that TaskMind's own web page already writes.
- The pause switch (FR-SYN-8) turns both triggers off through a settings row.
- When TaskMind erases its data, the delete is not mirrored; links become Unlinked (FR-SYN-10).

### AI layer

All AI goes through one Edge Function, ai, that holds your key. Nothing else in the system can reach a provider.

- **Key storage.** The key is saved once through a write-only endpoint into Supabase Vault. The browser can read back only the last four characters. Every call runs browser, then the ai function with your session, then the provider.
- **Providers.** Two adapters: OpenAI-compatible chat completions (OpenAI, Groq, OpenRouter and similar, as in TaskMind) and Anthropic messages. An optional backup provider is tried when the first fails with a rate limit, a bad key or a server error, as TaskMind does. Plain instruction-following models are expected; Settings warns when a model name looks like a router.
- **One call.** The function checks the session, loads the action's prompt and context builder, drops items from never-send spaces, redacts phone numbers and email addresses, calls the provider, checks the reply against the action's JSON schema, verifies every quote against the source text, and returns a change set. It writes nothing to the data tables.
- **Applying.** The browser sends the accepted operations to one database function, apply\_changeset. It runs in one transaction, marks each change as made by AI with the changeset id, and records the set for one-step undo.
- **AI in every module.** Each module registers its AI actions in one registry (prompt, context, output schema). A test fails the build if a module in the module list has no registered action, which keeps "AI in every module" true as modules are added.
- **Log and cost.** Each call is written to the call log (text sent, raw reply, model, tokens) unless you switch logging off. A daily token cap is checked before each call.
- **What Settings says about privacy.** Text you choose goes from your browser through a Supabase function to your own provider and nowhere else. Free provider tiers may train on what you send, so check their terms.
- **Never allowed.** The key in a Vercel environment variable, in browser storage, in a URL, or in a log line.

### Methodology rules

- **Status categories.** The first move into Doing stamps started\_at, and the move into Done stamps done\_at. Cycle time is done\_at minus started\_at; lead time is done\_at minus created\_at.
- **Ordering.** Rank is a fractional-index string between its neighbours, so a drag changes one row.
- **Moves.** A drag calls one database function, move\_item(item, status, before, after, sprint), which updates status, rank and sprint together, writes history and fires the TaskMind trigger once.
- **Sprints.** Default capacity is the average completed points of the last three closed sprints. A partial unique index allows one active sprint per project. Closing writes committed and completed points and moves unfinished items as you chose.
- **Burndown.** A nightly job writes sprint\_snapshot rows; today's point is computed live.
- **WIP limits.** They warn and never block.
- **Gates.** A waterfall gate cannot be marked Passed with unchecked mandatory criteria unless an override note is stored.

### Deployment

Deployment follows TaskMind's own setup. Supabase holds the database, sign-in and functions, and Vercel serves the Next.js app, because Supabase does not host Next.js. The repository carries a SETUP.md with these steps:

1. Use TaskMind's Supabase project (Mumbai, ap-south-1), or create one.
2. Apply the migrations in supabase/migrations with the Supabase CLI. They are written to be safe to run twice, as TaskMind's are. Apply tm2's schema\_v7.sql first if tasks created here should reach TaskMind.
3. Keep the existing login and turn sign-ups off in Authentication settings. If no account exists, create one in the dashboard with Auto Confirm on.
4. Deploy the Edge Functions (ai, reminders, digests, calendar) with the Supabase CLI and set their secrets there. Supabase injects the service-role key into functions; it is never copied anywhere else.
5. Import the pm repository in Vercel and set NEXT\_PUBLIC\_SUPABASE\_URL and NEXT\_PUBLIC\_SUPABASE\_ANON\_KEY for Production, Preview and Development.
6. Open the URL and sign in. In Settings, Sync, confirm the matter and area mapping. In Settings, AI, add your key.

Three rules keep it safe and simple:

- A page that finds a setting missing says which one on screen instead of failing the build, as TaskMind's page does.
- The anon key is public by design and row-level security protects the data. The service-role key is never used in the browser or in Vercel.
- CI runs typecheck, lint, tests and a migration dry run on every pull request. Merging to main deploys the web app and, optionally, the functions.

The app is installable through a web manifest, a service worker and icons, with Add to Home screen on Android Chrome.

### Non-functional requirements

| ID | Category | Requirement |
| --- | --- | --- |
| NFR-PERF-1 | Performance | Local actions (tick, edit, drag) update the screen within 100 ms using optimistic updates. The server confirms within 500 ms at p95. |
| NFR-PERF-2 | Performance | Today and the portfolio render within 1.5 s at p75 on a mid-range phone over 4G, with 10,000 tasks and 500 commitments stored. |
| NFR-PERF-3 | Performance | Search answers within 300 ms at p95 across 50,000 items, using Postgres full-text search plus a trigram index for Devanagari and partial matches. |
| NFR-SCL-1 | Scale | One user with up to 50,000 tasks, 5,000 commitments, 100 projects and ten years of history, without redesign. |
| NFR-AVL-1 | Availability | 99.5% a month for the app and database, within the limits of the hosting providers. |
| NFR-REL-1 | Backup | Automatic daily database backup, with a restore tested before release 2. Recovery point 24 hours, recovery time 4 hours. Full JSON export at any time. |
| NFR-REL-2 | Integrity | Updates check row\_version. Imports and scheduled jobs are idempotent. |
| NFR-SEC-1 | Security | Row-level security on every table (owner equals the signed-in user). The service-role key lives only in Edge Functions. No table is readable without a session. |
| NFR-SEC-2 | Security | HTTPS only with HSTS, a strict Content-Security-Policy, secrets in environment variables or Supabase Vault, dependency alerts on, and an OWASP Top 10 review before release 1 ships. |
| NFR-SEC-3 | Security | Optional TOTP two-factor sign-in. Sessions expire after 30 days idle. API tokens (R3) are stored hashed. |
| NFR-PRV-1 | Privacy | No third-party analytics or ad trackers. AI and email features send only the content you chose, with phone numbers and email addresses redacted by default, and every outbound AI call is logged where you can read it. |
| NFR-PRV-2 | Privacy | Names and notes about other people are their personal data. Store only what you enter, allow a person to be deleted or anonymised, and follow data-minimisation principles under India's DPDP Act. No legal review has been done. |
| NFR-USE-1 | Usability | Keyboard-first: quick-add, Ctrl or Cmd K, navigation and triage without a mouse. Capturing one task takes under 10 seconds. |
| NFR-USE-2 | Usability | Responsive from 360 px wide to desktop, installable from Android Chrome, light and dark themes following the system. |
| NFR-ACC-1 | Accessibility | WCAG 2.1 AA: 4.5:1 text contrast, visible focus, screen-reader labels, usable at 200% zoom. |
| NFR-I18N-1 | Localisation | UTF-8 throughout. Devanagari and Latin render and search correctly in titles, notes, exports and notifications. Dates default to IST, with a 12 or 24 hour clock. |
| NFR-CMP-1 | Compatibility | The latest two versions of Chrome, Edge, Firefox and Safari; the installed app on Android Chrome; iOS Safari on a best-effort basis. |
| NFR-MNT-1 | Maintainability | Strict TypeScript, SQL migrations in version control, short architecture decision records, and at least 80% test coverage on scoring, recurrence, date parsing and slip logic. |
| NFR-OBS-1 | Observability | Errors go to Sentry. Every scheduled function writes a run record (start, end, rows, error) visible in Settings. |
| NFR-CST-1 | Cost | Infrastructure under USD 30 a month before AI usage, with a usage counter shown when AI is on. |
| NFR-SYN-1 | Sync | No duplicated or lost task across 1,000 randomised sequences of phone edits, web edits and syncs, run in CI. TaskMind changes reach this app within 5 seconds of the phone's push. Changes made here are stamped for TaskMind within 1 second and applied by the phone at its next sync. |
| NFR-DEP-1 | Deployment | From TaskMind's existing Supabase project, or an empty one, to a signed-in app within 30 minutes by following SETUP.md. A missing setting is shown on screen, never as a failed build. |
| NFR-AI-1 | AI | A change set returns within 20 seconds at p95 for up to 200 items of context. The key never appears in the browser, logs, URLs or error reports. |
| NFR-DND-1 | Drag and drop | Dragging holds 60 frames a second with 500 cards on a board, using virtualised lists. A drop is confirmed on screen within 100 ms. |
| NFR-RPT-1 | Reporting | Building and exporting a report over 10,000 tasks takes under 10 seconds in the browser. |

### External interfaces

| Interface | Direction | Mechanism and scope |
| --- | --- | --- |
| TaskMind | Both ways | The same Supabase project and account. Database triggers mirror tasks both ways; edits to TaskMind rows carry its web-edit marker (web\_updated\_at) and new tasks go through its web\_new\_tasks queue. Release 1. |
| Google Calendar | Read | OAuth with a read-only scope, incremental sync in an Edge Function. Release 2. Outlook through Microsoft Graph only if needed later. |
| AI provider | Out | Any OpenAI-compatible HTTPS endpoint, or Anthropic, with your own key held in Supabase Vault and used only by the AI Edge Function. Release 1. |
| Email | Out and in | Resend for digests. Forward-to-inbox through the provider's inbound webhook, with a sender allow list. |
| Web Push | Out | Standard Web Push with VAPID keys, one subscription per installed device. |
| Slack | In | A message shortcut in an app installed in your own workspace. Release 3. |
| Jira, Linear, GitHub, Google Docs | Out (fetch) | Title and status lookup for pasted links, through an Edge Function; optional read-only tokens. Release 3. |
| Public API | In | REST over PostgREST views with scoped personal access tokens, plus webhooks. Release 3. |

### Testing and acceptance

- Every functional requirement has at least one automated test that names its ID: unit tests for rules, Playwright for flows.
- A requirement is done when its acceptance criterion passes in CI and has been seen working on a preview deploy.
- A release ships only when these hold: no open P0 bug; the export-then-import round trip passes; tests prove that a second test user cannot read or write the first user's rows; accessibility checks pass on the main screens; and the sync suite passes against TaskMind's current schema, so its phone app and web page keep working.

## Phasing and open questions

Build a short foundation step and then three releases, and stop at each gate to use the app for real before starting the next. Release 1 is large because it carries your main asks (sign-in, TaskMind sync, boards, AI on your key, reports), so it is built in five slices, each usable on its own: tasks, boards and drag and drop first; then TaskMind two-way sync; then commitments, deliverables and Today; then the AI layer; then reports and exports.

Release 1 is the version you run your day on; every step ends at a gate:

```mermaid
flowchart LR
  F[Foundation<br/>auth, schema, shell] --> G0{Gate}
  G0 --> R1[Release 1<br/>1 tasks + boards + DnD<br/>2 TaskMind sync<br/>3 commitments, deliverables, Today<br/>4 AI layer<br/>5 reports]
  R1 --> G1{Gate: run your day on it}
  G1 --> R2[Release 2<br/>metrics, waterfall, calendar, richer exports]
  R2 --> G2{Gate}
  G2 --> R3[Release 3<br/>integrations, further methods]
```

Gates test real use, not dates: none of them carries a calendar deadline, and each one needs your own judgement after living in the app.

### What each step adds

| Step | Theme | Requirements | Indicative effort |
| --- | --- | --- | --- |
| Foundation | Repository, CI, migrations, sign-in, security tests, empty app shell, and a spike that syncs one task both ways with TaskMind | None | About 2 weeks |
| R1 Core | Authentication, TaskMind two-way sync, spaces, capture, tasks, Scrum and Kanban boards with drag and drop, commitments, deliverables, Today, portfolio, risks and decisions, AI layer on your key, report builder with PDF, Markdown and CSV, export and undo | 85 | About 12 weeks |
| R2 Plan and report | Sprint and flow metrics, waterfall timelines, ceremonies, calendar, saved reports, DOCX and XLSX, digests, dependencies | 34 | About 8 weeks |
| R3 Connect and assist | Email and Slack capture, link previews, public API, scheduled report drafts, Shape Up and OKR templates | 5 | About 3 weeks |

Effort figures are rough guesses for one person and should be re-estimated when the foundation step ends.

### Decisions needed from you

The plan proceeds on the defaults shown. Tick a box once you have decided, and say if you chose differently.

- [ ] **Source of truth with TaskMind.** When both sides change the same task, the later edit wins in both directions and the lost value is logged, as in TaskMind today. Is that acceptable?
- [ ] **Supabase project.** TaskMind's existing project (now the default, because sync works on its tables) or a separate one bridged with TaskMind credentials, which adds a sync service?
- [ ] **Changes in tm2.** May a small additive change be made there (a web\_origin\_id column and an Android release that fills it) so tasks created here can be linked?
- [ ] **Calendar.** Google first (the default), Outlook, or both?
- [ ] **Sharing.** Will anyone else ever need a login, even read-only? Yes adds a membership table in release 3.
- [ ] **Sharing reports.** Are PDF, Markdown and CSV enough (the default), or do you also need a shareable link or scheduled email?
- [ ] **Engineering tools.** Are links to Jira, Linear or GitHub enough (the default), or should their status be mirrored?
- [ ] **Priority scale.** Are P0 to P3 with the starting definitions the way you think about priority?
- [ ] **Methodologies.** Scrum, Kanban, Scrumban and waterfall come in release 1 and 2, Shape Up and OKRs in release 3. Do you follow any other method?
- [ ] **AI providers.** Which will you use? The plan supports OpenAI-compatible endpoints (OpenAI, Groq, OpenRouter) and Anthropic.
- [ ] **Repository.** Shall these three documents be committed to the pm repo under docs/ as the baseline?

### Sources

TaskMind facts come from the tm2 repository at commit 35ee5d8: README.md, SETUP.md, taskmind-build-spec-v2.md (sections 6, 16 and 24), docs/USER\_MANUAL.md, supabase/schema.sql to schema\_v6.sql, web/lib/types.ts, web/lib/mutations.ts and the Android sync code (SyncEngine and SyncPull). Targets, weights, effort figures and technology choices in this document are proposals, not measurements.
