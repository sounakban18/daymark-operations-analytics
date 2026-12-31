# Daymark: Full-Product Simplicity Audit

**Date:** 2026-10-31. **Status:** Stage 1 only, awaiting product-owner review and explicit approval. No application code, schema, permission, setting or user data was changed for this audit.

**Goal:** someone with no technical background should know where they are, what a page is for, what needs attention, what to do next, and whether it worked. This audit simplifies the experience and keeps every capability.

**How to read this report**
- Task IDs (`S-01`) are defined in §9. Other sections refer to them.
- Evidence is cited as `file:line`, relative to `src/`. Route files are shortened: `home.tsx` means `src/app/(app)/home.tsx`, and `admin/…`, `tasks/…`, `chats/…` and `profile/…` sit in the same folder.
- Classifications: **UI-only**, **Workflow**, **Technical**, **Security-sensitive**.
- This follows `docs/UX_SIMPLICITY_AUDIT.md` (2026-10-28), which was implemented except for notifications grouped by day (B15) and the sessions with real teammates (B18). Features added since then, such as app lock, Offline mode, chat backup and repeating tasks, had not been audited for simplicity before now.

---

## 1. Executive summary

### Overall assessment

Daymark is well built and calmer than it was. Its foundations are good: consistent components, clear empty states, neutral access pages, plain task actions and carefully worded destructive dialogs. The remaining complexity comes from three things:

1. **Features were added beside each other, not woven together.** Approvals can be reached from five places. Some controls on a page do nothing in the current view. Two forms for the same thing can differ.
2. **Summaries come before work.** On a 375 × 812 phone, the "Assigned to me" list starts 971 px down, below the first screen. On Members, the first person starts 935 px down. These were measured as the owner; without the Offline card, Home's list is roughly 100 px higher (an estimate) and still below the first screen.
3. **Access is the hardest concept, and parts of the page describing it are now wrong.** One button reports success without doing what it says, and several privacy statements no longer match how the product works.

### Main sources of complexity

| Source | Example | Evidence |
|---|---|---|
| Too many equal choices | 6 task views, only 3 fully visible at 375 px | `app/(app)/tasks/index.tsx:76-83`, measured live |
| Controls that do nothing | Search and filters stay on the Repeating view | `tasks/index.tsx:104-115,120`, confirmed live |
| Several words for one idea | Approve / review; chat / group / conversation | §5 |
| Mixed save behavior | Role saves instantly, job title needs Save, neither confirms | `admin/members/[userId].tsx:171-192` |
| Same job, different pattern | Adding someone to a chat is checkboxes in one place, picker + Add in another | `members/invite.tsx:218-224`, `chat/GroupSettings.tsx:176-203` |

### Five highest-impact improvements

1. **Make access truthful (`S-01`, `S-02`).** Fix the access button that reports success while removing nothing, and correct the privacy statements.
2. **Put work first on Home (`S-05`).** Show what needs you and your tasks on the first screen, with the chart further down.
3. **Reduce Tasks to one obvious list (`S-07`, `S-08`).** Three visible views, the rest one tap away, and only controls that work.
4. **Show the list first on Members, and simplify access (`S-14`, `S-15`).** Put people on the first screen, with a plain sentence about what each person can do.
5. **Use one vocabulary and one feedback rule (`S-23`, `S-24`).** Use the same words everywhere and show that every save worked.

### Capability preservation

No recommendation removes a feature, permission, setting, validation rule or safeguard. Where something moves, §8 records its old location, new location and how its availability will be tested. All existing routes stay valid. RLS, server-side authorization, organization isolation, the role hierarchy and audit behavior stay as they are.

Two items touch access and need your explicit decision. `S-01` would make access sets remove permissions as well as add them, using the existing permission functions. `S-02` changes wording only.

### What already works and should be kept

- One "next step" button on tasks, with a sentence explaining when you can't act (`features/tasks/rules.ts:48-66`).
- Neutral "You don't have access" pages that never reveal whether something exists (`components/Guard.tsx:11-23`).
- Destructive dialogs that explain consequences (`chats/[groupId]/index.tsx:320-331`).
- Restore preview with a typed confirmation and Undo (`admin/chat-backup.tsx:143-214`).
- Audit log written as sentences (`features/admin/audit.ts`).
- Sign-in errors that keep your values and never confirm whether an account exists.
- Reduced-motion support, a visible keyboard focus ring (confirmed live on Home), and no sideways scrolling at 320 px on the screens measured.

---

## 2. Complete application inventory

**Scope:** 37 route files (31 screens, 6 layouts), 8 gated states that have no route of their own, 2 crash screens, and the shared shell.

**Audit status key**
- **Live:** opened in the running app as the Workspace owner this session.
- **Code:** read in full, not opened live this session. The reason is given.

### Signed out and account

| Route / state | Purpose | Key functions | Access | Status |
|---|---|---|---|---|
| `/` | Redirect | Sends you to Home or Sign in | Everyone | Code |
| `/sign-in` | Sign in | Email, password, show/hide, forgot link | Signed out | Live |
| `/forgot-password` | Request reset link | Email, neutral confirmation | Signed out | Code: unreachable while signed in |
| `/account/reset-password` | Choose a new password | Set password, invalid-link page | Link holder | Code: needs a real link |
| `/account/accept-invitation` | First-time setup | Name, password, invalid-link help | Invitee | Code: needs a real invitation |
| Forced password change | Replace a shared password | Blocks the app until changed | Flagged accounts | Code |
| Waiting for activation | Explains pending access | Check again, sign out | Pending | Code |
| Access deactivated | Explains lost access | Sign out | Deactivated | Code |
| Account load error | Recovery | Try again, sign out | Signed in | Code |
| Setup required | Missing configuration | Shows the config problem | Developer | Code |
| `+not-found` | Unknown address | Go home | Everyone | Live |

### App lock (gates the whole app)

| State | Purpose | Key functions | Access | Status |
|---|---|---|---|---|
| Create PIN (2 steps), offer biometrics | Mandatory setup | PIN, confirm, Turn on / Not now | Everyone | Code: account already set up |
| Locked | Unlock | PIN, biometrics, Forgot PIN, sign out | Everyone | Code: needs your PIN |
| Sign in again | PIN was reset or locked out | Sign in again | Everyone | Code |

### Everyday work

| Route | Purpose | Key functions | Access | Status |
|---|---|---|---|---|
| `/home` | Daily overview | Offline switch, summary tiles, week chart, approvals, my tasks, unread chats | `home.read` (baseline) | Live |
| `/chats` | Chat list | Search chats and messages, unread, New chat | `chat.read`; New chat for admins | Live |
| `/chats/[groupId]` | Conversation | Send, attach, emoji, mention, reply, edit, delete, make task, retry | Member + `chat.read` | Live |
| `/chats/[groupId]/info` | Chat details | Edit, export, archive, members | Member; actions vary | Live |
| `/tasks` | Task lists | 6 views, search, filter, sort, New task | `tasks.read` | Live |
| `/tasks/create` | New, edit, from message | Full task form, Repeat | `tasks.read`; server checks create | Live (new task) |
| `/tasks/[taskId]` | Task detail | Next step, status, approval, checklist, comments, history, edit, delete | Task visibility rules | Live (done tasks) |
| `/tasks/series/[seriesId]` | Repeating task | Summary, edit schedule, stop | `tasks.read`; manage rules | Live (2026-10-31 feature test) |
| `/calendar` | Deadlines | Week strip, my / everything, overdue, agenda | `calendar.read` + `tasks.read` | Live |
| `/approvals` | Approval queue | Approve, send back, decided history | `approvals.read` | Live (empty) |
| `/notifications` | Inbox | All / unread, mark read, open target | `notifications.read` | Code + earlier live |
| `/more` | Phone overflow | Approvals, Notifications, Administration, My account, Sign out | Everyone (phones) | Live |

### Personal

| Route | Purpose | Key functions | Access | Status |
|---|---|---|---|---|
| `/profile` | My account | Photo, name, what you can do, links | Everyone | Live |
| `/profile/preferences` | Look and alerts | Light/dark, color theme, notification types, time zone | Everyone | Live |
| `/profile/security` | Security | Lock now, PIN, biometrics, password, sign out | Everyone | Live |

### Administration

| Route | Purpose | Key functions | Access | Status |
|---|---|---|---|---|
| `/admin` | Admin home | Links to six areas | Any `admin.*` permission | Live |
| `/admin/members` | People | Counts, access summary, views, search, filter, sort, paging, invitations, quick actions | `admin.members.read` | Live |
| `/admin/members/invite` | Invite | Email, title, role, access set, permissions, departments, chats | `admin.members.invite` | Live (not sent) |
| `/admin/members/[userId]` | One person | Role, title, status, access, single permissions, per-chat access, chats, departments | `admin.members.read`; actions vary | Live (no changes) |
| `/admin/departments` | Departments | Create, edit, archive, people | `admin.departments.manage` | Live |
| `/admin/groups` | All chats | List, archived badge, New chat | `admin.groups.manage` | Live |
| `/admin/groups/[groupId]` | Manage a chat | Same as Chat info | `admin.groups.manage` | Code (same component as Chat info) |
| `/admin/active-users` | Who is online | Online / away / offline | Owner and administrators | Live |
| `/admin/chat-backup` | Backup and restore | Download, restore preview, undo | Owner and administrators, web | Live |
| `/admin/audit-log` | Change history | 9 filters, sentences, load more | `admin.audit.read` | Live |

### Named in the brief but not in the product

These don't exist in Daymark today. This audit does not propose adding them, and asks about them only where noted.

| Item | What exists instead |
|---|---|
| Calendar events | The Calendar shows task deadlines only |
| Global search | Separate search in Chats, Tasks and Members |
| Separate Roles & Permissions page | Inside each member's page |
| Access requests | People are told to ask their administrator |
| Organization settings page | None; the name is shown on My account |
| Reports | The Home week card, chat export and chat backup |
| User directory for non-admins | Members is admin-only; people pickers exist in forms |
| Organization Owner role | Only the Workspace owner (Platform Owner in code) |
| Email or push notifications | In-app only, stated in Preferences (`profile/preferences.tsx:184`). See question Q12 |

### Recorded baseline (2026-10-31, no code changed)

