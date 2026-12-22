# PM Workspace user manual

As of 22 December 2026 (Release 3, TaskMind 1.48). For the full two-app deployment reference, see [DEPLOY.md](../DEPLOY.md).

## How PM Workspace fits with TaskMind

PM Workspace is your personal project-management app. It keeps tasks, promises, deliverables and priorities for every project and your personal life in one place, and it stays in step with TaskMind on your phone.

```
 Phone (TaskMind 1.44) <-> TaskMind tables <-> TaskMind web page
                              ^ sync triggers (both directions)
                              v
                          PM tables  <-> PM Workspace (Vercel)
                              ^
                       Edge Functions <- email, Slack, your scripts
```

The phone and the TaskMind web page work on TaskMind's tables; PM works on its own, and database triggers copy changes between the two.

- **One database.** Both apps use the same Supabase project. PM's tables all start with `pm_`; TaskMind's tables are unchanged.
- **Two-way sync.** A task ticked off on the phone shows as done in PM, and one ticked off in PM shows as completed on the phone, within seconds. The later edit wins.
- **Web app you install.** PM runs in the browser and installs like an app on a laptop or phone. There is no store app.
- **AI on your own key.** Every module has AI actions. They run only when you ask, with your Anthropic or OpenAI-compatible key, and never change anything until you apply the suggestion.
- **Undo everything.** Every change, whether by you, AI, sync or the API, is recorded in its history and can be undone from the toast that follows it.

The manual follows the order you will use it in: deploy once, connect once, then daily use.

## Deploy

Deploying takes about 45 minutes, once, and happens entirely on three websites: supabase.com, github.com and vercel.com. You don't need a terminal or the Supabase CLI. You need accounts on all three, with Vercel signed in through GitHub, and access to the `tm2` and `pm` repositories.

### 1. Supabase project and TaskMind's tables

1. Use the Supabase project TaskMind already uses. If you have none, choose **New project** at supabase.com, in the region nearest you (Mumbai for India).
2. Run TaskMind's files from the `tm2` repository, in order: `supabase/schema.sql`, then `schema_v2.sql` to `schema_v7.sql`. Skip any you have run before; every file is safe to run twice. For each file, open it on github.com and press **Copy raw file** (the copy icon above the code). Then, in Supabase, open **SQL Editor → New query**, paste, and press **Run**. "Success. No rows returned" means it worked.
3. Under **Authentication → Users → Add user → Create new user**, create your login with **Auto Confirm User** ticked. Skip this if TaskMind already has your user; both apps and the phone share one login.
4. Copy four values into a note:

| Value | Where to find it |
| --- | --- |
| Project ID | **Project Settings → General**: 20 letters, like `abcdefghijklmnopqrst` |
| Project URL | **Project Settings → Data API**, or the **Connect** button: `https://<project-id>.supabase.co` |
| anon key | **Project Settings → API Keys**: the `anon` or publishable key |
| Access token | Your avatar → **Account preferences → Access Tokens → Generate new token**. Name it "GitHub deploy"; it is shown once. |

Never put the `service_role` key or the access token in Vercel, on the phone or in any browser code.

### 2. PM's tables and functions, from GitHub

The `pm` repository has a **Deploy to Supabase** button. It installs PM's tables and its seven server functions into your project.

1. On github.com, open the `pm` repository, then **Settings → Secrets and variables → Actions → New repository secret**. Add `SUPABASE_ACCESS_TOKEN` with the access token, and `SUPABASE_PROJECT_ID` with the Project ID. GitHub keeps them encrypted.
2. Open the **Actions** tab, choose **Deploy to Supabase**, then **Run workflow**. The first time, tick **Also make new web-push keys**. Press the green **Run workflow** button.
3. Wait about three minutes for the green tick, then open the run. Its summary shows your **web-push public key**; copy it for step 4.

A red cross means a step failed: open it to read why. Usually the token was mistyped or revoked; make a new one and update the secret. From now on the button runs by itself whenever a change to the database or functions lands on `main`, and pressing it again is always safe.

For email reminders and briefs (optional), open **Edge Functions → Secrets** in Supabase and add `RESEND_API_KEY` (your key from resend.com), `REMINDER_FROM` (for example `PM Workspace <reminders@your-domain>`) and `VAPID_SUBJECT` (`mailto:` and your email).

### 3. Scheduled jobs

These wake the functions on a timer.

1. In Supabase, copy the `service_role` key from **Project Settings → API Keys** (under **Legacy API keys** if there are two tabs). Press **Reveal** first.
2. Open **Integrations → Cron → Create job** three times, once per row below. Choose the type **Supabase Edge Function**, the method **POST** and the function. Under HTTP headers, add `Authorization` with the value `Bearer `, a space, then the key. The key then stays inside Supabase.

| Function | Schedule | What it does |
| --- | --- | --- |
| `reminders` | `* * * * *` (every minute) | Push and email reminders, briefs, scheduled report drafts, webhook deliveries |
| `calendar` | `*/5 * * * *` (every 5 minutes) | Reads the calendars you added |
| `ai-background` | `0 * * * *` (hourly) | Suggestions for the Inbox and promise scanning, only if you turned them on |

The database schedules its own jobs (reminders queue, sprint snapshots, trash, briefs, routines); you set nothing up for those.

### 4. Web app on Vercel

1. In Vercel, choose **Add New → Project** and import the `pm` repository. Keep the repository root and Next.js defaults.
2. Add these environment variables and tick Production, Preview and Development:

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | the web-push public key from step 2 (optional; without it, push is off) |

3. Press **Deploy**.
4. In Supabase, open **Authentication → URL Configuration**. Set **Site URL** to the PM app's URL, and add both apps' URLs and `https://<pm-app>/reset` under **Redirect URLs**.

The TaskMind web page is a separate Vercel project: import `tm2`, set **Root Directory** to `web`, and add the same first two variables.

### 5. Install it

Open the PM site in Chrome, Edge or Safari and choose **Install app**. On iPhone, use **Share → Add to Home Screen**; push notifications on iPhone work only from the installed app.

On a phone the layout changes to fit the narrow screen:
- The bar at the bottom holds Today, Inbox, Tasks and Menu, with the round **＋** in the middle for adding.
- A task's date, priority and phone mark sit under its title, so the title gets the full width.
- Tabs and the type filters scroll sideways.
- Portfolio shows one card per project.
- Selecting many tasks at once, ranking projects by drag and importing CSV are on wider screens only.

### Updating later

PM updates itself: when a change lands on `main`, Vercel rebuilds the site and **Deploy to Supabase** updates the tables and functions. A green tick on the repository's **Actions** tab means it is live. If a TaskMind release adds a `schema_v…sql` file, paste it into the SQL Editor as in step 1. A short gap between these steps does no harm.

## Connect

Connect the phone first, then map TaskMind into PM, then add your key and calendar. Sign in to PM with the same login the phone uses. The first sign-in creates your profile (set to India time, IST), default statuses, an Inbox, and a few starter areas under **Work** (Product & strategy, Team & people, Stakeholders) and **Personal** (Home, Money, Health, Family). Archive or rename any you do not want.

### The phone (TaskMind 1.48 or later)

1. On the phone, open the `tm2` repository on github.com, then **Releases**. Download `taskmind.apk` from the newest release (1.48.0 or later) and open it to install. Android asks once to allow installs from your browser.
2. Open **Settings → Web access**, paste the Project URL and the anon key, sign in, and tap **Connect**.
3. Tap **Sync now**. The phone sends every task, then pulls browser edits and tasks queued by PM.
4. Choose how often the phone checks on its own under **Also check every** (5, 10, 15, 30 minutes or 1 hour; 10 minutes is the default).

You do not have to wait for that timer. The phone syncs the moment you change a task, and picks up changes made in PM within seconds while it has a connection. It works on mobile data as well as Wi-Fi. There is also a **Sync now** button at the top of the Tasks screen. If the phone is slow on mobile data, check that Android Data Saver is off for TaskMind (Settings → Network → Data Saver → Unrestricted data). With 1.44 and later, a task created in PM is linked to its phone copy exactly, and refiling a task into a project mapped to a TaskMind matter moves it to that matter on the phone.

### TaskMind sync in PM

Open **Settings → TaskMind sync**.

1. Map each TaskMind matter, area or tag to a PM project, or mark it ignored. A matter mapped to a project works both ways: filing a task into that project in PM moves it to the matter on the phone.
2. Choose **Bring in all TaskMind tasks** once to backfill.
3. Decide on TaskMind's "maybe" items under **Inbox → To decide** when they appear.
4. Use **Pause sync** if you ever need the two apps to stop talking.

Press **Sync now** (here, or on the round chip at the top of every PM screen) whenever you want both sides reconciled at once. The chip reads **Phone in sync** or **N waiting for phone**, and shows when the phone last checked in. Pressing it compares every linked task, keeps the later edit, and queues any new PM task for the phone.

Check it works:

- Tick a task off on the phone. It shows as done in PM within seconds.
- Tick a task off in PM. It shows as completed on the phone within seconds.
- Change a due date in PM. The phone takes it within seconds, or press **Sync now**.
- Add a task in PM to a synced project. It shows as waiting under **Settings → TaskMind sync** until the phone makes it, then it is linked.

If both sides change the same task, the later edit wins and the lost value is kept in the task's history.

### AI key

Open **Settings → AI** and paste your Anthropic or OpenAI-compatible key (OpenAI, Groq, OpenRouter). It is stored in Supabase Vault and cannot be read back; saving asks for your password again if you signed in more than ten minutes ago. Press **Test**. You can also add a backup key, set a daily token cap, turn redaction on, and choose which actions are allowed.

### Calendar

Open **Settings → Calendar** and paste your calendar's secret ICS address. Outlook calls it **Publish a calendar**; Google calls it **Secret address in iCal format**. Meetings then appear on Today, the Calendar page and in meeting prep. The calendar is read only.

### Notifications and briefs

Open **Settings → Notifications** on each device to turn on push, set quiet hours, and choose morning, evening and weekly briefs. Nothing is pushed during quiet hours.

## Everyday use

PM keeps three things apart so the list in front of you is only what you have to act on:

| Screen | What is on it |
| --- | --- |
| **Today** and **Tasks** | Your real tasks, in order of what to do first. Today also shows what is waiting for a decision at the top, as on the phone. |
| **Inbox** | The same Inbox as on the phone. Decisions waiting for you: the "maybe" tasks your phone found in TaskMind, and things you captured. None of it is a task until you say so. |
| **Discarded** | Tasks you dropped, TaskMind maybes you turned down, captured notes you dismissed, and deleted items. Nothing is lost; each can be brought back. |