| Command | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx expo lint` | Pass |
| `npm run format:check` | Pass |
| `npx jest` | 16 suites, 461 tests pass |
| `npm run test:db` | 287 security checks pass, rolled back |
| `npx expo export --platform web` | Pass. Largest bundles: 2.93 MB and 1.12 MB, uncompressed |
| `npx expo-doctor` | 19 of 20 pass; 10 packages are slightly behind on patch versions (unrelated, left alone) |

**Evidence limits:** the live data is small (2 active members, 4 tasks, 2 chats, 3 messages, 2 departments). All live checks used the Workspace owner account. See §11.

---

## 3. Page-by-page findings

Each page lists what works, what confuses, the proposed change and how functionality stays available. All measurements are from the live app at 375 × 812 unless stated.

### Sign in, recovery and invitation

**Purpose:** get in. **Primary action:** Sign in. **States:** field errors, a form error that keeps your values, loading.

- **Works:** short form, clear label, helpful "Access is by invitation" footer, neutral reset message, invalid-link pages with a next step.
- **Confuses:**
  - Setup is several screens with no sense of progress: name and password, create PIN, confirm PIN, then biometrics.
  - "Set my password" on the invalid-invitation page leads to a page titled "Reset your password".
- **Change:** add a simple "Step 2 of 3" line to setup (`S-34`) and align those two labels (`S-36`). **Preserved:** every step and check remains.

### Waiting for activation, deactivated, forced password change

- **Works:** plain explanations, "Check again" and a clear way out.
- **Confuses:** nothing significant.
- **Change:** none.

### App lock

- **Works:** a clean lock screen, Forgot PIN explained before it acts, weak PINs refused.
- **Confuses:** the Security list shows the raw web address next to each browser (`features/applock/AppLockSettings.tsx:97`), which means nothing to most people.
- **Change:** show the browser name and last used date, and keep the address only as secondary text (`S-35`). **Preserved:** all lock functions.

### Home

**Purpose:** what needs me today. **Primary action:** open what needs attention.

- **Works:** a clear greeting, "You're all caught up", sections that appear only when they have content.
- **Confuses:**
  - **Tasks are below the first screen.** "Assigned to me" starts 971 px down at 375 px and 1,170 px down at 320 px (`app/(app)/home.tsx:51-67`).
  - **The largest thing on the page is a report.** With 2 tasks, "100%" and a chart dominate. On an empty week the card adds nothing to do.
  - **Repetition.** "To approve" is a tile and then a section. "Overdue" is a tile and a badge.
  - **Tiles go to the wrong place.** Overdue and Due in 48h open the Calendar, not those tasks (`home.tsx:154,157`). Someone with Tasks but not Calendar access reaches "You don't have access to this page", because the tile only checks `tasks.read` while the route needs both (`calendar.tsx:174`).
  - **Offline card** sits first for admins even when they're online and it's rarely used (`home.tsx:51`).
  - **A failed load reads as good news.** If the task or approval query fails, the counts fall back to zero and the card says "You're all caught up" (`home.tsx:134-138,144`).
- **Change:** see `S-05`, `S-06`, `S-09`, `S-43`. Proposed order: offline banner (only when offline), "Needs you" chips, To approve, My tasks, Unread chats, Your week.
- **Preserved:** every number, chart and shortcut stays on Home. The Offline switch moves to My account if approved, with a banner on Home while it's on.

### Chat list

**Primary action:** open a chat.

- **Works:** familiar layout, unread counts, mention marker, a clear empty state.
- **Confuses:**
  - Search results open the chat but not the message (`features/chat/ChatList.tsx:152`).
  - Typing one letter that matches nothing shows a blank area, because message search starts at 2 characters and there's no message (`ChatList.tsx:133-143`).
  - "conversations" and "chats" are mixed (`ChatList.tsx:120,137`).
  - **New chat** creates an empty chat with no people. You must then find the small info icon to add anyone (`ChatList.tsx:165,190`).
  - Administrators see two New chat forms with different fields: the one in Administration has Department and this one doesn't (`admin/groups/index.tsx:125-131`).
- **Change:** `S-18`, `S-20`, `S-24`. **Preserved:** both entry points stay.

### Conversation

**Primary action:** read and reply.

- **Works:** familiar bubbles, "Not sent" with Retry, edit mode that restores your draft, a clear archived message, plain text only.
- **Confuses:**
  - A "…" button sits beside every message (`chats/[groupId]/index.tsx:456-460`). It's the only visible way to find the actions, and it adds noise to every row.
  - "Delete message" uses the same blue icon as Reply (`components/ui/Layout.tsx:306`), so the destructive action doesn't stand out. Seen live.
  - "Prefills a task linked to this message" is jargon (`index.tsx:272`).
  - @mentions work only when typed at the end of the text, and the hint is available only to screen readers (`Composer.tsx:103,230-232`).
  - There's no line showing where new messages start, so you land at the bottom with no way to tell what you missed.
- **Change:** `S-28`, `S-29`, `S-30`. **Preserved:** long-press, "…" and every action remain available, including by keyboard.

### Chat info / Manage chat

- **Works:** a clear member list, Remove confirmation, Archive confirmation.
- **Confuses:**
  - Two names for one screen: "Chat info" and "Manage chat".
  - "Private: only members see this chat…" is no longer complete, because administrators can join any chat and back up all chats (`GroupSettings.tsx:119`). See `S-02`.
  - Adding people takes a picker and then a separate Add button, one person at a time.
  - Removing yourself reads "Remove Sounak Banerjee?" rather than "Leave this chat?".
  - The Archive dialog still says "group" (`GroupSettings.tsx:238`).
  - Export and backup aren't explained relative to each other.
- **Change:** `S-19`. **Preserved:** every action, with the same permission checks.

### Tasks

**Primary action:** open or create a task.

- **Works:** clear task cards with status, due date and checklist progress; helpful empty states.
- **Confuses:**
  - **Six views in a sideways-scrolling control.** At 375 px only Mine, To approve and I asked others are fully visible, and Chat tasks is clipped. Nothing shows there's more (`tasks/index.tsx:76-83,103`). Its controls are 34 px tall (`components/ui/Field.tsx:358`).
  - **Controls that do nothing.** On Repeating, search and filters have no effect (confirmed live). On To approve, the Status filter is shown but ignored (`features/tasks/api.ts:56`, `tasks/index.tsx:193`).
  - **Tasks that vanish.** A private task with nobody assigned appears in no list. Mine needs you to be assigned, I asked others excludes unassigned tasks, and Chat tasks needs a chat (`api.ts:50-54`). See `S-03`.
  - **Views have no address.** You can't link to or refresh into a view (`tasks/index.tsx:63`).
- **Change:** `S-03`, `S-07`, `S-08`. **Preserved:** all six views, search, filters and sort.

### New / edit task

**Primary action:** Create task.

- **Works:** short form with More details, values kept on error, message-linked tasks locked to their chat.
- **Confuses:**
  - **"Just me (private)" is misleading.** A task with no chat can be assigned to other people (`TaskForm.tsx:112,159`).
  - **Changing the chat silently removes chosen people** (`TaskForm.tsx:59-65`).
  - **Repeat takes a whole row of four chips** on every new task, though most don't repeat (`TaskForm.tsx:129`).
  - **Due needs a typed date and time** (`dd-mm-yyyy --:--`), with no Today or Tomorrow shortcut.
  - **Cancel discards typed work without asking.**
  - **Status appears in two places when editing:** the Edit form and Change status (`TaskForm.tsx:171-178`).
- **Change:** `S-11`. **Preserved:** every field. Status stays in Change status and in the form until you decide otherwise.

### Task detail

**Primary action:** the next step.

- **Works:** a single next step, reasons when you can't act, the approval card, phones show who and when before long sections. This is the strongest screen in the app.
- **Confuses:**
  - "No description." is noise (`[taskId].tsx:168`).
  - The link to the source message opens the chat but not the message (`[taskId].tsx:171`).
  - "This series has ended" and "Other tasks in the series" use a technical word (`[taskId].tsx:131`, `tasks/create.tsx:147`).
  - Back from a task always follows history, which is correct, but after a reload it falls back to `/tasks` even if you came from Calendar. This is minor.
- **Change:** `S-24`, `S-20`, and hide the empty description. **Preserved:** all actions.

### Repeating task

- **Works:** a clear plain-language summary, a warning when a run failed, a Stop confirmation.
- **Confuses:**
  - The page opens straight into the full form. There's no calm view first, and no list of the tasks it has made (`tasks/series/[seriesId].tsx:58-87`).
  - **"Does not repeat" stops the series with no confirmation**, then says "Changes saved for future tasks" (`[seriesId].tsx:76-78`). The Stop button, which does the same thing, asks first.
  - "First one is due" reads strangely on a series that has already run.
- **Change:** `S-12`, `S-13`. **Preserved:** all schedule options.

### Calendar

**Primary action:** see what's due.

- **Works:** a familiar week strip, a clear today marker, text plus color for overdue.
- **Confuses:**
  - **Three empty messages stack up at once:** "No deadlines in the next 48 hours", "Nothing due this day." and "No upcoming deadlines" (seen live; `calendar.tsx:134-165`).
  - It shows deadlines only, so "Calendar" can suggest meetings. Nothing explains this until it's empty.
  - You can't add a task for the selected day.
  - The list covers only 14 days past the selected day (`calendar.tsx:58`), and tasks further out are reached only by paging weeks.
- **Change:** `S-26`. **Preserved:** every view and control.

### Approvals

**Primary action:** Approve or Send back.

- **Works:** approve from the list, a required comment for sending back, Decided history.
- **Confuses:**
  - **Five routes to one job:** Home tile, Home section, Tasks → To approve, More/sidebar, notification. The two lists behave differently: only Approvals can approve inline, and only Tasks has search (`approvals.tsx:129-153`, `tasks/index.tsx:78`).
  - **No confirmation of success** after Approve on this page, though task detail shows one (`approvals.tsx:135-138`, `[taskId].tsx:408`).
  - Mixed words: "submits a task for your review", "Changes requested", "Send back" (`approvals.tsx:66,88`).
- **Change:** `S-10`, `S-23`, `S-24`. **Preserved:** `/approvals`, the history and inline decisions.

### Notifications

- **Works:** neutral text when you've lost access, clear unread state, Mark all read.
- **Confuses:**
  - The double-check icon both marks read and marks unread (`notifications.tsx:187-192`).
  - A long list has no date groups (B15 from the earlier audit).
  - "asked you to review" and "reviewed your task" (`features/notifications/api.ts:126,128`).
  - Repeating-task notices can't be turned off in Preferences (`notifications/api.ts:19-28`).
- **Change:** `S-25`. **Preserved:** all functions.

### More (phones)

- **Works:** a short, clear list with live counts.
- **Confuses:**
  - The badge adds notifications and approvals into one number (`AppShell.tsx:66`).
  - Notifications appears both here and on the bell.
  - Sign out is a large red button with no confirmation.
- **Change:** `S-21`, plus question Q9. **Preserved:** every destination.

### My account

- **Works:** plain "What you can do" list, immediate photo preview.
- **Confuses:**
  - Settings links sit at the bottom, after a long ability list.
  - "Organization" is used here while everything else says "workspace".
- **Change:** `S-33`. **Preserved:** all content.

### Look & notifications

- **Works:** live previews, clear toggles, honest "email and push aren't available yet".
- **Confuses:** themes fill the first screen, so notification choices start at the bottom of it. Two unrelated topics share one page. "inbox" appears nowhere else.
- **Change:** `S-32`. **Preserved:** all options.

### Security

- **Works:** Lock now, Change PIN and biometrics are grouped and explained.
- **Confuses:**
  - **"Forgot your current password?" appears on a form that doesn't ask for your current password** (`profile/security.tsx:36-38`).
  - "Sessions" is a technical heading.
  - Sign out is styled differently on each surface: red on More, gray here, an icon in the sidebar.
- **Change:** `S-22`. **Preserved:** all functions.

### Administration home

- **Works:** a short list, permission-filtered rows.
- **Confuses:**
  - "Chats" here is a different job from the Chats tab.
  - The closing paragraph is no longer accurate (`admin/index.tsx:72`). See `S-02`.
  - Six flat rows mix people, chats and monitoring.
- **Change:** `S-40`. **Preserved:** every row, same permission checks.

### Members

**Primary action:** find a person, or invite one.

- **Works:** real table on desktop, cards on phones, helpful filters, clear status.
- **Confuses:**
  - **The first person starts 935 px down.** Above them: breadcrumb, large title, 2 buttons, 4 stat cards, "How access works", 5 views, search (`admin/members/index.tsx:119-262`).
  - **"Organization & team members"** is a different name from "Members" everywhere else (`:133`).
  - **Two meanings of "pending".** A "Pending" view lists people who signed up but aren't activated. "Pending invitations" sits separately at the very bottom, under paging (`:66,216-229,311`).
  - **Truncated summaries** ("2 total · 0 pending · 0 deactivated · 2 adde…"), seen live.
  - **Manage and "…"** on desktop rows open overlapping things (`features/admin/MemberList.tsx:115-116`).
- **Change:** `S-14`. **Preserved:** all counts remain as view counts and a one-line summary. "How access works" moves to a help sheet.

### Member detail

**Primary action:** check or change what someone can do.

- **Works:** "They can open: …" is a good plain summary. High-impact role changes are confirmed. Single permissions are behind Customize.
- **Confuses:**
  - **A false success message.** With a higher access set applied, choosing "Basic member" removes nothing, yet the toast says "Basic member access applied" (`admin/members/[userId].tsx:119-131`). An administrator can believe access was reduced when it wasn't. A paragraph on the page does say sets only add, but the toast contradicts it. See `S-01`.
  - **Role and access set look related but aren't.** "Manager" grants nothing by itself (`features/admin/components.tsx:110-113`) yet looks like a power level, while "Team lead", an access set, does grant power. The page never explains this.
  - **Inconsistent safeguards.** Removing someone from a chat here is one tap (`[userId].tsx:377-381`). In Chat info the same action asks first (`GroupSettings.tsx:216-231`).
  - **Inconsistent saves.** Role and toggles save instantly without a message; job title needs Save (`:171-192,298-307`).
  - **Inconsistent styling.** Deactivate is a quiet ghost button here and a red button in the quick sheet (`:198`, `members/index.tsx:479-484`).
  - Leftovers: "Platform Owner" (`:148`), "Group" (`:344`).
- **Change:** `S-01`, `S-15`, `S-16`. **Preserved:** every permission, scoped grant and safeguard.

### Invite

**Primary action:** Send invitation.

- **Works:** access sets, administrator confirmation, a clear success page with Invite someone else.
- **Confuses:**
  - A long form on one page; the most important choice after email (which chats) is last.
  - Role comes before access but changes nothing for members and managers.
  - The administrator description is no longer accurate (`invite.tsx:139,234`). See `S-02`.
  - Access sets are chips here and buttons on Member detail (`invite.tsx:148-160`, `[userId].tsx:237-247`).
- **Change:** `S-17`. **Preserved:** every field and check, with less common ones under "More options".

### Departments

- **Works:** a simple list and a repeated reminder that departments don't grant access.
- **Confuses:**
  - "1 people" (`admin/departments.tsx:66`).
  - The button just says "New".
  - Archive acts immediately from the sheet's footer with no confirmation (`:104-108`).
  - Inside one sheet, adding a person saves immediately while name changes need Save.
- **Change:** `S-39`, `S-31`. **Preserved:** all functions.

### Chats (Administration)

- **Works:** a clear list with member counts and an archived badge. It's the only place archived chats can be found.
- **Confuses:** the statement "Managing a chat doesn't let you read its messages unless you're a member" is true for reading in the app but incomplete (`admin/groups/index.tsx:38`). See `S-02`.
- **Change:** `S-02`, `S-18`, `S-40`. **Preserved:** all functions.

### Active now

- **Works:** clear sections, a plain explanation of Online and Away.
- **Confuses:** "Active" means account status elsewhere on the Members page. An administrator in Offline mode shows as offline here, with no way for a viewer to tell, which is by design.
- **Change:** rename if approved (`S-24`). **Preserved:** all content.

### Chat backup

- **Works:** honest about private chats, preview before change, typed confirmation, Undo.
- **Confuses:** long explanatory paragraphs; the difference from "Export chat" isn't explained.
- **Change:** `S-38`. **Preserved:** all functions and safeguards.

### Audit log

- **Works:** readable sentences.
- **Confuses:**
  - Nine filters in a sideways-scrolling row.
  - No filter exists for message deletions, backups or repeating tasks; they appear only under All (`admin/audit-log.tsx:16-26`, compare `features/admin/audit.ts:79-88`).
  - You can't filter by person or date.
- **Change:** `S-37`. **Preserved:** all entries and existing filters.

### Shell (sidebar and tabs)

- **Works:** permission-filtered navigation, counts, compact tablet sidebar, tab bar only on top-level screens.
- **Confuses:**
  - Opening Notifications from the bell on Home highlights the More tab (`AppShell.tsx:262-263`).
  - The sidebar's Sign out icon sits next to Collapse with no confirmation (`AppShell.tsx:193-200`).
  - A baseline member sees only Home and More, which looks unfinished, though Home explains why.
- **Change:** `S-21`, `S-41`. **Preserved:** all navigation.

### States on each page

From the code, unless a task above says it was seen live. "Toast" means a short success message.

| Page | Loading | Empty | Success feedback | Error | No connection | No permission |
|---|---|---|---|---|---|---|
| Sign-in and recovery | Button spinner | n/a | Moves on; neutral reset message | Banner, values kept | "You appear to be offline" | Neutral error |
| Home | Skeleton; "–" on tiles | "You're all caught up"; "Nothing to show yet" | n/a | Lists retry; **the summary shows zeros (`S-43`)** | Same as Error | Sections hide |
| Chat list | Skeleton | Yes | None on New chat; opens the chat | Retry | Offline message | No-access page |
| Conversation | Skeleton; "Sending…" | "No messages yet" | Appears in place; toast on delete | "Not sent" + Retry | "Not sent" + Retry | No-access page, or "You can't read messages" |
| Tasks | Skeleton | One per view | n/a | Retry | Offline message | No-access page |
| Task form | Button spinner | n/a | Toast | Banner, values kept | Offline message | No-access page; hint if you can't assign |
| Task detail | Skeleton | "No comments yet" | Toast; none on checklist or comment | Banner | Offline message | No-access page; a reason next to actions |
| Repeating task | Skeleton | n/a | Toast | Retry; failed-run warning | Offline message | No-access page; summary only if you can't manage |
| Calendar | Skeleton | **3 stacked messages (`S-26`)** | n/a | Retry | Offline message | No-access page |
| Approvals | Skeleton | Yes | **None (`S-23`)** | Banner | Offline message | No-access page; "Open the task to review it" |
| Notifications | Skeleton | Yes | None; count changes | Banner | Offline message | No-access page; neutral text for lost items |
| My account, Look, Security | Button spinner | n/a | Toast or banner; **none on notification switches** | Banner | Offline message | n/a |
| Administration home | n/a | n/a | n/a | n/a | n/a | No-access page; rows filtered |
| Members, Member detail | Labeled skeleton | With Invite action | **Mostly none (`S-23`)** | Retry; Banner | Offline message | No-access page; locked and self notices |
| Invite | Button spinner | "There are no groups…" | Success page | Banner, values kept | Offline message | No-access page; "you don't have this" |
| Departments, Manage chats | Skeleton | With create action | **None (`S-23`)** | Retry; Banner | Offline message | No-access page |
| Online now | Labeled skeleton | Yes | n/a | Retry | Offline message | No-access page |
| Chat backup | Step-by-step progress | n/a | Banner and toast | Banner, "chats were not changed" | Offline message | No-access page; computer-only message on phones |
| Audit log | Skeleton | "No events" | n/a | Retry | Offline message | No-access page |

There is no app-wide "no connection" notice. Each screen reports the failure when it happens, which is enough for now.

### Roles and permissions review

Reviewed in code and `docs/SECURITY_MODEL.md`. Only the owner was seen live (§11).

| Role or concept | What it really gives | What the person experiences | What confuses | Recommendation |
|---|---|---|---|---|
| **Workspace owner** (Platform Owner in code) | Protection from being changed by anyone else; admin rights through their role | Everything, with two badges | "Platform Owner" still appears once | Finish the rename. No rule changes. |
| **Administrator** (Super admin in code) | All modules and admin actions. Reads a chat only as a member, but can join any chat and back up all chats | Everything, plus Offline, Online now and backup | Descriptions understate this (`S-02`) | Correct the wording. No rule changes. |
| **Manager** | Baseline only: Home, notifications, own profile | Depends entirely on what's granted. The test account is a Manager with custom grants, including Administration | Sounds powerful; grants nothing | Keep distinct. Explain it (`S-15`). |
| **Member** | Baseline only | Home and More on phones until granted more | "Basic member" is an access set, not this role | Rename the set if approved (Q5). |
| **Access sets** | Shortcuts that add permissions | Choose one, get a toast | Don't remove anything (`S-01`). Look like a fourth role | Make them exact if approved (Q1). |
| **Single permissions** | Exactly that permission | Behind Customize | Fine | Keep. |
| **One-chat permissions** | A permission in one chat only | Behind Customize | "Group" label | Wording only. |
| **Chat membership** | Lets you see that chat; content still needs permissions | Picker on the chat or the person | Two ways to add, with different safeguards (`S-04`) | Same pattern and safeguard. |
| **Department** | Nothing; a label | Added in several places | The reminder appears in at least 8 places | Keep the rule. Keep the reminder where the choice is made: Departments and Invite (`S-24`). |

**Hard limits for every task:** no role is merged or re-powered, department membership never grants chat access, hiding a control is never treated as authorization, and RLS and server checks stay in place.

---

## 4. End-to-end user journeys

### J1. First day: invitation to Home

- **Current:** email link → name and password → Create PIN → Confirm PIN → offer of biometrics → Home.
- **Friction:** no sense of how many steps remain. Home then shows empty or summary cards with no pointer to what to do first.
- **Proposed:** same steps with "Step 2 of 3". Home's empty state names the first useful action they can take.
- **Preserved:** password rules, mandatory PIN, weak-PIN refusal, optional biometrics.
- **Constraints:** PIN is mandatory by decision. What Home offers depends on permissions.
- **Acceptance test:** a new test account completes setup without help, and every step shows its position.

### J2. Morning check-in

- **Current:** open Home → scroll past Offline card, summary and week chart → read tasks → More or bell for the rest.
- **Friction:** two screens of scrolling on a small phone; tiles open Calendar rather than the tasks.
- **Proposed:** Home's first screen shows what needs you and your next tasks. Tapping "2 overdue" opens exactly those tasks.
- **Preserved:** chart, all counts, unread chats.
- **Constraints:** counts stay limited to tasks the person can see.
- **Acceptance test:** at 375 × 812 the first task is visible without scrolling. A user with Tasks but no Calendar never reaches a no-access page from Home.

### J3. Create a task

- **Current:** New task → Title → (optional) people → Repeat row → Due (typed) → More details → Create.
- **Friction:** Repeat takes space; Due has no shortcuts; changing the chat silently removes people; "Just me" can be wrong; Cancel loses work.
- **Proposed:** Title, Who's doing it, Due with Today / Tomorrow / Next week, one "Repeat: Does not repeat" row, More details. A notice appears if a chat change removes someone. Cancel asks only if you've typed something.
- **Preserved:** every field and rule.
- **Constraints:** the server still checks assign rights and who can be in a chat.
- **Acceptance test:** a task with a due date takes under 20 seconds, and all existing fields can still be set.

### J4. Turn a message into a task

- **Current:** "…" or long-press → Make a task → prefilled form, chat locked → Create → task.
- **Friction:** the action's subtitle is jargon; afterward the link back opens the chat but not the message.
- **Proposed:** clearer wording, and "From a chat message" jumps to that message.
- **Preserved:** link both ways, chat lock.
- **Constraints:** needs `tasks.create` in that chat.
- **Acceptance test:** following the link from the task highlights the message, including one older than the first loaded page.

### J5. Do the work and finish

- **Current:** open task → Start working → tick checklist → Mark done (or Ask for approval).
- **Friction:** little. This is the best flow in the app.
- **Proposed:** hide "No description". No other change.
- **Preserved:** Change status with every allowed move.
- **Constraints:** `features/tasks/rules.ts` mirrors the server rules and stays unchanged.
- **Acceptance test:** existing rule tests pass, and the next step is correct for each status and role.

### J6. Approve or send back

- **Current:** five possible starting points → task or Approvals → Approve or Send back (comment required).
- **Friction:** two different lists and no success message on Approvals.
- **Proposed:** one consistent list, the same inline buttons wherever it appears, and a success message. See Q3.
- **Preserved:** Decided history, `/approvals`, required comment.
- **Constraints:** only the named approver with `approvals.decide` can decide.
- **Acceptance test:** approval works from each entry point with the same feedback, and a non-approver sees the same refusal as today.

### J7. Send a message with a file, reply and mention

- **Current:** paperclip → choose file → type → send. Reply through "…". Type @ at the end of the text.
- **Friction:** @ is hidden knowledge, and it works only at the end of the text.
- **Proposed:** a visible "@" hint or button, mentions usable anywhere, and a "New messages" line.
- **Preserved:** file limits, Retry, edit window, all actions.
- **Constraints:** only members of the chat can be mentioned.
- **Acceptance test:** a first-time user can mention someone without instructions.

### J8. Find something

- **Current:** Chats search, Tasks search and Members search are separate. Message results open only the chat.
- **Friction:** you have to know where to look; results don't take you to the message.
- **Proposed:** results jump to the message. A global search isn't proposed now (Q13).
- **Preserved:** all existing search.
- **Constraints:** results stay limited by RLS.
- **Acceptance test:** selecting an old result scrolls to and highlights that message.

### J9. Start a new chat with people

- **Current:** New chat → name → Create → empty chat → info icon → picker → Add → repeat per person → back.
- **Friction:** you land in an empty chat with no prompt to add people.
- **Proposed:** New chat includes an optional "Who's in it?" multi-select. An empty chat prompts "Add people".
- **Preserved:** description, department (for those allowed), adding people later.
- **Constraints:** only the owner and administrators can create chats.
- **Acceptance test:** a chat with 3 people is created in one step, and a non-admin still can't create one.

### J10. Invite a teammate and give access

- **Current:** Members → Invite → email, title, role, access set, departments, chats → Send.
- **Friction:** long; role is confusing; chats are last.
- **Proposed:** Email, What can they do?, Which chats?; then "More options" for job title, role, departments and single permissions.
- **Preserved:** every field, the delegation rule and the administrator confirmation.
- **Constraints:** the inviter can only give what they hold. Server checks are unchanged.
- **Acceptance test:** default invite takes 3 choices. All old options are still reachable. `rls.sql` passes unchanged.

### J11. Change what someone can do

- **Current:** Members → scroll → open person → role chips, access buttons, Customize, chat permissions, chats, departments.
- **Friction:** the false "applied" message; role versus set confusion; no feedback on many saves.
- **Proposed:** a plain sentence first. Choosing a set shows exactly what will be added and removed, then does exactly that, if approved (Q1).
- **Preserved:** single permissions and per-chat grants.
- **Constraints:** security-sensitive. The server's delegation and owner protections stay.
- **Acceptance test:** moving someone from Team lead to Basic member removes those permissions after confirmation, is audited, and the badge updates.

### J12. Remove someone's access

- **Current:** Members → person → Deactivate → confirm; or remove from a chat with one tap on the person's page.
- **Friction:** a chat can be removed by accident on that page.
- **Proposed:** the same confirmation as Chat info.
- **Preserved:** immediate effect, audit entries.
- **Constraints:** owner and administrator protections stay.
- **Acceptance test:** both routes ask first, and the removed person loses access immediately.

### J13. Set up, change or stop a repeating task

- **Current:** New task → Weekly → form → Schedule. Later: Tasks → Repeating → form → Stop or pick Does not repeat.
- **Friction:** form-first page; "Does not repeat" stops without asking.
- **Proposed:** summary page with Edit schedule and Stop. Both ways of stopping ask first.
- **Preserved:** all rules, This task only / This and future.
- **Constraints:** server rules unchanged; existing tasks never change.
- **Acceptance test:** stopping by either route confirms, and no new task appears afterward.

### J14. Go offline and come back

- **Current:** Home → switch → confirm → later Home → switch → delivered.
- **Friction:** the switch takes the top of Home at all times; "offline" also describes a lost connection (`lib/errors.ts:26`).
- **Proposed:** switch in My account, with a banner on Home only while offline. Name decided in Q4.
- **Preserved:** all behavior.
- **Constraints:** owner and administrators only, enforced by the server.
- **Acceptance test:** while offline, the banner appears on Home, Chats and Notifications. Back online delivers everything once.

### J15. Back up and restore

- **Current:** Administration → Chat backup → Download. Restore: choose file → preview → type RESTORE → Undo available.
- **Friction:** little.
- **Proposed:** shorter text and one line explaining Export versus Backup.
- **Preserved:** every safeguard.
- **Constraints:** web only, owner and administrators only.
- **Acceptance test:** existing archive tests and `rls.sql` pass.

### J16. Locked out

- **Current:** Forgot PIN → confirm → signed out → sign in → new PIN. Forgot password → email → new password.
- **Friction:** small. The Security page's "Forgot your current password?" hint is misleading.
- **Proposed:** remove the misplaced hint and keep the recovery route on the sign-in screen.
- **Preserved:** all recovery.
- **Constraints:** none new.
- **Acceptance test:** both recoveries work without help.

---

## 5. Terminology cleanup

The earlier audit chose: **chat**, **approve/approval**, **Administrator**, **Workspace owner**. These entries finish that work, or need a decision.

| Current label | Suggested | Location | Reason |
|---|---|---|---|
| "Group" | "Chat" | `admin/members/[userId].tsx:344` | Leftover |
| "There are no groups you can add people to." | "There are no chats you can add people to." | `members/invite.tsx:226` | Leftover |
| "Module permissions, groups and departments…" | "Permissions, chats and departments…" | `members/index.tsx:494` | Leftover and jargon |
| "They never grant access to groups or modules" | "They never give access to chats or other parts of Daymark" | `admin/departments.tsx:39` | Leftover and jargon |
| "doesn't add them to its groups" | "doesn't add them to any chat" | `admin/departments.tsx:170` | Leftover |
| "The group becomes read-only" | "The chat becomes read-only" | `chat/GroupSettings.tsx:238` | Leftover |
| "Manage group members", "Manage all groups" | "Manage chat members", "Manage all chats" | `lib/permissions.ts:113,143` | Leftover |
| "conversations", "conversation" | "chats", "chat" | `ChatList.tsx:120,137`, `home.tsx:297`, `chats/[groupId]/index.tsx:62`, `notifications/api.ts:112`, `admin/index.tsx:38`, `members/index.tsx:210` | One name |
| "Start the conversation." | "Send the first message." | `chats/[groupId]/index.tsx:178` | Clear action |
| "Reviewer" (access set) | "Approver" | `lib/permissions.ts:171` | Matches the task page |
| "See review queue" | "See work waiting for approval" | `lib/permissions.ts:131` | One name |
| "Deadlines and reviews assigned to you." | "Deadlines and approvals waiting for you." | `home.tsx:147` | One name |
| "submits a task for your review" | "asks you to approve their work" | `approvals.tsx:66` | One name |
| "Your approvals and change requests" | "Work you've approved or sent back" | `approvals.tsx:77` | One name |
| "Changes requested" | "Sent back" | `approvals.tsx:88` | Matches the button |
| "Your comment is saved in the review history." | "…in the approval history." | `approvals/RequestChangesSheet.tsx:53` | One name |
| "asked you to review", "reviewed your task" | "asked you to approve", "approved or sent back your task" | `notifications/api.ts:126,128` | One name |
| "review requests" | "approval requests" | `notifications.tsx:113` | One name |
| "Platform Owner" | "Workspace owner" | `admin/members/[userId].tsx:148` | Leftover |
| "Organization & team members" | "Members" | `admin/members/index.tsx:133` | One name |
| "Organization:", "your organization" | "Workspace:", "your workspace" | `profile/index.tsx:98`, `ProfilePhoto`, `members/index.tsx:136` | One name |
| "Mine", "Assigned to me", "My tasks" | "My tasks" | `tasks/index.tsx:77`, `home.tsx:244`, `calendar.tsx:79` | One name |
| "I asked others" | "Assigned by me" | `tasks/index.tsx:79` | Clearer |
| "Completed per day" | "Done per day" | `home.tsx:204` | Matches status label |
| "Unassigned", "Nobody yet" | "Nobody yet" | `TaskRow`, `Picker.tsx:131`, `[taskId].tsx:118` | One name |
| "Just me (private)" | "No chat (private)" | `TaskForm.tsx:112,159` | Can have other people |
| "series" | "repeating task" | `[taskId].tsx:131`, `tasks/create.tsx:147`, `[seriesId].tsx:52` | Plain language |
| "Prefills a task linked to this message" | "Turns this message into a task" | `chats/[groupId]/index.tsx:272` | Plain language |
| "Due in 48h", "Due soon (24h)" | "Due soon" with the time in the subtitle | `home.tsx:157`, `notifications/api.ts:23` | Two windows look like an error |
| "Pending" view, "Pending activation", "Awaiting activation", "Pending invitations" | "Waiting for activation", "Invited" | `members/index.tsx:66,218,311`, `admin/components.tsx:15` | Two concepts share one word |
| "Access set" | "What they can do" | `[userId].tsx:228`, `invite.tsx:149` | Plain language |
| "Basic member" | "Everyday access" (Q5) | `lib/permissions.ts:168` | Clashes with the Member role |
| "Customize individual permissions" | "Choose exactly what they can do" | `[userId].tsx:262`, `invite.tsx:165` | Plain language |
| "Only in a specific chat" | "Only in one chat" | `[userId].tsx:320` | Shorter |
| "Chat info", "Manage chat" | "Chat details" | `chats/[groupId]/info.tsx:15`, `admin/groups/[groupId].tsx:15` | One screen, one name |
| "Chats" in Administration | "Manage chats" | `admin/index.tsx:37` | Different from the Chats tab |
| "Active now" | "Online now" | `admin/index.tsx:46`, `active-users.tsx:66` | "Active" is also an account status |
| "Sessions" | "Sign out" | `profile/security.tsx:43` | Plain language |
| "inbox" | "notifications" | `profile/preferences.tsx:184` | One name |
| "New" | "New department" | `admin/departments.tsx:41` | Clear action |
| "Decided" | "History" | `approvals.tsx:53` | Plain language |
| "Security-relevant changes", "Audit log", "Audited" | "Who changed what"; keep or rename "Audit log" (Q7) | `admin/index.tsx:65`, `[userId].tsx:468` | Plain language |
| "Offline mode" | Your choice (Q4) | `availability.tsx:118` | Collides with "You appear to be offline" (`lib/errors.ts:26`) |

---

## 6. Design-system recommendations

Glass, wallpaper, themes and motion were requested and tested. This audit does not propose removing them. Recommendations below are tied to clarity, task completion, accessibility or consistency.

| Area | Finding | Recommendation |
|---|---|---|
| **Navigation** | The tab bar and sidebar are clear. Bell on Home highlights More. | Keep the structure. Highlight the tab you came from (`S-41`). |
| **Headers** | Strong large titles. On detail pages the actions are clear. | One title per page, matching the name used to reach it (`S-24`). |
| **Primary actions** | Mostly one clear action per screen; some pages have several filled buttons (Security). | At most one filled button per section; the rest secondary. |
| **Choosing one of a few** | Same concept drawn three ways: chips, buttons, segmented. | Segmented for switching views. Chips for choosing a value. Buttons for actions. Access sets become chips everywhere. |
| **Adding people or chats** | Checkbox list in one place, picker + Add in others. | One multi-select picker everywhere (`S-19`). `PeoplePickerField` already exists. |
| **Forms** | Short with progressive disclosure, but no unsaved-change guard. | Ask before discarding typed work. |
| **Saving** | Instant and explicit saves are mixed, often silent. | Rule: instant is fine for switches and chips, but every save shows a toast or inline result (`S-23`). |
| **Tables and lists** | Real table on desktop, cards on phones. Good. | Keep. One action per row, not Manage plus "…". |
| **Filters** | Shown even where they do nothing. | Show only controls that work in the current view (`S-08`). |
| **Dialogs** | Excellent copy; some destructive actions skip them. | Confirm all removal of access, and all stopping or archiving (`S-16`, `S-12`, `S-39`). |
| **Menus** | Delete looks the same as Reply. | `ListRow` gets a destructive style: red tile and text (`S-28`). |
| **Status** | Badge always has text. Good. | Keep. Use the same words in badges, filters and buttons. |
| **Notifications** | Clear, ungrouped. | Group by day; a labeled read action. |
| **Empty states** | Good individually, but can stack on one page. | Show one empty state per page, with a next action where the person is allowed one (`S-26`). |
| **Loading** | Skeletons, reduced motion respected. Good. | Keep. |
| **Errors** | Friendly, specific. Good. | Keep. Change "You appear to be offline" only if Q4 keeps the "Offline" name. |
| **Touch targets** | View switchers 34 px (`Field.tsx:358`), chips 36 px, small buttons below 44 px, avatar 38 px. | 44 px hit area on phones without changing the look (`S-27`). |
| **Reading order** | Every heading is `h1`: task detail has 3 (measured live). | Page title `h1`, sections `h2` (`S-27`). |
| **Page titles** | The browser title is always "Daymark" (measured live). | Use the page name (`S-27`). |
| **Landmarks** | No `main` region (measured live). | Add one (`S-27`). |
| **Contrast** | `theme.test.tsx` passes AA across themes, including text over wallpaper. Not re-measured per screen. | Keep the test. |
| **Glass and wallpaper** | Cards remain readable. Home's stat tiles sit inside a card, adding a layer. | Flatten the tiles into chips on Home (`S-05`). |
| **Numbers** | Big numerals emphasize zeros. | Show counts only when above zero, with "You're all caught up" otherwise. |
| **Motion** | The first six sections cascade in; fine. | Keep. |
| **Responsive** | No sideways scrolling at 320 px on measured screens. Sideways-scrolling views hide choices. | Avoid horizontal scrolling for primary choices (`S-07`). |

### Accessibility summary (WCAG 2.1 AA)

**Summary:** 5 findings: 0 critical, 3 major, 2 minor. Screen readers, 200% zoom and a full keyboard pass were not done with real assistive technology (§11). Keyboard focus was confirmed visible on Home, and named controls were confirmed on the screens measured.

| # | Issue | Criterion | Severity | Fix |
|---|---|---|---|---|
| 1 | Browser title never changes | 2.4.2 Page Titled | Major | Per-page titles |
| 2 | All headings are `h1` | 1.3.1 Info and Relationships | Major | Correct heading levels |
| 3 | No `main` landmark | 1.3.1, 2.4.1 Bypass Blocks | Major | Add region |
| 4 | Controls under 44 px on phones | 2.5.5 Target Size (AAA, recommended) | Minor | Larger hit areas |
| 5 | The compact title is repeated in the page text on web; may be announced twice | 4.1.2, needs a screen-reader check | Minor | Verify with NVDA, then fix |

---

## 7. Proposed information architecture

The structure stays familiar. The main changes are fewer repeated routes, clearer groupings and task views with addresses. **Every current route keeps working.**

### Phones

```
Bottom tabs:  Home   Chats   Tasks   Calendar   More