Tidying up never creates work. The badge on **Inbox** counts only decisions (a new task from the phone, a TaskMind maybe or a captured note), and is the same number Today and the Weekly review show. Tasks that merely have no project are listed under **Needs a home**, which is optional and not counted.

### Time zone

PM runs on **India time (IST, UTC+5:30)** unless you change it. The clock beside the search bar always shows the time in the zone PM is using, and every due time, reminder, brief and log stamp follows it. If your phone or laptop is set to a different zone, a bar says so and asks whether to **Keep IST** or **Use this device's zone**. Change it any time under **Settings → Profile → Time zone**; India is at the top of the list.

### Today

Today is laid out like **Today on the TaskMind phone app**, in the same order, and works from the same lists, so the two always agree:

1. **To decide:** one list of everything that needs a yes or no, the same as on the phone. First the new tasks your phone added: **Today** puts it on your day (on the phone too), **Later** sets it aside, **Keep** files it with no day, **Drop** deletes it. Then the ones it was not sure of, marked **Is this a task?**, with **Add to my tasks** and **Not a task**. The newest few are shown; **See all** opens the Inbox.
2. **Your day:** everything planned for today, whether you planned it here or on the phone. Drag to put it in order, tick to finish, ✕ to take it off today (it stays on your list). **Still open from earlier days** offers what you planned before and did not finish: **Today** for one, **All to today**, or **Unplan all**.
3. **Suggested:** what is overdue or due today and not planned yet (marked **Overdue** or **Due today**), then the best of the rest, each with its reason. **＋ Today** adds one; **Add all** adds them all.
4. **Waiting on:** tasks waiting on someone, and promises owed to you whose chase date has come.

Beside the list: today's meetings and free time (drag a task onto free time to block it) and promises you owe in the next two days. If the phone is not connected yet, a bar at the top says so and links to Settings.

**How "your day" syncs.** TaskMind plans a task for a day; PM reads the same plan. Planning a task here (Today, ＋ Today, dragging it into Your day, or ✨ Plan my day) puts it on the phone's day at the next sync, and ✕ takes it off both. **Settings → Profile → Day size** is how many tasks ✨ Plan my day picks; you can add more by hand.

### Capture and quick add

Press **q** (or **n**) anywhere, or the **+ Add** button, and type one line. If you have an AI key, PM then fills in the details you left out (see **Details filled in for you** below). Markers in the line fill in the details yourself:

| Marker | Example | Sets |
| --- | --- | --- |
| `#project` | `#payments` | The project or area |
| `@person` | `@asha` | The person |
| `!priority` | `!p1`, `!urgent`, `!low` | Priority P0 to P3 |
| Date words | `fri 5pm`, `15 dec`, `kal 5 baje`, `agle hafte` | Due date and time, in English, Hinglish or Hindi |
| `~estimate` | `~30m`, `~2h` | Time estimate |
| `*points` | `*3` | Story points |
| `I owe` / `waiting on:` at the start | `I owe Asha the deck fri` | Makes a promise instead of a task |

Example: `Send deck to @asha #payments !p1 fri 5pm ~30m`.

Other ways to capture something for review:

- **Brain dump** under **Inbox → Captured**: one item per line, or paste messy text and choose **✨ Split with AI**.
- **Share to PM** from your phone's share sheet (installed app).
- **Import CSV / JSON** on the **Inbox** page.
- Forwarded email, the Slack shortcut and the API (see Integrations).

### Your lists

Every task is in exactly one list, so a task never sits in two places:

| List | What is in it |
| --- | --- |
| **To decide** | New tasks TaskMind captured on your phone that you have not decided on yet. They are at the top of Today and in the Inbox, and are not in your day. |
| **Active** | What you are doing: planned, due, or simply open. |
| **Waiting** | Tasks that depend on someone else. |
| **Later** | Kept on purpose, not for now. A Later task comes back to Active when you plan it, focus it, or its due date arrives. |
| **Done** | Completed or dropped. |

On **Tasks**, the tabs **New from phone** (only when something is waiting) **/ Active / Waiting / Later / Done / Everything**, with counts, switch between them. The list is grouped by when things are due (overdue, today, next 7 days, later, no date); change it with **Group by**. A task on today’s plan says **☀ Today**, and a task from the phone shows **⇄ Phone**. To change several tasks together, press **Select**, tick them, and pick what to do. Open a task and use **List** under **Where it stands** to move it; a task waiting to be confirmed also shows a banner with **Today**, **Later** and **Keep**.

Deciding a task in PM is final on the phone too: once you choose Today, Later or Keep (or change its priority, date, project or when it is planned), PM tells the phone, so it leaves the phone's review list as well. Choosing Later on the phone shows up here as Later. Editing only the title, description or AI details does not count as a decision.

### Inbox

Open **Inbox** from the sidebar (or the bottom bar on a phone). It has three tabs:

- **To decide:** one list. First, tasks your phone made and you have not decided on: **Today** puts it on your day here and on the phone, **Later** keeps it for later, **Keep** accepts it as it is, **Drop** deletes it; **Keep all new** and **All for later** do all of these at once. Below them, marked **Is this a task?**, are items your phone was not sure about, with how sure it was and the words it came from: **Add to my tasks** puts it on your list at once (from version 20261221001200 of the database; the phone adds its own copy at its next sync and the two are linked, never duplicated); **Not a task** sends it to **Discarded**. A maybe someone already decided (on the phone, say) shows "already decided" and disappears.
- **Captured:** things you typed, forwarded, shared or dumped in. **Make a task** turns one into a task; **More** makes it a promise you owe or one owed to you, or splits it with AI; **Discard** sets it aside. **✨ Triage with AI** proposes a home for each; nothing moves until you apply.
- **Needs a home:** tasks that have no project or area yet. **Move to** files them. This is tidying, so it is never counted on the badge.

### Task types

Every task carries a type, worked out from its title and notes. You do not have to set anything:

| Type | Typical words |
| --- | --- |
| **Commitment** | "I promised", "I owe", "will send", "agreed to", "assured", Hinglish like "bola" or "bhej dunga" |
| **Deliverable** | BRD, PRD, spec, roadmap, deck, proposal, runbook, "prepare the report", "draft the plan" |
| **Follow-up** | "follow up", "chase", "ping", "check in with", "circle back", or any task waiting on a person |
| **Task** | Everything else (shown without a badge) |

The type shows as a coloured badge on every row (a plain task shows **☑ Task**). A ✨ on the badge means the AI set it from the task's details. To correct a type, open the task and use **Type** under **Where it stands**; **Automatic** hands control back. A type you set yourself is never changed again, by the rules or by the AI. The word rules work without a key and are the same for tasks that arrive from the phone; they also understand Hinglish ("bhej dunga", "se puchna") and more deliverables (RCA, one-pager, test plan, design doc, checklist).

### Headings

A heading should be short enough to scan. When you type or capture a long or chatty one ("Hi Rishabh, thanks for the update, can you please also send the revised quote to Priya by Friday"), PM keeps a clean heading ("Send the revised quote to Priya by Friday") and puts what was said in the description, so nothing is lost. The same rules run on the phone. On an existing task, open it and use **Tidier heading: … Use it** when PM suggests one.

### How a task row reads

Every list shows a task the same way:

- **Line 1:** the title.
- **Line 2:** the type, the project or area (a coloured dot, or **Unfiled**; hover for Work or Personal), a status when it adds something (**In progress**, **Waiting**), then one detail: why it matters, who you are waiting on, the first line of its description, or the words it came from.
- **Right side:** sub-task count, ↻ for repeats, ⛔ if blocked, ⇄ if synced with TaskMind, story points, the due date (or **No date**) and the priority.

Promises use the same shape: 🤝, **I owe** or **Owed to me**, the person, the project, then the date and priority.

### Details filled in for you

Tasks that arrive thin (a one-line quick add, or one from the phone with nothing but a title) are completed by the AI a few seconds later, when you have an AI key:

- It writes a short **Description**, sets the **Type**, suggests a **Priority**, **Project or area**, due date, estimate and tags, and names a person only when the words do.
- It only fills **blanks**. It never changes a title, a description you wrote, a type, priority, date, project or person you set. It never moves a task off P2 you set yourself or off a type you picked.
- Each batch is one change in history, so **Undo** reverses it, and the task shows "Details filled in by AI". Edit anything; it is yours.
- To do it on demand, open a task and press **✨ Fill in details** next to **Description**, or press **✨ Fill in details (N)** above the list on **All tasks** (up to eight at a time).
- To turn the automatic part off, clear **Fill in details on new tasks** in **Settings → AI → In the background**. The buttons keep working.

This is the one place PM applies AI changes without a checklist first; everything else with AI still asks you to accept.

On **All tasks**, the chips at the top (All, Tasks, Commitments, Deliverables, Follow-ups) filter by type, with counts, and **Work** / **Personal** filter by where the task lives. **More filters** has the rest.

### Working with a task

Click any task to open its drawer. From the top it shows the title, the words it came from (for a TaskMind task), the **Description**, then **Where it stands**: type, project or area (with a Work or Personal hint), priority, status, due date and who. Everything else is under **Planning, repeats, tags and more** (reminder, estimate, story points, **Structure** (epic, story, sub-task), sprint, deliverable, bet, key result, parent, waiting on and chase date, repeat rule, custom fields, time block, tags), followed by sub-tasks, links, attachments and history. Links in the notes show their title and status.

- Drag tasks between columns, lists, days, projects in the sidebar, and onto Your day on Today. Everything you can drag also works from the keyboard: focus a card, press **Space**, move with the arrow keys, press **Space** again.
- Recurring tasks make their next copy when you complete one.
- A task blocked by another shows the blocker; when the blocker is done you get an "unblocked" notice.

### Search, commands and undo