Header on every top-level screen:  Bell (notifications)   Avatar (My account)

Home
  Offline banner (only while offline)
  Needs you: overdue · due soon · to approve (tappable)
  To approve (up to 3)
  My tasks (up to 5)
  Unread chats (up to 4)
  Your week

Tasks
  My tasks | To approve | More views ▾
                          Assigned by me · Chat tasks · Done · Repeating

More
  Approvals (history and queue)
  Administration
  My account
```

Notifications stays one tap away on the bell. If Q9 is approved, its second entry in More goes away and More's badge shows only approvals.

### Desktop and tablet

```
Sidebar:  Home · Chats · Tasks · Calendar · Approvals · Notifications
          Workspace: Administration
          Account: name → My account · Sign out (asks first)
```

### My account

```
My account
  Photo, name
  Look (light or dark, color theme)
  Notifications (what you're told about)
  Security (app lock, password, sign out)
  Offline mode (owner and administrators, if Q4 is approved)
  What you can do (plain list)
```

`/profile/preferences` keeps working and shows both Look and Notifications, with anchors, unless Q10 splits it.

### Administration

```
People
  Members (invite, access, departments shortcut)
  Departments
Chats
  Manage chats (including archived)
  Chat backup
Monitoring
  Online now
  Audit log
```

### Members page

```
Members                                       [Invite member]
Waiting: 1 invited · 0 to activate  (only when above zero, tappable)
All 2 | Administrators 1 | Managers 1 | Waiting 1 | Deactivated 0
Search…  [Filter]
List of people
How access works (link to a help sheet)
```

### Member page

```
Name, email, role and status badges
They can open: Home, Chats, Tasks…  (plain sentence)
What they can do    [chips]  →  shows what will change, then asks
Chats               [list, add several]
Departments         [list, add several]
Advanced: role, job title, single permissions, one-chat permissions
Deactivate (red, at the bottom, asks first)
```

### Route compatibility

| Route | Plan |
|---|---|
| All 31 current screens | Kept at the same address |
| `/tasks` | Adds optional `?view=` and `?due=` so Home can link to the right list; no value means My tasks |
| `/admin/groups` | Address kept, label becomes "Manage chats" |
| `/approvals` | Kept |
| `/profile/preferences` | Kept |

---

## 8. Functionality preservation matrix

**Testing shorthand**
- **Jest:** existing unit and component suites.
- **RLS:** `npm run test:db`, which must pass unchanged.
- **Manual:** a step in `docs/TESTING.md`, to be run as owner, administrator, manager and member.

### Sign-in and account

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Email and password sign-in | `/sign-in` | Invited | Same | None | Jest, Manual |
| Show or hide password | `/sign-in` | Invited | Same | None | Manual |
| Reset link | `/forgot-password` | Anyone | Same | None | Manual |
| Set new password | `/account/reset-password` | Link holder | Same | None | Manual |
| Accept invitation | `/account/accept-invitation` | Invitee | Same + step indicator | Clearer | Manual |
| Forced password change | Gate | Flagged | Same | None | RLS, Manual |
| Waiting and deactivated pages | Gate | Those accounts | Same | None | Manual |
| Sign out | Sidebar, More, Security, lock screen | Everyone | Same + confirmation | One more tap | Manual |
| Sign out of all devices | Security | Everyone | Same | None | Manual |

### App lock

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Mandatory PIN setup | Gate | Everyone | Same + step indicator | Clearer | Jest, RLS |
| Unlock with PIN | Lock screen | Everyone | Same | None | Jest, RLS |
| Biometric unlock | Lock screen | Available devices | Same | None | Manual (device) |
| Turn biometrics on or off | Setup, Security | Everyone | Same | None | Manual |
| Change PIN | Security | Everyone | Same | None | RLS |
| Lock now | Security | Everyone | Same | None | Manual |
| Forgot PIN | Lock screen | Everyone | Same | None | RLS |
| Remove a browser | Security | Everyone | Same, friendlier label | None | Manual |
| Auto-lock after 10 minutes | Global | Everyone | Same | None | Jest |

### Home

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Greeting and date | Top | Everyone | Same | None | Manual |
| Attention summary | Today card | `tasks.read` or `approvals.read` | "Needs you" chips | Fewer layers | Jest (stats), Manual |
| Overdue and due-soon counts | Tiles → Calendar | `tasks.read` | Chips → filtered Tasks | Direct route, fixes no-access case | Manual with Tasks but not Calendar |
| To approve count | Tile → Approvals | `approvals.read` | Chip → To approve | Direct route | Manual |
| New task shortcut | Today card | `tasks.create` | Same | None | Manual |
| Your week: percent, chart, open by status | Second card | `tasks.read` | Same content, lower on the page | Moves | Jest (stats) |
| Waiting for your approval | Section | `approvals.read` | Same | None | Manual |
| Assigned to me | Section | `tasks.read` | "My tasks", higher | Moves up | Manual |
| Unread chats | Section | `chat.read` | Same | None | Manual |
| Offline switch | First card | Owner, administrators | My account + banner (Q4) | Moves | RLS, Manual |

### Chats

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Chat list, unread, mentions | `/chats` | `chat.read`, members | Same | None | RLS, Manual |
| Search chat names and messages | `/chats` | Same | Same + jump to message | Better | RLS, Manual |
| New chat | `/chats`, `/admin/groups` | Owner, administrators | Both remain, one form, with people | Fewer steps | RLS, Manual |
| Read, load older | Conversation | Member + `chat.read` | Same + new-messages line | Better | RLS |
| Send, Enter or button | Composer | `chat.send` | Same | None | RLS, Jest |
| Attach file | Composer | `chat.send` | Same | None | Jest, RLS |
| Emoji | Composer | `chat.send` | Same | None | Manual |
| @mention | Composer | Members | Same + visible hint, any position | Easier | Manual |
| Reply | Message menu | `chat.send` | Same | None | Manual |
| Edit own, 15 minutes | Message menu | Author | Same | None | Jest, RLS |
| Delete message | Message menu | Owner, administrators in chat | Same, red style | Clearer | RLS |
| Retry failed send | Message | Author | Same | None | Manual |
| Make task from message | Message menu | `tasks.create` | Same wording fix | None | Manual |
| Open linked task | Message chip, menu | `tasks.read` | Same | None | Manual |
| View or download file | Message | Members | Same | None | RLS |
| Chat details | Info icon | Members | Same, renamed | None | Manual |
| Edit name, description, department | Chat details | Owner, administrators | Same | None | RLS |
| Export chat | Chat details | Owner, administrators in chat | Same, under a clear heading | Moves slightly | RLS |
| Archive, unarchive | Chat details | `chat.manage_groups` or admin | Same | Moves slightly | RLS |
| Add, remove members | Chat details | `chat.manage_members` or admin | Same + add several | Fewer steps | RLS |
| Split view on wide screens | `/chats` layout | Everyone with chats | Same | None | Manual |

### Tasks

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Mine | Segment | `tasks.read` | "My tasks" + unassigned private tasks | Fixes lost tasks | Jest, Manual |
| To approve | Segment | `approvals.read` | Same, with inline decisions | Better | Manual |
| I asked others | Segment | `tasks.assign` | "Assigned by me" in More views | One more tap | Manual |
| Chat tasks | Segment | `tasks.read` | More views | One more tap | Manual |
| Done | Segment | `tasks.read` | More views | One more tap | Manual |
| Repeating | Segment | `tasks.read` | More views | One more tap | Manual |
| Search, status, priority, sort | Header, sheet | `tasks.read` | Same where they work | Removes dead controls only | Manual per view |
| Create with title, people, due | Form | `tasks.create` | Same + due shortcuts | Fewer steps | Jest, RLS |
| Description, chat, priority, checklist | More details | `tasks.create` | Same | None | Manual |
| Several assignees, lead | People picker | `tasks.assign` | Same | None | RLS |
| Repeat | Form | `tasks.create` | One row that expands | Less space | Jest, RLS |
| Edit | Task page | Manager rules | Same | None | RLS |
| Delete | Task page | `tasks.delete` | Same | None | RLS |
| Next step | Task page | Rule-based | Same | None | Jest |
| Change status | Sheet | Rule-based | Same | None | Jest, RLS |
| Status in Edit form | Edit form | Rule-based | Same unless Q11 removes it | None | Jest |
| Reopen | Task page | Rule-based | Same | None | Jest |
| Ask for approval | Task page | Assignee | Same | None | RLS |
| Approve, send back | Task page, Approvals | Approver | Same | None | RLS |
| Checklist | Task page | Rule-based | Same | None | RLS |
| Comments | Task page | Task viewers | Same | None | RLS |
| Approval history | Task page | Task viewers | Same | None | Manual |
| Source message link | Task page | Task viewers with chat access | Same + jump to message | Better | Manual |
| Repeating: this task or future | Edit | Managers | Same | None | Jest, RLS |
| Repeating: manage, stop | Series page | Managers | Summary first, then edit | One more tap to edit | RLS |
| Repeating: error notice | Series page | Managers | Same | None | Manual |

### Calendar, Approvals, Notifications

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| My tasks / Everything | Calendar | `calendar.read` + `tasks.read` | Same | None | RLS |
| Week navigation, jump to today | Calendar | Same | Same | None | Jest (dates) |
| Overdue, day and agenda lists | Calendar | Same | Same, one empty message | Calmer | Manual |
| Approval queue with inline decisions | `/approvals` | `approvals.read` | Same | None | RLS |
| Decided history | `/approvals` | `approvals.read` | Same, renamed History | None | Manual |
| All / Unread | Notifications | `notifications.read` | Same | None | Manual |
| Mark read, unread, all | Notifications | Same | Same, clearer control | None | Manual |
| Open target | Notifications | Same | Same | None | Manual |
| Counts on bell, More, sidebar | Shell | Same | Same; More count per Q9 | Clearer | Manual |

### Personal

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Photo: upload, change, remove | My account | Everyone | Same | None | Jest |
| Display name | My account | Everyone | Same | None | Manual |
| What you can do | My account | Everyone | Same, lower on page | Moves | Manual |
| Light, dark, system | Preferences | Everyone | Same | None | Jest |
| Color theme | Preferences | Everyone | Same | None | Jest |
| Notification types | Preferences | Everyone | Same, higher | Moves up | Manual |
| Time zone notice | Preferences | Everyone | Same | None | Manual |
| Change password | Security | Everyone | Same (Q8) | None | Manual |

### Administration

| Feature | Current location | Who | Proposed | Impact | Test |
|---|---|---|---|---|---|
| Admin home | `/admin` | Any `admin.*` | Same, grouped | None | Jest |
| Member counts | Stat cards | `admin.members.read` | One-line summary + view counts | Less space | Jest |
| How access works | Card | Same | Help sheet | One more tap | Manual |
| Views, search, department filter, sort, paging | Members | Same | Same | None | Jest |
| Quick role and status sheet | "…" on row | Update or deactivate rights | Same | None | RLS |
| Pending invitations, cancel | Bottom of Members | `admin.members.invite` | Under "Waiting" | Easier to find | RLS |
| Invite with all options | `/admin/members/invite` | Invite right | Same, some under More options | Fewer visible at first | RLS |
| Role | Member page | Update right, gates | Same, under Advanced (Q5) | One more tap | RLS |
| Job title | Member page | Update right | Same, under Advanced | One more tap | Manual |
| Activate, deactivate | Member page, sheet | Deactivate right | Same | None | RLS |
| What they can use summary | Member page | Read right | Same, first | None | Jest |
| Access sets | Member page, invite | Permission right | Exact change after preview (Q1) | Behavior change, approved only | Jest, RLS |
| Single permissions | Customize | Permission right | Same | None | RLS |
| One-chat permissions | Customize | Permission right | Same | None | RLS |
| Member's chats, departments | Member page | Groups or departments right | Same + confirmation | One more tap | RLS |
| Departments: create, edit, archive, people | `/admin/departments` | `admin.departments.manage` | Same + confirm archive | One more tap | RLS |
| All chats, archived chats | `/admin/groups` | `admin.groups.manage` | Same, renamed | None | RLS |
| Online now | `/admin/active-users` | Owner, administrators | Same, renamed | None | RLS |
| Backup, restore, undo | `/admin/chat-backup` | Owner, administrators | Same | None | Jest, RLS |
| Audit log | `/admin/audit-log` | `admin.audit.read` | Same + more filters | Better | Jest |

### Platform protections

| Protection | Today | Proposed | Test |
|---|---|---|---|
| RLS and server authorization | Enforced in database | Unchanged | RLS |
| Workspace owner protection | Server and UI | Unchanged | RLS |
| Delegation: give only what you hold | Server and UI | Unchanged | RLS |
| Department grants nothing | Server | Unchanged | RLS |
| Neutral no-access pages | `Guard.tsx` | Unchanged | Jest |
| Audit entries | Triggers and functions | Unchanged, except an access-set change writes its normal grant and revoke entries | RLS |
| Deep links | All routes | Unchanged, `?view=` added | Manual |

---

## 9. Prioritized task list

**Effort:** Small (hours), Medium (about a day), Large (several days).

**Approval key**
- **Standard:** covered by approving the phase.
- **Decision:** needs the numbered answer in §11 first.

### P0: Critical (misleading on access, or can lose track of work)

#### S-01 · Access sets must do what they say
- **Page:** Member detail. **Class:** Workflow, Security-sensitive. **Effort:** Medium. **Approval:** Decision Q1.
- **Evidence:** `admin/members/[userId].tsx:119-131`. Checked in code; not clicked live, because it would change a real person's access.
- **Issue:** choosing a smaller set removes nothing but shows "Basic member access applied". An administrator may believe access was reduced.
- **Change:** preview exactly what will be added and removed, ask, then do that. If you prefer add-only, change the toast to say nothing was removed.
- **Benefit:** access changes can be trusted.
- **Preserved:** single and per-chat permissions are untouched; server delegation rules still decide.
- **Risks:** removes permissions, so it needs care with partial failures and scoped grants. Only org-wide grants are affected.
- **Test:** Team lead → Basic member removes the extras after confirming, audit shows each change, and the badge updates. An inviter can't remove what they may not manage.

#### S-02 · Correct the privacy and administrator statements
- **Page:** Invite, Members, Member detail, Chat details, Administration, Manage chats. **Class:** UI-only, Security-sensitive. **Effort:** Small. **Approval:** Decision Q2.
- **Evidence:** "They still only read chats they belong to" (`members/index.tsx:422`, `invite.tsx:139,234`, `[userId].tsx:492`); "only members see this chat" (`GroupSettings.tsx:119`); "Nobody sees…" (`admin/index.tsx:72`); `admin/groups/index.tsx:38`.
- **Issue:** administrators can join any chat without an audit entry and can back up all chats. These sentences understate that, including in the dialog that makes someone an administrator.
- **Change:** one accurate sentence, reused everywhere, in wording you approve.
- **Benefit:** people get a true picture of privacy, and administrators are granted power knowingly.
- **Preserved:** wording only. Access rules don't change.
- **Risks:** the honest wording may prompt questions; that's your call.
- **Test:** a search finds no remaining old wording, and each location shows the approved sentence.

#### S-03 · Private tasks with nobody assigned disappear
- **Page:** Tasks. **Class:** Workflow, Technical. **Effort:** Small. **Approval:** Decision Q6.
- **Evidence:** `features/tasks/api.ts:50-54`. Checked in code; not created live, to avoid adding data.
- **Issue:** clearing "Who's doing it" on a private task means it appears in no list. It can be found only through a link, or the Calendar's Everything view if it has a due date.
- **Change:** include your own unassigned private tasks in My tasks with a "Nobody yet" label.
- **Benefit:** nothing gets lost.
- **Preserved:** the filter is a list convenience; RLS still decides what's visible.
- **Risks:** low. Check the Home "Assigned to me" title if it includes these.
- **Test:** create such a task, then see it in My tasks. Other people still can't see it.

#### S-43 · Never say "all caught up" when loading failed
- **Page:** Home. **Class:** Workflow. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `home.tsx:134-138,144`. Checked in code; the failure was not provoked live.
- **Issue:** if tasks or approvals fail to load, for example with no connection, the counts become zero and the card says "You're all caught up". Someone could miss overdue work.
- **Change:** show "Couldn't check your tasks" with Try again.
- **Benefit:** the summary can be trusted.
- **Preserved:** all normal behavior.
- **Risks:** none.
- **Test:** block the network, then see the failure message rather than the caught-up message.

### P1: High impact

#### S-04 · Confirm before removing someone from a chat on their page
- **Page:** Member detail. **Class:** Workflow. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `[userId].tsx:377-381` removes at once; `GroupSettings.tsx:216-231` asks first.
- **Issue:** one tap removes access, with no warning.
- **Change:** reuse the same dialog. Do the same for one-chat permissions and departments (lighter wording).
- **Benefit:** fewer accidents. **Preserved:** same action, one more tap.
- **Risks:** none. **Test:** both routes ask, and Cancel changes nothing.

#### S-05 · Put work first on Home
- **Page:** Home. **Class:** UI-only. **Effort:** Medium. **Approval:** Decision Q5.
- **Evidence:** measured: "Assigned to me" at 971 px (375 × 812), 1,170 px (320 × 640). `home.tsx:51-67`.
- **Issue:** a report comes before the work.
- **Change:** replace the tiles with "Needs you" chips. Order: To approve, My tasks, Unread chats, Your week.
- **Benefit:** the answer to "what do I do now?" is on the first screen.
- **Preserved:** all numbers and charts remain on Home.
- **Risks:** some people may like the chart on top; test with teammates.
- **Test:** at 375 × 812 the first task or approval is visible without scrolling.

#### S-06 · Move the Offline switch; show a banner only while offline
- **Page:** Home, My account. **Class:** UI-only. **Effort:** Small. **Approval:** Decision Q4.
- **Evidence:** `home.tsx:51`, `availability.tsx:105-140`.
- **Issue:** a rarely used switch takes the top of Home.
- **Change:** a banner with "Go online" on Home while offline; the switch in My account.
- **Benefit:** Home stays about work, and the state is impossible to miss when it matters.
- **Preserved:** all behavior, and server rules.
- **Risks:** harder to find, so the banner and My account row must be clear.
- **Test:** an admin can go offline from My account and return from Home. A non-admin never sees it.

#### S-07 · Three visible task views, the rest one tap away
- **Page:** Tasks. **Class:** UI-only, Technical. **Effort:** Medium. **Approval:** Decision Q3.
- **Evidence:** 3 of 6 views fully visible at 375 px; `tasks/index.tsx:76-83,63`.
- **Issue:** choices are hidden off-screen and can't be linked to.
- **Change:** My tasks, To approve (when allowed), More views. Add `?view=`.
- **Benefit:** obvious default; deep links work.
- **Preserved:** all six views.
- **Risks:** one more tap to Done and Chat tasks. Remember the last view.
- **Test:** each view is reachable on a 320 px phone, and `/tasks?view=completed` opens Done.

#### S-08 · Show only controls that work
- **Page:** Tasks. **Class:** UI-only, Technical. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `tasks/index.tsx:104-115,193`, `api.ts:56`; confirmed live on Repeating.
- **Issue:** search and filters silently do nothing.
- **Change:** hide them on Repeating. Hide Status on To approve.
- **Benefit:** the page behaves as it looks.
- **Preserved:** nothing that works is removed.
- **Risks:** none. **Test:** every visible filter changes the results in every view.

#### S-09 · Home counts open the right list
- **Page:** Home, Tasks. **Class:** Technical, Workflow. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `home.tsx:154,157`; `calendar.tsx:174` needs a permission the tile doesn't check.
- **Issue:** the wrong destination, and possibly a no-access page.
- **Change:** add a Due filter (Overdue, Due soon) to Tasks. Tiles open it.
- **Benefit:** fewer steps, no dead ends.
- **Preserved:** Calendar is unchanged.
- **Risks:** the filter's definition must match the count. **Test:** the count equals the list length, and a user without Calendar reaches the list.

#### S-10 · One approvals experience
- **Page:** Approvals, Tasks, Home. **Class:** Workflow. **Effort:** Medium. **Approval:** Decision Q3.
- **Evidence:** `approvals.tsx:129-153`, `tasks/index.tsx:78`.
- **Issue:** two different lists for one job.
- **Change:** share one card with inline Approve and Send back in both. Keep `/approvals` with History.
- **Benefit:** the same behavior wherever you start.
- **Preserved:** all entry points and history.
- **Risks:** low. **Test:** approve from each entry point, and non-approvers are still refused by the server.

#### S-11 · Simplify the task form
- **Page:** New / edit task. **Class:** UI-only, Workflow. **Effort:** Medium. **Approval:** Standard (Q11 for Status).
- **Evidence:** `TaskForm.tsx:59-65,112,129,130-134,159,171-178,229`.
- **Issue:** see §3.
- **Change:**
  - One "Repeat: Does not repeat" row that expands.
  - Today, Tomorrow and Next week shortcuts beside Due.
  - "No chat (private)" label.
  - A notice when a chat change removes people.
  - Ask before discarding typed work.
- **Benefit:** faster and fewer surprises.
- **Preserved:** every field and rule.
- **Risks:** shortcut times need a sensible default; choose end of working day (Q11).
- **Test:** all fields can still be set, and existing form behavior passes.

#### S-12 · Stopping a repeating task always asks
- **Page:** Repeating task. **Class:** Workflow. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `[seriesId].tsx:76-78`.
- **Issue:** choosing "Does not repeat" and saving stops the series with no warning, and the toast says "Changes saved for future tasks".
- **Change:** use the same confirmation, and an accurate toast.
- **Benefit:** no accidental stops.
- **Preserved:** both ways of stopping.
- **Risks:** none. **Test:** both routes confirm, and the toast says it stopped.

#### S-13 · Repeating task opens on a summary
- **Page:** Repeating task. **Class:** UI-only, Workflow. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `[seriesId].tsx:58-87`.
- **Issue:** a form is the first thing you see, and you can't see the tasks it made.
- **Change:** summary, next date, recent tasks, then Edit schedule and Stop.
- **Benefit:** calm default, safer edits.
- **Preserved:** all edit options, one tap away.
- **Risks:** a small query for recent tasks. **Test:** edit and stop still work, and recent tasks respect RLS.

#### S-14 · Members list first
- **Page:** Members. **Class:** UI-only. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** first person at 935 px (375 × 812); `members/index.tsx:119-262,311`.
- **Issue:** people are buried; "pending" means two things; invitations are at the bottom.
- **Change:** title "Members", one-line summary, "Waiting" view combining invited and to-activate, list, then a "How access works" link. Keep Departments in the admin list and as a small link.
- **Benefit:** the page's main job is immediately available.
- **Preserved:** every count and action.
- **Risks:** combining two lists needs care with different actions per row. **Test:** first person visible without scrolling; cancel and activate both work.

#### S-15 · Explain access plainly
- **Page:** Member detail, Invite. **Class:** UI-only, Security-sensitive. **Effort:** Medium. **Approval:** Decision Q5.
- **Evidence:** `[userId].tsx:167-179,215-270`; `admin/components.tsx:110-113`.
- **Issue:** Role, access set and permissions look like three competing controls. "Manager" looks powerful and does nothing by itself.
- **Change:** first line: "They can open…". Then "What they can do". Role goes under Advanced with a one-line explanation. Do **not** merge roles or change what any role grants.
- **Benefit:** administrators choose by outcome.
- **Preserved:** every control; RLS unchanged.
- **Risks:** moving Administrator under Advanced could hide it; keep a clear line and its confirmation dialog.
- **Test:** all roles can still be set by those allowed. `rls.sql` passes unchanged.

#### S-16 · Organize Member detail
- **Page:** Member detail. **Class:** UI-only. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `[userId].tsx:153-469`; ghost versus red deactivate at `:198` and `members/index.tsx:479`.
- **Issue:** one long page with mixed importance and inconsistent danger styling.
- **Change:** summary, What they can do, Chats, Departments, Advanced, then a red Deactivate at the bottom.
- **Benefit:** scan and act faster, fewer mistakes.
- **Preserved:** every action.
- **Risks:** none. **Test:** all actions available per role; deactivate still confirms.

#### S-17 · Shorten Invite
- **Page:** Invite. **Class:** UI-only, Workflow. **Effort:** Medium. **Approval:** Standard (Q5 for labels).
- **Evidence:** `members/invite.tsx:116-229`.
- **Issue:** a long form with the important choices spread out.
- **Change:** Email, What can they do?, Which chats?, then More options: job title, role, departments, single permissions.
- **Benefit:** a default invite takes 3 choices.
- **Preserved:** every field and the administrator confirmation.
- **Risks:** making someone an administrator takes one more tap, which is acceptable for a high-impact action. **Test:** all options reachable; delegation limits unchanged.

#### S-18 · New chat includes people, one form everywhere
- **Page:** Chats, Manage chats. **Class:** Workflow, Technical. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `ChatList.tsx:170-211`, `admin/groups/index.tsx:85-136`.
- **Issue:** an empty chat with no prompt, and two different forms.
- **Change:** one shared form with an optional people picker and Department for those allowed. An empty chat prompts "Add people".
- **Benefit:** one step instead of many.
- **Preserved:** both entry points.
- **Risks:** adding several people isn't one transaction; report anyone not added. **Test:** a non-admin still can't create a chat, and partial failure is reported.

#### S-19 · Tidy Chat details
- **Page:** Chat details. **Class:** UI-only, Workflow. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `GroupSettings.tsx:122-168,176-203,216-231`.
- **Issue:** see §3.
- **Change:** add several people at once; "Leave this chat" for yourself; put Export and Archive under a "More" heading, with one line on export versus backup.
- **Benefit:** clearer actions.
- **Preserved:** every action and permission check.
- **Risks:** low. **Test:** per-role availability matches today.

#### S-20 · Search and links go to the message
- **Page:** Chats, Task detail, Notifications. **Class:** Technical. **Effort:** Large. **Approval:** Standard.
- **Evidence:** `ChatList.tsx:152`, `[taskId].tsx:171`, `notifications.tsx:63`.
- **Issue:** you land in the chat and must hunt.
- **Change:** load around that message and highlight it. Show a plain notice if it's gone or not visible.
- **Benefit:** finding things works as people expect.
- **Preserved:** existing behavior as a fallback.
- **Risks:** the list is paginated and inverted, so this is the most technical change here. **Test:** jump to a message older than the first page, and to a deleted message.

#### S-21 · Sign out asks first
- **Page:** Sidebar, More. **Class:** Workflow. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `AppShell.tsx:200`, `more.tsx:61`, `profile/security.tsx:49`.
- **Issue:** one tap, next to Collapse in the sidebar; it costs a password and PIN to return.
- **Change:** a short confirmation and consistent styling. The lock screen stays direct, since that's deliberate.
- **Benefit:** fewer accidental sign-outs. **Preserved:** every entry point.
- **Risks:** none. **Test:** each entry point confirms and works.

#### S-22 · Correct the Security page
- **Page:** Security. **Class:** UI-only, Security-sensitive (question only). **Effort:** Small. **Approval:** Decision Q8.
- **Evidence:** `profile/security.tsx:26-38`.
- **Issue:** a hint about the current password on a form that doesn't ask for one. Separately, changing the password doesn't require the current one; the app lock reduces this risk.
- **Change:** remove the hint. Whether to require the current password is your decision. This audit changes nothing there.
- **Benefit:** no confusing text. **Preserved:** all functions.
- **Risks:** none for the wording. **Test:** recovery from sign-in still works.

#### S-23 · Every save confirms
- **Page:** Across the app. **Class:** UI-only. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** silent saves at `[userId].tsx:175,191,304,405`; `approvals.tsx:137`; `GroupSettings.tsx:92-98,195`; `departments.tsx:90`; toast used in only 10 files.
- **Issue:** people can't tell whether something worked.
- **Change:** a short toast for every successful write; errors stay inline as they are.
- **Benefit:** confidence.
- **Preserved:** no behavior change.
- **Risks:** too many toasts on rapid toggles; show one per action. **Test:** each write shows success or a specific error.

#### S-24 · Finish the vocabulary
- **Page:** Across the app. **Class:** UI-only. **Effort:** Medium. **Approval:** Standard (Q4, Q5, Q7 for three labels).
- **Evidence:** §5. The department reminder appears at `admin/index.tsx:29`, `admin/departments.tsx:39,170`, `[userId].tsx:419`, `invite.tsx:203`, `admin/groups/index.tsx:133`, `GroupSettings.tsx:119` and `admin/components.tsx:160`.
- **Issue:** several words per idea, and one reminder repeated until people stop reading it.
- **Change:** apply §5 and add a test that fails if retired words return in visible text. Keep the department reminder where the choice is made: Departments and Invite.
- **Benefit:** less to learn.
- **Preserved:** wording only. Internal names, routes and permission keys stay as they are.
- **Risks:** tests that match old text need updating. **Test:** a search finds no retired wording.

#### S-25 · Clearer notifications
- **Page:** Notifications, Preferences. **Class:** UI-only. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `notifications.tsx:118-126,187-192`, `notifications/api.ts:19-28`.
- **Issue:** ambiguous icon, no date groups, one type can't be turned off.
- **Change:** a labeled read control or swipe, group by Today / Yesterday / Earlier (B15), add "Repeating tasks" to Preferences.
- **Benefit:** faster triage.
- **Preserved:** everything.
- **Risks:** a new preference key needs a server check. **Test:** groups correct across a day boundary; the new setting works.

#### S-26 · Calmer Calendar
- **Page:** Calendar. **Class:** UI-only, Workflow. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `calendar.tsx:134-165,58`; seen live.
- **Issue:** three stacked empty messages; no add action; a hidden 14-day limit.
- **Change:** one empty message; subtitle "Task deadlines"; "Add a task for this day" prefilled; show how far the list goes, with a "Show later" option.
- **Benefit:** clear purpose and a next step.
- **Preserved:** all controls.
- **Risks:** low. **Test:** the empty state shows once; a new task from a day has that due date.

#### S-27 · Accessibility fixes
- **Page:** Across the app. **Class:** Technical. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** measured live: title always "Daymark"; 3 `h1` on task detail; no `main`; view switcher 34 px.
- **Issue:** see §6.
- **Change:** page titles, heading levels, one main region, 44 px hit areas.
- **Benefit:** better for screen readers and easier tapping.
- **Preserved:** same look.
- **Risks:** heading changes touch shared components; test both platforms. **Test:** automated check plus one NVDA pass.

### P2: Useful

#### S-28 · Destructive menu rows look destructive
- **Page:** Message menu and other lists. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `Layout.tsx:306`; seen live.
- **Issue:** Delete looks like Reply.
- **Change:** add a `destructive` option to `ListRow`.
- **Benefit:** fewer mistakes. **Preserved:** same action.
- **Risks:** none. **Test:** contrast test passes; Delete is visibly different.

#### S-29 · Quieter message actions
- **Page:** Conversation. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `chats/[groupId]/index.tsx:456-460`.
- **Issue:** "…" beside every message adds noise.
- **Change:** desktop shows it on hover and keyboard focus. Phones keep long-press and show "…" on the tapped message.
- **Benefit:** calmer conversations.
- **Preserved:** every action stays reachable, including by keyboard.
- **Risks:** discoverability on phones; check with teammates before finalizing. **Test:** all actions reachable by touch, mouse, keyboard and screen reader.

#### S-30 · Easier mentions and catching up
- **Page:** Conversation, Composer. **Class:** Workflow, Technical. **Effort:** Medium. **Approval:** Standard.
- **Evidence:** `Composer.tsx:103,230-232`.
- **Issue:** hidden @ knowledge, end-of-text only, no marker for new messages.
- **Change:** visible hint, mentions anywhere, "New messages" line from the last-read marker.
- **Benefit:** everyday chat is easier.
- **Preserved:** all behavior.
- **Risks:** the Offline read cap must be respected. **Test:** mention mid-sentence notifies; the line appears at the right place, including after Offline mode.

#### S-32 · Reorganize Look & notifications
- **Page:** Preferences. **Class:** UI-only. **Effort:** Small. **Approval:** Decision Q10.
- **Evidence:** live screenshot; `profile/preferences.tsx:169-214`.
- **Issue:** themes push notification choices down.
- **Change:** put Notifications first, or split into two rows on My account while keeping the route.
- **Benefit:** the more useful setting comes first.
- **Preserved:** all options.
- **Risks:** none. **Test:** all options work and the route still opens.

#### S-33 · Reorder My account
- **Page:** My account. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `profile/index.tsx:70-117`.
- **Issue:** settings links come after a long list.
- **Change:** photo and name, settings links, then What you can do.
- **Benefit:** faster to settings. **Preserved:** all content.
- **Risks:** none. **Test:** all links work.

#### S-34 · Setup progress
- **Page:** Invitation, app lock setup. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `account/accept-invitation.tsx`, `applock/AppLock.tsx:400-452`.
- **Issue:** new people don't know how long setup takes.
- **Change:** "Step 2 of 3".
- **Benefit:** confidence. **Preserved:** all steps.
- **Risks:** biometrics isn't always offered, so the count must adapt. **Test:** correct count with and without biometrics.

#### S-37 · Complete the Audit log filters
- **Page:** Audit log. **Class:** UI-only, Technical. **Effort:** Small to Medium. **Approval:** Standard.
- **Evidence:** `admin/audit-log.tsx:16-26`, `features/admin/audit.ts:79-88`.
- **Issue:** deletions, backups and repeating tasks have no filter; 9 filters scroll sideways.
- **Change:** a filter sheet with these types, plus person and date.
- **Benefit:** finds "who deleted that?" quickly.
- **Preserved:** all entries.
- **Risks:** the server query must keep RLS. **Test:** each filter shows the right entries.

#### S-39 · Safer Departments
- **Page:** Departments. **Class:** Workflow. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `admin/departments.tsx:41,104-108,117-171`.
- **Issue:** Archive has no confirmation; a mix of instant and Save in one sheet.
- **Change:** confirm Archive; "New department"; say which parts save immediately, or move people to their own area.
- **Benefit:** fewer surprises. **Preserved:** all functions.
- **Risks:** none. **Test:** archive confirms; changes persist as stated.

#### S-40 · Group Administration
- **Page:** Administration. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `admin/index.tsx:15-70`.
- **Issue:** a flat list mixing people, chats and monitoring.
- **Change:** People, Chats, Monitoring headings; "Manage chats".
- **Benefit:** quicker to scan.
- **Preserved:** same rows, same checks.
- **Risks:** none. **Test:** row visibility per permission matches today.

#### S-42 · Empty Home for new members
- **Page:** Home. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `home.tsx:68-73,255`.
- **Issue:** new people see zeros and little guidance.
- **Change:** short hints based on what they're allowed to do, such as "Open your chats" or "Create your first task".
- **Benefit:** a clear first action. **Preserved:** all content.
- **Risks:** hints must respect permissions. **Test:** each access set sees only actions it can do.

### P3: Polish

#### S-31 · Correct plurals
- **Page:** Departments, Manage chats, Conversation. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** "1 people" seen live at `admin/departments.tsx:66`; `admin/groups/index.tsx:65`; `chats/[groupId]/index.tsx:145`.
- **Issue and change:** use singular at 1. **Benefit:** polish. **Preserved:** yes. **Risks:** none. **Test:** counts of 1 and 2 read correctly.

#### S-35 · Friendlier device list
- **Page:** Security. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `AppLockSettings.tsx:97`.
- **Issue and change:** show the browser name and last used date first, with the address secondary. **Benefit:** less technical. **Preserved:** Remove and the address. **Risks:** none. **Test:** Remove still works.

#### S-36 · Sign-in wording
- **Page:** Invalid invitation. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `account/accept-invitation.tsx:28` leads to `forgot-password.tsx:36`.
- **Issue and change:** align "Set my password" with the destination's title. **Benefit:** no surprise. **Preserved:** yes. **Risks:** none. **Test:** read through the path.

#### S-38 · Shorter backup text
- **Page:** Chat backup. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `admin/chat-backup.tsx:48-51,129-132`.
- **Issue and change:** shorter paragraphs, one line on Export versus Backup. Keep the private-chat statement. **Benefit:** easier to read. **Preserved:** all safeguards. **Risks:** none. **Test:** key facts still stated.

#### S-41 · Tab highlight follows you
- **Page:** Shell. **Class:** UI-only. **Effort:** Small. **Approval:** Standard.
- **Evidence:** `AppShell.tsx:262-263`.
- **Issue and change:** opening Notifications from the bell keeps your current tab highlighted, or highlights none. **Benefit:** you always know where you are. **Preserved:** yes. **Risks:** low. **Test:** bell from each tab, then back.

---

## 10. Phased implementation roadmap

Each phase ends with typecheck, lint, format, Jest, `npm run test:db`, a web build, and the Manual steps for what changed. Nothing starts without your approval of that phase. Phases are ordered by dependency: decisions first, trust next, then wording, because later screens reuse the wording.

| Phase | Goal | Tasks | Depends on |
|---|---|---|---|
| **0. Decisions and evidence** | Answer §11. Watch 2 teammates use the app, one non-technical | No code | You |
| **1. Trust** | Nothing misleading on access; nothing lost | S-01, S-02, S-03, S-04, S-12, S-22, S-43 | Q1, Q2, Q6, Q8 |
| **2. Words and feedback** | One vocabulary, every save confirms | S-24, S-23, S-28, S-31, S-21, S-36 | Q4, Q5, Q7 |
| **3. Everyday screens** | Work first, simple Tasks | S-05, S-06, S-07, S-08, S-09, S-10, S-11, S-26, S-42 | Phase 2; Q3, Q4, Q5, Q11 |
| **4. Repeating tasks, chat, notifications** | Calm details, easier chat | S-13, S-18, S-19, S-20, S-25, S-29, S-30 | Phases 2 and 3 |
| **5. Administration** | People first, plain access | S-14, S-15, S-16, S-17, S-37, S-39, S-40 | Phases 1 and 2; Q5 |
| **6. Accessibility and polish** | Finish | S-27, S-32, S-33, S-34, S-35, S-38, S-41 | Phases 3 to 5; Q10 |
| **7. Verification** | Real people, real devices | Sessions with teammates, phone build, screen reader, larger data | You, a phone |

### Separated by type

| Type | Tasks |
|---|---|
| **UI-only** | S-02, S-05, S-06, S-14, S-16, S-22, S-23, S-24, S-25, S-28, S-29, S-31, S-32, S-33, S-34, S-35, S-36, S-38, S-40, S-41, S-42 |
| **Workflow** | S-01, S-03, S-04, S-10, S-11, S-12, S-13, S-17, S-18, S-19, S-21, S-26, S-30, S-39, S-43 |
| **Technical** | S-03, S-07, S-08, S-09, S-18, S-20, S-27, S-30, S-37 |
| **Security-sensitive: extra review** | S-01, S-02, S-15, S-22 |

**For security-sensitive tasks:** no migration or policy change is planned. If `S-01` needs one, I'll stop and ask first. `rls.sql` must pass unchanged, and each change is reviewed against `docs/SECURITY_MODEL.md`.

---

## 11. Unverified areas and decisions

### Not verified

| # | What | Why | How to close it |
|---|---|---|---|
| U1 | What a Member, Manager or chat-scoped user sees live | I used only the owner account. Their views are derived from code (`visibleNav`, `can()`, `taskAbilities`). | You have a "Sounak Test Account" (Manager). Sign in with it in another browser, or create a Member account, and walk J2, J3, J6. |
| U2 | How real people behave | No analytics, no user sessions. This is expert review, not user testing. B18 from the last audit is still open. | 30 minutes with 2 teammates, one non-technical. |
| U3 | Phones | Only the web build at phone sizes was run. Native keyboard, safe areas, biometrics, haptics and the date picker are not covered. | One development build. |
| U4 | Screen readers, 200% text, full keyboard use, focus inside dialogs | Labels and structure were checked by code and script, not with NVDA, VoiceOver or TalkBack. Keyboard use was checked only on Home. | One pass per platform. |
| U5 | Large amounts of data | Live data is tiny, so long lists, many chats and audit volume are not exercised. | Seed a separate test project. |
| U6 | Emails | No invitation or reset email was sent during this audit, to avoid outside messages. | Review in the Supabase dashboard. |
| U7 | Failure states live | Offline, load-failure and permission-denied screens were reviewed in code, not provoked. | Manual pass in Phase 7. |
| U8 | Flows with waiting items | No task was waiting for approval, and all your tasks were done, so those states came from code and earlier feature tests. | Covered by J5 and J6 with the test account. |
| U9 | Lock and setup screens | Not opened; they'd need your PIN. Reviewed in code and earlier live tests. | Manual, with you. |
| U10 | Tablet width | Layout rules reviewed in code. Live checks were at phone sizes and 1280 px. | Manual pass at 768 and 1024 px. |

### Side effects of this audit

Live inspection was read-only, with no form submitted and no setting changed. Normal app behavior still recorded your presence and may have updated the last-read marker for Demo Group when it was opened. `docs/DAYMARK_SIMPLICITY_AUDIT.md` is the only project file added.

### Assumptions

- "Non-technical" means comfortable with phone apps such as WhatsApp, but with no knowledge of permissions or software terms.
- Phones are the main device, as stated in earlier briefs.
- The glass, wallpaper and animation you asked for stay.
- Your earlier decisions stand, including mandatory app lock, unaudited admin joining and restore bringing back deleted messages.

### Decisions needed from you

| # | Question | Options | My recommendation |
|---|---|---|---|
| **Q1** | When an administrator picks a smaller access set, what should happen? | A: exact match, after showing what will be removed. B: stay add-only, with an honest message. | **A.** It matches what people expect. |
| **Q2** | What should people be told about chat privacy? | Proposed: "Only members see this chat in Daymark. Workspace administrators can join any chat and can include it in a backup." | Use this, or give me your wording. |
| **Q3** | Where should approvals live on phones? | A: Tasks → To approve is the main place, and More keeps History. B: keep both as they are, made consistent. | **A**, keeping `/approvals`. |
| **Q4** | Offline switch location and name? "Offline" also describes a lost connection. | Location: My account + banner, or stay on Home. Name: keep "Offline mode", "Do not disturb", or "Pause Daymark". | My account + banner. Name is your call; I lean toward **"Do not disturb"** since it describes what happens. |
| **Q5** | Access labels and the role? | Rename "Basic member" to "Everyday access"; "Reviewer" to "Approver"; keep Manager as a label and explain it; Home chart lower. | **Yes to all.** I won't merge or re-power any role. |
| **Q6** | Private tasks with nobody assigned? | A: show them in the creator's My tasks. B: require someone to be assigned on private tasks. | **A.** It preserves today's option. |
| **Q7** | Keep the name "Audit log"? | Keep, or "Change history". | **Keep** for administrators; its description becomes "Who changed what". |
| **Q8** | Should changing a password need the current password? | A: leave as is, protected by app lock. B: require it. | **B** is safer, but it's a security behavior change, so it's a separate approved task and not part of this simplification. |
| **Q9** | On phones, remove the second Notifications entry in More? The bell remains on every top-level screen. | Yes (More's badge shows approvals only), or keep both. | **Yes.** |
| **Q10** | Split "Look & notifications"? | A: Notifications first on one page. B: two separate rows. | **B**, keeping the existing address. |
| **Q11** | Task form details? | Due shortcuts default to end of working day: what time? Keep Status in the Edit form? | **5:00 PM**, your time zone. Keep Status for now. |
| **Q12** | Should email or push notifications be planned? They don't exist today, so people must open the app to learn anything. | Plan separately, or leave. | **Plan separately.** It's a new feature, not simplification, and needs a phone build. |
| **Q13** | Is a single search across chats, tasks and people wanted? | Plan separately, or leave. | **Leave for now**; fix jump-to-message first. |
| **Q14** | Can you arrange 30 minutes with 2 teammates? | Yes or no. | **Yes**, before Phase 3, as it could change the Home and Tasks plans. |

### Decisions recorded (2026-10-31)

**Approved scope:** Phases 1 to 6, in order, excluding anything that depends on Q5. Phases 0 and 7 aren't part of this work (Q14).

| # | Decision | Effect on the plan |
|---|---|---|
| Q1 | No | Access sets stay add-only. `S-01` becomes an honest message that says nothing was removed. |
| Q2 | Yes, keeping the name "Administrator" | "Only members see this chat in Daymark. The workspace owner and administrators can join any chat and can include it in a backup." The owner will revisit the role hierarchy later. |
| Q3 | Yes | Tasks → To approve is the main place. `/approvals` stays and keeps the history. |
| Q4 | OK | Switch moves to My account with a banner while it's on. The visible name becomes "Do not disturb". |
| Q5 | No, on hold until the owner explains | **Held:** `S-05` (Home order and chips) and `S-15` (role and access explanation), plus the labels "Everyday access", "Approver", "Access set" and "Customize individual permissions". `S-16` and `S-17` proceed without moving Role. |
| Q6 | Yes, and administrators see everyone's tasks | `S-03` proceeds. **New `S-44`:** the owner and administrators can view every task, including private ones, with its checklist and comments, read-only. |
| Q7 | Yes | Keep "Audit log"; its description becomes "Who changed what". |
| Q8 | Yes | `S-22` now adds a Current password field when changing a password. |
| Q9 | Yes | Notifications leaves More; the bell stays, and More's badge counts approvals only. |
| Q10 | Yes | Two rows on My account; `/profile/preferences` keeps working. |
| Q11 | No shortcuts, keep Status | `S-11` drops the due-date shortcuts and keeps Status in the Edit form. |
| Q12 | Push only | Push notifications to be planned separately, with no email. Not part of Phases 1 to 6. |
| Q13 | Not now | No global search. |
| Q14 | Not now | No sessions with teammates before implementation. |

### New task from the decisions

#### S-44 · The owner and administrators can view every task, read-only
- **Page:** Tasks, Task detail, Calendar. **Class:** Technical, Security-sensitive. **Effort:** Large. **Approval:** Approved through Q6.
- **Evidence:** today `task_visible_to` limits chat tasks to members and private tasks to the people on them (`supabase/migrations/20261027000002_security.sql:116-127`).
- **Change:** a separate read-only rule for `is_org_admin()` in their own workspace, covering tasks, checklists, comments and approval history. Update, delete and comment rules don't change. An "Everyone's tasks" view for them, and a clear read-only state on the task page.
- **Benefit:** administrators can oversee all work.
- **Preserved:** nobody else's access changes.
- **Risks:** private tasks are no longer fully private, so the wording must say so. Viewing isn't recorded in the audit log.
- **Test:** `rls.sql` proves an administrator can read but can't change, delete or comment on someone else's task, can't see another workspace's tasks, and that members gain nothing.

---

## 12. Implementation status (2026-10-31)

Sections 1 to 11 are the audit as proposed. This section records what was built.

### Done

| Phase | Tasks | Notes |
|---|---|---|
| **1. Trust** | S-01, S-02, S-03, S-04, S-12, S-22, S-43, S-44 | S-01 is the honest message (Q1). S-22 adds a Current password field (Q8). S-44 is migration `20261109000001_admin_task_oversight.sql`. |
| **2. Words and feedback** | S-21, S-23, S-24, S-28, S-31, S-36 | Without the labels held by Q5. `wording.test.ts` stops retired words returning. |
| **3. Everyday screens** | S-06, S-07, S-08, S-09, S-10, S-11, S-26, S-42 | S-11 without due-date shortcuts, keeping Status (Q11). Notifications left More (Q9). |
| **4. Repeating tasks, chat, notifications** | S-13, S-18, S-19, S-20, S-25, S-29, S-30 | |
| **5. Administration** | S-14, S-37, S-39, S-40; S-16 and S-17 in part | Role stays where it was in S-16 and S-17 (Q5). |
| **6. Accessibility and polish** | S-27, S-32, S-33, S-34, S-35, S-38, S-41 | S-32 is two rows (Q10). |

### Held for the owner

| Item | Waiting for |
|---|---|
| S-05: Home order and "Needs you" chips | Q5 |
| S-15: explaining Role and access sets | Q5, and the owner's later work on the hierarchy |
| The labels "Everyday access", "Approver", "Access set", "Customize individual permissions" | Q5 |
| Moving Role under Advanced or More options (S-16, S-17) | Q5 |
| Push notifications | Q12: push only, planned separately |
| Requiring the current password on the server | A Supabase setting, to test against recovery and invitation links first |

### Results

| Check | Result |
|---|---|
| `npx tsc --noEmit`, `npx expo lint`, `npm run format:check` | Pass |
| `npx jest` | 17 suites, 509 tests pass |
| `npm run test:db` | 313 security checks pass, including 26 new ones for view-only access |
| `npx expo export --platform web` | Pass |

### Checked in the running app (owner account)

Phone (375 and 320 px) and desktop (1280 px):
- **Tasks:** three views fit at both phone sizes; More views opens every view; addresses work; search and filters are gone from Repeating.
- **View-only:** another person's task shows "View only" with no Edit, Delete, status or comment controls. Everyone's tasks lists it.
- **Members:** the first person is at 277 px, down from 935 px. Waiting combines invited and to activate.
- **Confirmations:** removing from a chat, Leave chat, Sign out and Discard changes each ask first. Each was cancelled or used on unsaved work.
- **Do not disturb:** switched on from My account, the notice showed on Home, Turn off worked.
- **Chat:** a link to a message highlights it, and a missing one says so. The "…" appears on tap and on keyboard focus.
- **Also:** Administration groups, Notifications groups and labels, Look and Notifications as separate pages, Current password field, Audit log filters, one empty message on Calendar, page titles, one `h1` per page, a `main` region, no sideways scrolling on the pages measured, and no console errors in a fresh tab.

### Not checked in the running app

- **Member and Manager views.** The rules are proven by `rls.sql`, but nobody signed in as those roles.
- **Actions that would change real data or need a second person:** approving or sending back from the new card, creating a chat with people, adding several people, access set messages, the Repeating task summary and Edit schedule, a real password change, the "New messages" line, and turning off the new notification preference.
- **Jumping to a message more than 40 messages back.** The live chats have only a few messages.
- **Phones, screen readers, 200% text, and tablet width.**