- **Ctrl K** (⌘K on Mac) or **/** opens the command bar: search everything, jump to any page, or type a request in plain words for AI.
- Every change shows a toast with **Undo**. A task's drawer lists its full history, and **✨ Why did this change?** explains it.
- Deleted items sit in **Discarded → Deleted** for 30 days.

## Projects and methods

Each project follows a method, and the method decides its workflow and tabs. **Areas** are simpler spaces with a board and a list, for ongoing responsibilities rather than something with an end. Every project or area belongs to **Work** or **Personal**, so your professional and private lives sit apart in the sidebar. Use **＋** beside **Work** or **Personal** to add one, or change it later in the space's settings (**Belongs to**).

### Create a project

Click **+** next to **Projects** in the sidebar. Give it a name, choose a method, and optionally start from a template: **Product launch** (PRD to launch review in about ten weeks), **Discovery** (four weeks of research ending in a decision) or **Monthly reporting**. A template adds deliverables, tasks and routines with dates counted from today. **✨ Draft goal and structure** proposes a goal and first tasks from a sentence.

In the project's **Settings** tab you can rename it, change its method, edit the workflow statuses and work-in-progress limits, add custom fields (text, number, date, select), set health and target date, mark it to never send to AI, or archive it.

### Methods

| Method | Tabs it adds | Use it when |
| --- | --- | --- |
| Scrum | Board, Backlog, Sprints, Timeline | You plan in fixed sprints with points |
| Scrumban | Board, Backlog, Sprints, Timeline | Sprints with WIP limits on the board |
| Kanban | Board, Timeline | Continuous flow, no sprints |
| Waterfall | Timeline (phases and gates), Board | Work runs in stages with sign-offs |
| Shape Up | Cycles, Board, Timeline | Six-week bets with a fixed end |
| Custom | Board, Backlog, Timeline | Your own workflow |

Every project also has Tasks, Matrix, OKRs, Deliverables, Commitments, RAID, Decisions, Updates, Notes, People, Metrics and Settings.

### Board and backlog

- **Board:** drag cards between status columns. A column over its WIP limit turns red.
- **Backlog:** drag to rank. **✨ Refine backlog** proposes splits, estimates and order.
- **Tasks:** the list view, with grouping, filters and your custom fields. The **Tasks** page in the sidebar does the same across all projects and saves filters as views.

### Sprints (Scrum and Scrumban)

1. In **Sprints**, create a sprint with dates, a goal and capacity in points.
2. Drag backlog items into it; the planning view shows load against capacity. **✨ Propose a sprint** fills it for you to review.
3. Start it. During the sprint, use **Burnup**, **Stand-up** (a daily digest of what moved and what is stuck) and **Review** notes.
4. Close it. The **Retro** board has Went well, To improve and Actions; each action becomes a task. Velocity is recorded for the next plan.

### Timeline and phases (Waterfall, and every project)

The **Timeline** shows tasks and deliverables as bars. Drag a bar to move it, drag its edge to resize, and drag from one bar to another to link them. In a waterfall project, phases have entry and exit criteria; once a phase gate is passed, its dates lock. A gate can be overridden with a note.

### Shape Up

Open the project's **Cycles** tab.

1. **New pitch:** write the problem, the solution, rabbit holes and no-gos, and set an appetite of 1 to 6 weeks.
2. **Plan the next cycle:** creates a six-week cycle and a two-week cool-down after it.
3. **Bet on…** a pitch to put it in the cycle. The cycle card shows the week, days left and whether the bets exceed its length.
4. Drag tasks onto a bet to make its scope. Move the bet's slider along the **hill chart**: the left half is figuring it out, the right half is making it happen.
5. **Start** the cycle. Its end date is now fixed.
6. **Close the cycle.** Bets not shipped go back to shaping with a note; nothing rolls over on its own.

### OKRs

Open **OKRs** in the sidebar (all objectives) or a project's **OKRs** tab (that project's).

1. **New objective:** a title, why it matters and a period (defaults to the current quarter).
2. Add key results. **Measured by tasks** counts done tasks out of the linked ones; drag tasks onto it from the list on the right, or pick it in a task's drawer. **Measured by a number** tracks from, now and target, and can go down as well as up.
3. Each objective shows progress and pace: **Ahead**, **On track**, **Behind** or **At risk**, compared with how much of the period has passed.
4. Close it at the end of the period and record a score.

### Project overview, matrix and metrics

- **Overview:** goal, health (with a suggested health and its reasons), upcoming dates, and the latest update.
- **Matrix:** drag tasks into urgent/important quadrants.
- **Updates:** write dated status updates; the latest shows on the Overview.
- **Metrics:** cycle time, throughput, velocity and burnup. Every number opens the tasks behind it.

## Promises, deliverables, risks, people and meetings

These are the things a PM tracks besides tasks. Each has its own page in the sidebar and a tab in every project.

### Commitments (promises)

A commitment is a promise with a person and a date: something **I owe** someone, or something **owed to me**.

- Add one with quick add (`I owe Asha the deck fri`), from **More** under **Inbox → Captured**, or on the **Commitments** page.
- Moving a date is a renegotiation: choose **Renegotiate date…** and give a reason. The old date, the reason and a slip count are kept.
- Close it as **Kept**, **Broken**, **Renegotiated** or **Cancelled**. Mark one **At risk** early.
- For promises owed to you, set a chase date. **✨ Draft a nudge** writes a polite follow-up for you to send.
- **✨ Find promises in text** pulls them out of pasted chat or meeting notes, each with its quote.

### Deliverables

A deliverable is something you hand over: a document, a release, a decision, a milestone.

1. Create it with a type, priority, start and due dates, an owner and acceptance criteria. **✨ Draft acceptance criteria** helps.
2. Link tasks to it; its progress comes from them.
3. Send it for review: add reviewers with a review-by date. Each reviewer is tracked as a promise owed to you.
4. Record each version with a note and link.
5. Move it through Not started, In progress, In review, Delivered, Accepted (or Rework, Dropped).

### RAID and decisions

- **Risks** have likelihood and impact (1 to 3 each; the score is their product), an owner, a mitigation and a review date. **✨ Propose risks** suggests likely ones.
- **Issues** are risks that happened, with a severity.
- **Assumptions** have a validate-by date and appear on Today when it comes.
- **Decisions** record what was decided, why, and who decided. **✨ Draft decision records** turns meeting text into them.

### People

Add the people you work with, their organisation, role and importance. A person's page shows tasks with them, their promise record for the last 90 days, the projects they are in and meetings together. **Prep sheet** and **✨ Brief me** prepare you before you meet them. In a project's **People** tab you set each person's role and how often, in days, you want to be in touch.

### Meetings and calendar

With a calendar connected (see Connect):

- **Calendar** shows a week or month of meetings and dated tasks; drag tasks onto days.
- Before a meeting, the **prep sheet** gathers open items with the attendees, promises both ways and recent decisions. **✨ Draft an agenda** proposes one.
- After it, **Notes** opens a meeting note linked to the event. **✨ Summarise and extract actions** turns the notes into tasks, promises and decisions for you to apply.
- Optional prompts remind you to prep before and to record "what was agreed?" after.

## Planning and review

Plan the week on Monday, rank projects when priorities shift, and run the weekly review on Friday.

### Portfolio

The **Portfolio** lists every project with health, target date, open work and the latest update. Drag rows to rank them; the top three active projects count most in Today's suggestions. **✨ What needs attention?** names the projects and items to look at first. **New project** starts one from here too.

### Week plan

The **Week plan** shows your available hours against what is planned, how much is over capacity, and how many tasks have no estimate (each counts as 30 minutes).

1. Under **Outcomes this week**, write one to three outcomes per project.
2. Drag tasks from **Not planned** onto a day.
3. Watch **Over capacity**; move or drop work until it is green.

Use the arrows to look at the next or previous week. Working hours and the start of your week are set in **Settings → Profile**.

### Priority matrix

Each project's **Matrix** tab sorts its tasks into four boxes: urgent and important (do first), important not urgent (plan time), urgent not important, and neither. Drag tasks between boxes. The weights that rank **Suggested** tasks on Today can be edited in Settings.

### Routines

A routine is a checklist that comes round on a rule, for example a monthly status pack: "Pull metrics", then "Send pack" two days later. Open **Routines**, set the rule (daily, weekly, monthly), the first date and the items with their offsets and priorities. When it comes round, the tasks appear on their own.

### Weekly review

The **Weekly review** takes about 15 minutes and goes step by step:

1. **Clear the Inbox.**
2. **Overdue:** reschedule, do or drop each.
3. **Gone quiet:** tasks untouched for three weeks.
4. **Waiting on others:** chase or close.
5. **Promises ahead:** what you owe and are owed next week.
6. **Project health:** confirm or change each project's health.
7. **Next week:** pick what matters.

**✨ Help with the weekly review** proposes the changes for you to apply.

## Reports

Any report for any period is built in the browser from **Reports**; nothing leaves the browser unless you ask AI for a narrative.

### Build a report

1. **What:** choose a scope: My tasks, one project, several projects, all projects, one space, one person or one sprint. Add a title if you like.
2. **When:** Today, This week, Last week, Last 7, 14 or 30 days, This or Last month, This or Last quarter, This year, or Custom dates.
3. **Sections:** tick any of Summary counts, Completed work, In progress, Upcoming (next 14 days), Overdue, Commitments, Deliverables and sign-offs, Sprint outcomes, Risks and issues, Decisions, Project updates, By space, Compared with the previous period, and Narrative (AI).
4. For a narrative, set the audience and tone (for example "my manager"), then write it or choose **✨ Write with AI**.
5. Export as **PDF**, **Word**, **Excel**, **Markdown** or **CSV**, or **Copy** or **Print** it.

**Templates ▾** loads the built-in Project status and My tasks reports. **Save as template** keeps your scope, sections and period for next time. **✨ Ask a question** answers questions about the period, such as "what slipped on Payments?"

### Compare periods and metrics

- **Compare periods:** a period against the one before it, or a sprint against the previous sprint. Each measure shows the change and opens its rows.
- **My metrics:** your own completion, on-time rate, promises kept and similar measures over 4, 12 or 52 weeks.

### Scheduled report drafts

1. Save a report as a template.
2. Open **Reports → Scheduled**. Under **Schedules**, choose **Edit** on the template.
3. Set how often (weekly on a day, monthly on a date from 1 to 28, or every weekday), the time, and the period it covers. Save.
4. When it is due, a notification links to the draft. The draft is built for its period, and a snapshot of it is kept.
5. Review it, export or copy it, and choose **Mark reviewed**.

A draft is never sent for you; you decide what goes out.

## AI on your own key

AI runs only when you press a **✨** button or turn on background suggestions, always with your own key, and it never changes anything until you apply its proposal.

### How an AI action works

1. Press a **✨** button, or the **✨** in the top bar for any action.
2. The panel shows what will be sent. **See exactly what is sent** opens the full request, with redactions applied.
3. The answer comes back as text to copy, an answer to read, or a list of proposed changes. Untick any change you do not want, then apply. The applied changes can be undone like any other.

### Where you find it

| Area | Actions |
| --- | --- |
| Today and planning | Plan my day, Write my morning brief, Help with the weekly review, What needs attention? |
| Inbox | Split text into items, Triage captured items |
| Tasks and backlog | Break into sub-tasks, Sharpen title, estimate and priority, Refine backlog, Propose a sprint, Where does this belong? |
| Sprints | Write stand-up digest, Summarise the retrospective |
| Promises and deliverables | Find promises in text, Spot commitments likely to slip, Draft a nudge, Draft acceptance criteria, Do the tasks cover it? |
| Risks and meetings | Propose risks, Draft decision records, Summarise and extract actions, Draft an agenda, Brief me on this person |
| Reports and search | Write the narrative, Ask about my work, Search in plain words, Why did this change?, Summarise a linked item |
| Sync | Suggest spaces for unfiled TaskMind tasks, Find likely duplicates |

### Settings → AI

- **Key and backup key:** stored in Vault; the backup is used if the main one fails.
- **Daily cap:** a token limit per day. Today's use is shown.
- **Redaction:** email addresses and phone numbers are masked before sending.
- **Log:** keep a record of each call, with its token count.
- **Actions:** turn any action off, and edit the instructions behind it (with a reset to the default).
- **Background suggestions:** Inbox triage and promise scanning, run hourly. They leave suggestions under **Inbox → Captured** to apply or dismiss.
- **Fill in details on new tasks:** completes thin tasks as described under **Details filled in for you**. On by default; undoable.
- **Test:** reports how many seconds the reply took (under 4 s is fast, under 10 s a little slow, more is too slow).

**If answers are slow or wrong.** The model matters more than anything else. Pick a fast, non-reasoning chat model (for example Groq's `llama-3.3-70b-versatile`, or a "mini" or "flash" model) rather than a reasoning or "thinking" model, which can spend its whole answer budget thinking and return nothing. PM already asks for short JSON answers, turns reasoning down where the provider allows it, and sends only the 40 to 250 most relevant items. If a call fails, the message now says why (rate limited, wrong model name, key rejected, or the model used up its budget thinking).

A project marked **Never send to AI** in its settings is left out of every request.

## Integrations

All integrations are optional and live under **Settings → Integrations**. None of them can be used by anyone without your private address, token or signing secret.

### Forward email to PM

1. Choose **Make my addresses** and copy the address shown (`…/functions/v1/inbound/email?t=…`).
2. In an inbound-mail provider, create a route that POSTs each message to that address:

| Provider | Where to set it |
| --- | --- |
| Postmark | Servers → Inbound stream → Webhook URL |
| SendGrid | Settings → Inbound Parse; leave "POST the raw, full MIME message" off |
| Mailgun | Receiving → Create route → forward to the URL |
| Resend | Domains → Inbound → webhook for `email.received` |
| Cloudflare Email Routing | An Email Worker that POSTs JSON `{from, subject, text}` to the URL |

3. Forward an email to the provider's address. It arrives under **Inbox → Captured** with the subject and what was written; the quoted thread and signature are dropped.

Mail is accepted only from your sign-in address and the addresses under **Also accept mail from**. Everything else is refused and listed under **Recent messages**. If the address ever leaks, choose **Make new addresses**; the old ones stop working at once (the Slack address changes too).

### Slack: Add to PM

1. Copy the manifest shown on the screen; its Request URL is already filled in. (Make your addresses first.)
2. At api.slack.com/apps choose **Create New App → From an app manifest**, pick your workspace, paste the manifest, and install the app.
3. From the app's **Basic Information**, copy the **Signing Secret** and save it in PM.
4. On any Slack message, open **⋯ More actions → Add to PM Inbox**. Only you see the confirmation. The captured item links back with **Open in Slack**.

### Link previews

Paste a Jira, Linear, GitHub or Google Docs link into a task's notes or a captured item to see its title and status. Public GitHub links and public pages work without a token. For private items, save a read-only token:

- **GitHub:** a fine-grained token with read access to Issues and Pull requests.
- **Linear:** a personal API key.
- **Jira Cloud:** your site (`https://<company>.atlassian.net`), email and an API token.

Tokens are stored in Vault and used only to read previews. A preview that fails falls back to the plain link.

### API and personal access tokens

1. Enter a name, choose when it expires (30 days, 90 days, a year, never), and tick **Can write** if it should change data.
2. **Create token** and copy it now; it is shown once.
3. Call the API at the base address shown on the screen, with `Authorization: Bearer <token>`:

| Call | Does |
| --- | --- |
| `GET /v1/me` | Who the token belongs to |
| `GET /v1/spaces` | Your projects and areas |
| `GET /v1/tasks?space_id=&category=todo,doing&updated_since=&due_before=&limit=` | Tasks, filtered |
| `GET /v1/tasks/:id` | One task |
| `POST /v1/tasks` | Create a task: `{"title":"…","priority":"P1","due_at":"…"}` |
| `PATCH /v1/tasks/:id` | Change a task, e.g. `{"category":"done"}` |
| `DELETE /v1/tasks/:id` | Move a task to Discarded → Deleted |
| `GET` / `POST /v1/commitments`, `PATCH /v1/commitments/:id` | Promises |
| `GET /v1/deliverables`, `GET /v1/objectives` | Deliverables; objectives with key results and progress |
| `POST /v1/inbox` | Capture `{"text":"…"}` for review |

Calls are limited to 120 a minute and listed under **Recent calls**. Writes go through the same change history as the app, so they can be undone. **Revoke** stops a token on its next call.

### Webhooks

1. **Add webhook:** a name, an `https` address, and the events (all task events, task created, completed, changed or deleted, commitment and deliverable events, captured item added).
2. **Test** sends a `ping` within a minute.
3. **Secret** shows the signing secret; check each delivery by computing HMAC-SHA256 of the raw body with it and comparing with the `X-PM-Signature-256: sha256=…` header.

Each delivery is JSON `{event, at, delivery, data}`. Failed deliveries are retried 8 times over about 4 hours; 20 failures in a row switch the webhook off. You can have up to 10.

## Settings, your data and shortcuts

### Settings at a glance

| Tab | What you set there |
| --- | --- |
| Profile | Name, time zone, week start, working hours, day size, close-out time, theme, 12/24-hour clock, priority labels, what Today suggests (weights, with reset) |
| AI | Keys, limits and privacy, AI actions and their instructions, background suggestions, recent AI calls |
| TaskMind sync | Status, pause, where TaskMind tasks go, field mapping, sync log |
| Calendar | Calendar addresses, sync now |
| Notifications | This device's push, how to reach you, quiet hours, briefs, meeting prompts |
| Integrations | Email forwarding, Slack, link previews, API tokens, webhooks |
| Account | Password, two-factor sign-in (an authenticator app), sessions |
| Your data | Export everything |

### Your data

- **Export everything:** **Download zip (data and files)** or **Data only (JSON)**. It includes items still in Discarded → Deleted and attached files, but not your AI key.
- **Deleted items:** they stay 30 days and can be restored from **Discarded → Deleted** in the sidebar; then they are removed for good.
- **Attachments:** add files to tasks, deliverables, notes, promises, risks and decisions (up to 25 MB each). Only you can open them.

### Keyboard shortcuts

| Key | Does |
| --- | --- |
| **q** or **n** | Quick add |
| **Ctrl K** / **⌘K**, or **/** | Command bar: search, go to, ask AI |
| **Space**, arrows, **Space** | Pick up, move and drop a focused card |
| **Esc** | Close a drawer, dialog or the command bar |
| **↑ ↓ Enter** | Move through and choose in the command bar |

## Troubleshooting

Most problems come from a missing SQL file, function, scheduled job or setting; the table says where to look first.

| What you see | Likely cause | Fix |
| --- | --- | --- |
| A setup screen instead of sign-in | Vercel variables missing | Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for all environments, then redeploy |
| Password-reset email link fails | Redirect URL not allowed | Add `https://<pm-app>/reset` under Supabase **Authentication → URL Configuration** |
| The phone shows "Invalid Refresh Token: Refresh Token Not Found" | A **Sign out** here ended every device's session (the default before this update) | Sign in again on the phone under **Settings → Web access**. **Sign out** now ends only this browser; **Sign out everywhere** still ends the phone's session too |
| PM and the phone disagree on a task | Edit on both sides | With TaskMind 1.48 different fields are merged (a date set here and a title typed there are both kept); only when the same field was changed in both does the later edit win, and the task's history shows the lost value. Tap **Sync now** on the phone |
| A task dropped on the phone is still here | The phone is older than 1.48 | Update TaskMind. Dropping a task then moves it to Trash here too; finished tasks stay in your record |
| A task made in PM never reaches the phone | Phone has not synced, or sync paused | Press **Sync now** (the chip at the top, or on the phone); check **Settings → TaskMind sync** is not paused |
| A PM task stays "waiting to be linked" | Phone older than 1.44, or `schema_v7.sql` not run | Update the phone and run the file; older builds link by title |
| No reminders, briefs or report drafts | `reminders` job not scheduled | Create the Cron job (every minute) with the service-role header |
| No push on this device | Push off, quiet hours, or VAPID keys missing | Turn on **This device** in Notifications; set the VAPID secrets and Vercel variable; on iPhone use the installed app |
| Calendar empty | `calendar` job missing, or wrong address | Create the job; use the secret ICS address, not the calendar's share page |
| AI says no key or cap reached | Key missing, wrong or over the daily cap | **Settings → AI → Test**; raise the cap |
| AI is slow or returns nothing | A reasoning model, or a free tier near its limit | Test shows the seconds; switch to a fast non-reasoning model; redeploy the `ai` and `ai-background` functions |
| A maybe added here appears twice | The phone is older than 1.47 and the title was changed before the phone synced | Delete one copy. From TaskMind 1.47 the phone sends the link and this cannot happen |
| A task stays on the phone's review list after I decided it here | `20261220001100_pm_lists.sql` not run, or the phone is older than 1.45 | Run **Deploy to Supabase** again, update the phone, press **Sync now** |
| New tasks stay bare | No key, **Fill in details** off, or the daily cap reached | Check **Settings → AI**; press **✨ Fill in details** on the task |
| Forwarded email does not arrive | Sender not allowed, or provider not posting | Check **Recent messages**; add the sender; check the provider's webhook log |
| Slack says it could not reach the app | Signing secret not saved, or `inbound` was deployed with JWT checking on | Save the secret; on GitHub, run **Actions → Deploy to Supabase** again |
| **Deploy to Supabase** shows a red cross | A secret is missing or mistyped, or the access token was revoked | Open the failed step to read why; make a new access token, update the secret, and press **Run workflow** again |
| API returns 401 | Token wrong, expired or revoked | Make a new token; send it as `Authorization: Bearer <token>` |
| API returns 429 | Over 120 calls a minute | Slow down and retry after a minute |
| A webhook switched off | 20 failures in a row | Fix the receiving address, **Test** it, then turn the webhook back on in **Edit** |
| A link shows no preview | Private item without a token | Save a read-only token in **Link previews**; the plain link always works |

For anything else, the **Sync log**, **Recent AI calls**, **Recent messages**, **Recent calls** and **Recent deliveries** lists in Settings show what happened and why.
