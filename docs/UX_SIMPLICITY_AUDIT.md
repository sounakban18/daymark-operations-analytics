# Daymark: Simplicity & Usability Audit

**Date:** 2026-10-28. **Status:** approved by the product owner and implemented on 2026-10-28. See "Implementation status" at the end.

**Audience:** a team with mixed technical skills. Daymark should feel obvious: one name for each thing, one clear next step on each screen, and nothing that needs a manual.

**Hard constraints for every recommendation:**

- Remove no capability.
- Change no permission.
- Leave all database security (RLS, guard triggers, Storage policies) untouched.
- Change presentation, wording, defaults and the order things appear in.

---

## 1. Scope and method

### What was inspected

- **All 33 route files** under `src/app` (29 user-facing screens), the shell (`src/components/AppShell.tsx`), guards, and every feature module (`src/features/*`).
- **Permissions:** the permission model (`src/lib/permissions.ts`) and the error mapping (`src/lib/errors.ts`).
- **Database:** the SQL guards and policies in `supabase/migrations` (to confirm what each role can actually do).
- **Visible text:** every label, title, empty state, confirmation and error string on each screen. Evidence is cited as `file:line`.
- **Live app:** the web build, signed in as the Platform Owner (verified in earlier sessions and today):
  - Home, Tasks (+ filter sheet), Task detail, Chat, Calendar, Profile, Preferences, Administration and Members;
  - at 375–430 px, tablet and 1280–1440 px;
  - in Daymark and YY themes, light and dark.

### Screen inventory

| Area | Screens (route) |
|---|---|
| Sign-in & account | Sign in `/sign-in`, Forgot password `/forgot-password`, Accept invitation `/account/accept-invitation`, Reset password `/account/reset-password`, Forced password change (gate), Waiting for activation / Deactivated (gate), Not found |
| Everyday work | Home `/home`, Chats `/chats`, Conversation `/chats/[id]`, Group info `/chats/[id]/info`, Tasks `/tasks`, New / edit task `/tasks/create`, Task `/tasks/[id]`, Calendar `/calendar`, Approvals `/approvals`, Notifications `/notifications`, More `/more` (phones) |
| Personal | Profile `/profile`, Preferences `/profile/preferences`, Security `/profile/security` |
| Administration | Admin home `/admin`, Members `/admin/members`, Invite `/admin/members/invite`, Member `/admin/members/[id]`, Departments `/admin/departments`, Groups `/admin/groups`, Manage group `/admin/groups/[id]`, Audit log `/admin/audit-log` |

### Could not be verified

These need the owner's help or a later phase.

| # | Not verified | Why | How to close it |
|---|---|---|---|
| U1 | What a **Member** or **Manager** actually sees and struggles with | The organization has one account (the owner). Role views were derived from code (`visibleNav`, `can()` checks), not observed. | Create two test accounts (a basic member and a manager) and run a 30-minute think-aloud session with two real teammates. |
| U2 | Real usage: which features are used, where people get stuck | No analytics, support tickets or user interviews exist. | Ask 3–5 teammates the questions in §10. |
| U3 | The invitation flow end to end | The `invite-member` Edge Function is not deployed (live endpoint returns 404). | Deploy it, then invite a test address. |
| U4 | Native iOS/Android | Only the web build was run. | Development build on one phone. |
| U5 | Screen readers and 200% text | Labels were checked in code, not with VoiceOver/TalkBack. | One manual pass per platform. |
| U6 | Behavior with many members, tasks and groups | The live data is tiny (1 member, 1 task, 2 groups). | Seed a staging copy. |
| U7 | Email content and timing (invites, resets) | Sent by Supabase Auth templates outside this repo. | Review the templates in the Supabase dashboard. |

---

## 2. Executive summary: the ten problems that matter most

1. **The same idea has several names.**
   - Approvals is variously:
     - "Approvals" and "sign-off" (`approvals.tsx:45`);
     - "To review" (`home.tsx:178`);
     - "Waiting for your review" (`home.tsx:289`);
     - "Needs my review" (`approvals.tsx:52`);
     - "Review requests" and "Review decisions" (`notifications/api.ts:25-26`);
     - "Submit for review" (`tasks/[taskId].tsx:339`).
   - A chat is a "Group", a "conversation" and a "Chat" (`ChatList.tsx:109,112,135`).
   - People learn the vocabulary instead of the job.
2. **The task screen offers too many equal-weight buttons.** A task can show "Mark complete", three "Move to …" buttons and "Submit for review" at once (`tasks/[taskId].tsx:275-281, 338`). Nothing tells the user which one is normal.
3. **"Mark complete" silently disappears when a reviewer is set** (`tasks/[taskId].tsx:278`), and only the assignee/creator gets "Submit for review" (`:298, :335`). A manager looking at such a task sees no way to finish it and no explanation.
4. **Giving someone access is the hardest thing in the app.** The member page has:
   - "Effective access", "Module access", "Apply starter set" and "Group-specific access";
   - 27 permission toggles, plus scoped grants, groups and departments (`admin/members/[userId].tsx`).
   - The concepts are right, but a non-technical admin needs **presets** ("Basic member", "Team lead", "Reviewer") with the toggles behind "Customize".
5. **On phones, Approvals is buried in "More"** (`AppShell.tsx:47`, `more.tsx`), and the More tab shows no count. People who must approve work can't see that anything is waiting.
6. **Creating a task shows 8 fields at once** (`TaskForm.tsx:79-170`), including Status, which is almost always "To do" for a new task, and "Group" with the option "Personal (no group)". Most tasks need three things: what, who, and when.
7. **Technical leftovers in the interface:**
   - "Department (label only)" (`GroupSettings.tsx:69`, `admin/groups/index.tsx:118`);
   - "FROM CHAT" in capitals (`tasks/[taskId].tsx:118`);
   - "All I can see" and "Calendar scope" (`calendar.tsx`);
   - audit entries built from table names, e.g. "updated organization members" (`audit-log.tsx:69`).
8. **The same settings sit in several places.**
   - Profile, Preferences and Security are reachable from the More page, the Profile page, the avatar and the sidebar footer (`more.tsx`, `profile/index.tsx:79-87`).
   - Notifications is reachable from both the bell and More.
   - Redundancy isn't harmful in itself, but the entries use different names and subtitles ("Theme, time zone, notifications" vs "Theme and notifications").
9. **Message actions hide behind a small "⋯"** (`chats/[groupId]/index.tsx:371`). Reply and "Create task from message", two of the most useful actions, are invisible until discovered.
10. **Role names are system names.** "Platform owner" and "Super admin" are shown to everyone on Profile (`profile/index.tsx:67`) without explanation. A teammate needs to know *what they can do*, not the internal role.

**What already works well (keep it):**

- The waiting-for-activation and deactivated screens are friendly and explain the next step.
- Empty states almost everywhere say what will appear and why.
- Destructive actions always confirm.
- Raw database errors never reach users (`errors.ts`).
- Permission-hidden actions stay hidden, rather than showing and then failing.

---

## 3. Cross-cutting recommendations

### 3.1 One vocabulary

Proposal: change only the labels. Routes, data and permissions stay the same.

| Concept | Current names (evidence) | Proposed single name | Notes |
|---|---|---|---|
| Asking someone to check finished work | Submit for review, review, sign-off, approvals | **Approval**: "Ask for approval", "Approve", "Send back" | "Request changes" → **"Send back"** (the comment stays required) |
| Work waiting for my decision | To review, Waiting for your review, Needs my review, Review requests | **"Waiting for my approval"** | Same label on Home, Approvals, notifications and badges |
| A private chat with its own members and tasks | Group, conversation, chat | **"Team chat"** in navigation, **"chat"** in sentences | e.g. "New team chat". Admin "Groups" page becomes **"Team chats"**. Data model unchanged. |
| Task not in any chat | "Personal (no group)" | **"Just me (private)"** | |
| Person responsible | Assignee | **"Who's doing it"** on forms, "Assigned to" when shown | |
| Status names | To do, In progress, Blocked, In review, Completed | Keep, but say **"Waiting for approval"** instead of "In review", and **"Done"** instead of "Completed" | Statuses in the database unchanged |
| Super admin / Platform owner / Manager / Member | Role names shown raw | Show **"Administrator"** (Super admin), **"Workspace owner"** (Platform owner); keep Manager and Member, each with a one-line "can do" sentence | Internal role values unchanged |
| Department | Department, "label only" | **"Department"**, with the fixed helper text "For organizing people. Doesn't change what anyone can see." | Remove "(label only)" everywhere |
| Module access / permissions | Module access, Effective access, starter set | **"What they can use"**, with presets (see 3.4) | |

### 3.2 One clear next step per screen

**Rule:** each screen has at most one filled (primary) button. Everything else is secondary or in a menu.

- **Task:** show one primary button based on state:
  - "Start" (To do → In progress);
  - "Mark done", or "Ask for approval" when the task needs one;
  - "Approve" for the reviewer;
  - "Reopen" when done.
- **All other status moves** go in a "Change status" sheet. Nothing is removed; every transition stays available.
- **When an action is unavailable, say why** in one sentence, e.g. "This task needs approval. Ask Arun for approval, or ask the person doing it." Don't hide it silently.

### 3.3 Progressive disclosure for forms

- **New task:** show Title, "Who's doing it" and Due date. Put Description, Team chat, Priority and Checklist under "More details" (open by default when editing).
  - Status defaults to To do and is hidden on create. It stays editable on edit.
  - Creating from a chat message keeps the chat fixed, as it does today.
- **Invite member:** step 1 is email, name and job title. Step 2 is "What can they use?" (a preset, shown expanded only on "Customize"). Step 3 is "Departments & team chats". Super-admin invites keep the review step.

### 3.4 Access presets (admin)

Presets are built from the existing permission strings, so the model is unchanged.

| Preset | Grants (existing permission keys) |
|---|---|
| **Basic member** | `STARTER_MEMBER_ACCESS` (chat read/send, tasks read/create/update own/update assigned, calendar) |
| **Team lead** | Basic + `tasks.assign`, `chat.manage_members`, `approvals.read`, `approvals.decide` |
| **Reviewer** | Basic + `approvals.read`, `approvals.decide` |
| **Custom** | Today's full toggle list, unchanged (shown under "Customize") |

- Applying a preset grants exactly those keys. The server still refuses anything the admin doesn't hold (`grants_insert` + delegation rule).
- Removal stays per toggle in Customize, so nothing is lost.
- The member page shows which preset the person matches, or "Custom".

### 3.5 Navigation

- **Phones:**
  - Keep four tabs: Home, Team chats, Tasks, Calendar.
  - Show a **number badge on "More"** equal to approvals waiting plus unread notifications.
  - Move **Approvals into Tasks as a view, "Waiting for my approval"**, for people who can approve. `/approvals` stays as a route and deep link.
- **Desktop sidebar:** same order and names as the phone. Keep Notifications as the bell in the page header instead of a separate list item, or keep both but name them identically.
- **Personal settings:** one entry, "My account", with three sections: Profile (name, photo), Look & notifications, Password & sign-out. Keep `/profile/preferences` and `/profile/security` as anchors so links still work.

### 3.6 Feedback and errors

- **Successes:** after every successful change, show a short confirmation ("Saved", "Sent to Arun for approval") as a toast that disappears. Today most saves just refresh the screen silently.
- **Generic errors:** the fallback "Something went wrong. Please try again." (`errors.ts:9`) should add "If it keeps happening, tell your administrator", and offer Retry where the action can be retried.
- **Permission errors:** "You don't have permission to do that." should name who can help: "Ask an administrator."

---

## 4. Page-by-page recommendations

Each row lists what to change, with evidence and priority:

- **P0:** blocks or misleads people.
- **P1:** frequent friction.
- **P2:** polish.

### Sign-in & account

| Screen | Finding (evidence) | Recommendation | Pri |
|---|---|---|---|
| Sign in | Clear. Placeholder `name@company.com` (`SignInForm.tsx:52`) | Add a "Forgot password?" link right under the password field (verify placement), and "First time? Use the link in your invitation email." | P2 |
| Forgot password | Good privacy-safe message (`forgot-password.tsx:40`) | Add "Check your spam folder" and "Back to sign in" | P2 |
| Accept invitation / Reset password | Error titles "Invitation not valid", "Reset link not valid" | Add the next step: "Ask your administrator to send a new invitation" or a "Send a new link" button | P1 |
| Forced password change | Explains why (`ChangePasswordRequired.tsx:25`) | Keep. Show the password rule before typing, not only as a hint | P2 |
| Waiting / Deactivated | Clear, with "Check again" | Keep. Optionally show the admin's name to contact | P2 |

### Everyday work

| Screen | Finding (evidence) | Recommendation | Pri |
|---|---|---|---|
| **Home** | Three review-related labels; "Today" card + "Your week" card + three lists. Dense for a first-time user. | Rename to the single vocabulary. Order by urgency: "Needs you now" (overdue + waiting for my approval), then "My tasks", then "Unread team chats". Keep the week card collapsed on phones. | P1 |
| Home (no access yet) | "Nothing to show yet" (`home.tsx:63`) | Good. Add "Your administrator decides what you can use." | P2 |
| **Tasks list** | Views "My tasks / Assigned by me / Group tasks / Completed" (`tasks/index.tsx:68-73`). "Assigned by me" appears only with `tasks.assign`, so view sets differ per person. | Rename: "Mine", "I asked others", "Team chat tasks", "Done". Add "Waiting for my approval" for approvers. Show the filter count on the filter button. | P1 |
| **New / edit task** | 8 fields at once; Status on create; "Group" + "Personal (no group)" (`TaskForm.tsx:95-130`) | Progressive form (§3.3), new labels, "Just me (private)". Keep the note on why you can only assign to yourself (`TaskForm.tsx:111`), reworded: "To assign work to others, ask an administrator." | P0 |
| **Task detail** | Up to 5 status buttons (`:275-281`); silent loss of "Mark complete" (`:278`); icon-only Edit/Delete (`:192-201`); "FROM CHAT" (`:118`); facts card above the description on phones (`:212-216`) | One primary next step (§3.2) with the reason when unavailable. Text labels "Edit" / "Delete" (Delete in a "⋯" menu). "From a chat message by …". On phones: title, status, next step, description, then facts. | P0 |
| Task detail: approval | "Your review is needed" card is good (`:300-330`) | Rename to "Waiting for your approval". Buttons "Approve" / "Send back" | P1 |
| **Chats list** | "Group" button (`ChatList.tsx:112`); empty state says an admin must add you (good) | "New team chat". Search placeholder "Search chats and messages" | P1 |
| **Conversation** | Actions only behind "⋯" per message (`chats/[groupId]/index.tsx:371`) | Show "Reply" and "Make a task" on hover (desktop) and long-press (phone), and keep "⋯" for keyboard and screen-reader users | P1 |
| Conversation (read-only / archived) | "This group is archived. Messages are read-only." | "This team chat is archived. You can read it but not post." | P2 |
| **Team chat info** | "Department (label only)"; long privacy sentence (`GroupSettings.tsx:69,112`) | Remove "(label only)"; shorten to "Private: only members see its messages and tasks." Rename "Archive group" to "Archive chat" with an explanation in its confirmation | P1 |
| **Calendar** | "Calendar scope", "Assigned to me / All I can see" | "Show: My tasks / Everything I can see", plus a short legend for the overdue color | P2 |
| **Approvals** | "Work submitted to you for sign-off"; tabs "Needs my review / Reviewed" | Becomes a Tasks view (§3.5). If kept as a page: "Waiting for my approval / Decided" | P1 |
| **Notifications** | Clear; "Mark all read" | Group by day ("Today", "Earlier"). Make the whole row tap through to the item (verify current tap target). | P2 |
| **More** (phones) | Duplicates Profile/Preferences/Security; no badge on the tab | One "My account" row + Sign out. Badge count on the More tab | P1 |

### Personal

| Screen | Finding (evidence) | Recommendation | Pri |
|---|---|---|---|
| **Profile** | "Your access" shows raw role badges (`profile/index.tsx:57-67`) | "What you can do": one plain sentence per module, generated from `account.nav`, e.g. "You can use Team chats, Tasks and Calendar." Role shown as "Administrator" etc. | P1 |
| **Preferences** | Two pickers (Appearance, Color theme) plus 8 notification toggles | Title "Look & notifications". Keep both pickers side by side under "Look". Notification toggles grouped as "About my tasks" / "About chats" | P2 |
| **Security** | Clear | Rename to "Password & sign-out" | P2 |

### Administration

| Screen | Finding (evidence) | Recommendation | Pri |
|---|---|---|---|
| **Admin home** | Good list with plain subtitles (`admin/index.tsx`) | Add live counts (members waiting for activation) next to each row | P2 |
| **Members** (redesigned 2026-10-27) | Real data, clear filters; uses "Super admin" / "Platform owner" | Apply the role wording (§3.1). The "How access works" panel collapses after first view. | P1 |
| **Invite** | One long page; "Starter access" checklist with "(you don't have this)" | 3-step flow with presets (§3.3, §3.4); deploy the Edge Function (U3) | P0 (deploy) / P1 (flow) |
| **Member detail** | Highest complexity: Effective access + Module access + starter set + scoped access + groups + departments (`[userId].tsx`) | Reorder into three plain sections:<br>1. **"Who they are"**: role, job title, status.<br>2. **"What they can use"**: preset + Customize, with scoped grants inside Customize as "Only in a specific team chat".<br>3. **"Where they belong"**: departments and team chats.<br>Keep the audit note. | P0 |
| **Departments** | Clear helper text | Show member counts; reuse the same helper text as everywhere else | P2 |
| **Groups** | "Managing a group doesn't…" subtitle; "(label only)" | Rename to "Team chats"; remove "(label only)" | P1 |
| **Audit log** | Titles from table names ("updated organization members") (`audit-log.tsx:69`) | A human sentence per action, e.g. "Sounak changed Grace's role to Manager" or "Sounak gave Grace 'Approve tasks'". Filter chips: People, Access, Team chats, Tasks. | P1 |

---

## 5. Current vs proposed user journeys

Step counts were taken from the code paths on a phone. Proposed counts are estimates.

| # | Journey | Current | Proposed |
|---|---|---|---|
| J1 | **Create a simple task for a colleague** | Tasks → New task → fill 8 visible fields (title, description, group, assignee, priority, status, due, checklist) → Create. About 5 decisions shown, most irrelevant. | Tasks → New task → Title, "Who's doing it", Due → Create. 3 decisions; the rest are under "More details". |
| J2 | **Finish my task when it needs approval** | Open task → no "Mark complete" (hidden, `:278`) → notice "Submit for review" → choose a reviewer → Submit. If you aren't the assignee or creator, there is no path and no explanation. | Open task → primary button "Ask for approval" (reviewer pre-filled if already set) → Send. If not allowed: "Only the person doing it can ask for approval." |
| J3 | **Approve someone's work (phone)** | Bell → notification, or More → Approvals → Needs my review → open → Approve. Nothing on the tab bar says work is waiting. | Badge on More/Tasks → Tasks → "Waiting for my approval" → open → **Approve** or **Send back**. |
| J4 | **Turn a chat message into a task** | Find the message → tap the small "⋯" → "Create task from message" → form. | Long-press or hover → "Make a task" → short form, with the chat locked and the title prefilled (already true). |
| J5 | **Invite a new teammate (admin)** | Members → Invite → email, job title, role, permission checklist, groups (and now departments) on one page → Send. Fails today because the Edge Function isn't deployed. | Members → Invite → ① email, name, job title → ② "What can they use?": choose a preset → ③ departments & team chats → review → Send. |
| J6 | **Give someone approval rights (admin)** | Members → person → Module access → find "Approve or request changes" among 27 toggles (+ "See review queue" separately, or the module won't appear). | Members → person → "What they can use" → choose **Reviewer**, or Customize → "Approvals" (both keys toggled together). |
| J7 | **Change my theme or password** | Avatar → Profile → Preferences/Security, or More → Preferences/Security (two routes, different subtitles). | "My account" → Look & notifications / Password & sign-out (one place, same names everywhere). |
| J8 | **Find out why I can't see something** | Generic "You don't have permission to do that." or the module is simply missing. | Profile → "What you can do" lists modules in plain words; errors say "Ask an administrator". |

---

## 6. Functionality preservation matrix

Every existing capability, where it lives today, where it would live, and its permission. **"Unchanged" means identical behavior and permission.**

| Capability | Today | Proposed location | Permission (unchanged) | Change type |
|---|---|---|---|---|
| Sign in / forgot / reset / accept invitation / forced change | Auth screens | Same | Public / session | Wording only |
| Pending & deactivated gates | `(app)/_layout.tsx` | Same | Membership status | Unchanged |
| Home summary, week stats, lists | Home | Home, reordered | `home.read` + module perms | Order + wording |
| List / search / filter / sort tasks; 4 views | Tasks | Tasks (+ approval view for approvers) | `tasks.read`; "I asked others" needs `tasks.assign` | Wording + one added view |
| Create task, incl. personal, checklist, priority, status, due | New task | Same form, fields under "More details" | `tasks.create` (scoped) | Layout only |
| Assign to others | Task form | Same | `tasks.assign` | Wording |
| Edit task | Header pencil | "Edit" text button | `tasks.update_own` / `tasks.assign` | Label |
| Delete task | Header trash | "⋯" → Delete (confirm kept) | `tasks.delete` | Placement |
| Change status: any transition, reopen | Up to 5 buttons | Primary next step + "Change status" sheet with all transitions | `tasks.update_assigned` / manager rules + trigger | Layout only |
| Checklist add / toggle / remove | Task detail | Same | Creator / assignee / `tasks.assign` | Unchanged |
| Comments | Task detail | Same | Task visibility | Unchanged |
| Submit for review, approve, request changes, review history | Task detail, Approvals | Task detail + Tasks view; `/approvals` kept | `approvals.read`, `approvals.decide` | Wording + entry point |
| Chat list, search, unread, mentions | Chats | Team chats | `chat.read` | Wording |
| Send, reply, mention, retry | Conversation | Same, plus hover/long-press shortcuts | `chat.send` | Added shortcut |
| Create task from message; open linked task | Message "⋯" | "⋯" kept + shortcut | `tasks.create` / `tasks.read` | Added shortcut |
| Create / edit / archive group; manage group members | Chats, Group info, Admin › Groups | Same places, "Team chat" naming | `chat.manage_groups`, `chat.manage_members`, `admin.groups.manage` | Wording |
| Calendar week, scope, today, overdue | Calendar | Same | `calendar.read` + `tasks.read` | Wording |
| Notifications list, unread, mark all read, realtime | Notifications, bell | Same (grouped by day) | `notifications.read` | Layout |
| Notification preferences (8 types) | Preferences | My account › Look & notifications | `notifications.manage_preferences` | Grouping |
| Appearance + color theme | Preferences | Same section | Own profile | Unchanged |
| Display name, photo upload / change / remove | Profile | My account › Profile | `profile.update_own` + Storage policies | Unchanged |
| Change password; sign out; sign out everywhere | Security | My account › Password & sign-out | Session | Wording |
| Member directory, filters, stats, hierarchy | Members | Same | `admin.members.read` | Wording |
| Invite (role, job title, starter access, groups, departments); cancel invitation | Invite, Members | 3-step invite; cancel unchanged | `admin.members.invite` (+ delegation, `admin.departments.manage`, group rules) | Flow restructure |
| Change role (incl. super-admin rules), activate / deactivate | Member detail, Members "⋯" | Same | `admin.members.update`, `admin.members.deactivate`, super-admin & owner guards | Unchanged |
| Grant / revoke org-wide permissions | Member › Module access | "What they can use" presets + Customize | `admin.permissions.manage` + delegation | Presets added; toggles kept |
| Group-scoped grants | Member › Group-specific access | Customize › "Only in a specific team chat" | `admin.permissions.manage` | Placement |
| Department create / edit / archive / membership | Departments, Member detail | Same | `admin.departments.manage` | Wording |
| Audit log with filter and paging | Audit log | Same, human sentences | `admin.audit.read` | Wording |
| Theme no-flash, reduced motion and transparency | Global | Same | n/a | Unchanged |

**Removed capabilities: none.** **Permission changes: none.** **Database changes needed: none** (presets are client-side combinations of existing grants, enforced by the existing delegation rules).

---

## 7. Prioritized backlog

Effort: S < ½ day, M ½–2 days, L > 2 days.

| ID | Item | Pri | Effort | Risk | Depends on |
|---|---|---|---|---|---|
| B1 | Deploy `invite-member` Edge Function and verify a real invite (U3) | P0 | S | Low (ops) | Owner approval |
| B2 | Task detail: single primary next step + "Change status" sheet + explain unavailable actions | P0 | M | Medium: status rules must mirror `tasks_before_write`; add tests | — |
| B3 | New task: progressive form, "Just me (private)", hide Status on create | P0 | M | Low | B5 |
| B4 | Member detail: three sections + access presets (Customize keeps every toggle) | P0 | L | Medium: delegation edge cases; preset ⇄ toggle sync tests | B5 |
| B5 | Vocabulary pass (§3.1) across all screens, notifications and empty states; one `copy.ts` for shared terms | P1 | M | Low: test text matchers need updating | Owner approves glossary |
| B6 | Phone navigation: badge on More; "Waiting for my approval" view in Tasks; `/approvals` kept | P1 | M | Low | B5 |
| B7 | "My account" consolidation (Profile / Look & notifications / Password & sign-out); old routes kept | P1 | M | Low | — |
| B8 | Message quick actions (hover / long-press "Reply", "Make a task") | P1 | M | Medium: gesture conflicts with scroll on phones | — |
| B9 | Profile "What you can do" plain-language summary | P1 | S | Low | B5 |
| B10 | Audit log human sentences + category filters | P1 | M | Low | — |
| B11 | Invite as 3 steps with presets | P1 | M | Low | B1, B4 |
| B12 | Success toasts + friendlier fallback/permission errors | P1 | M | Low | — |
| B13 | Remove "(label only)", "FROM CHAT", "Calendar scope" and similar leftovers | P1 | S | Low | B5 |
| B14 | Home reorder ("Needs you now" first) | P2 | S | Low | B5 |
| B15 | Notifications grouped by day; whole-row tap target | P2 | S | Low | — |
| B16 | Auth screens: next-step links on invalid links, spam hint | P2 | S | Low | — |
| B17 | Members: role wording, collapsible "How access works" | P2 | S | Low | B5 |
| B18 | Close U1/U2: two test accounts + think-aloud with 2 teammates; adjust backlog | P0 (research) | S | None | Owner |

---

## 8. Implementation roadmap

Each phase ends with typecheck, lint, the full Jest and RLS suites, a web export, and a browser pass in all four theme combinations at phone and desktop widths. Each phase is reviewed by the owner before the next starts.

| Phase | Contents | Outcome |
|---|---|---|
| **0. Confirm** (½ day) | B18 research, B1 deploy, owner signs off on the glossary (§3.1) and presets (§3.4) | Decisions fixed; invitation works |
| **1. Words** (1–2 days) | B5, B13, B9, B17 | Everyone sees one vocabulary; no behavior change, so lowest risk |
| **2. Everyday work** (3–4 days) | B2, B3, B6, B14 | Creating, finishing and approving tasks becomes obvious |
| **3. Admin** (3–4 days) | B4, B11, B10 | Giving access becomes a preset choice; audit log is readable |
| **4. Polish** (2–3 days) | B7, B8, B12, B15, B16 | Fewer places to look; clearer feedback |
| **5. Re-test** (½ day) | Repeat the think-aloud with the same tasks (J1–J8) | Evidence that it's simpler: fewer hesitations and wrong turns |

**Success measures to agree in Phase 0:**

- A new member completes J1–J3 without help in their first session.
- An admin completes J5–J6 in under two minutes.
- No support questions of the form "where is …".

---

## 9. Risks and safeguards

- **Renaming breaks muscle memory.** Change labels in one release, and add a one-time "What's new" note on Home.
- **Presets could imply that removing a preset removes everything.** Removal stays per permission, and the preset label is derived, never stored.
- **Hidden fields could hide something important.** The "More details" section opens automatically when editing a task that has values in it.
- **UI rules must not drift from the database rules.** Status and role rules stay in shared helpers (like `features/admin/members.ts`), with tests that mirror the SQL guard behavior. RLS remains the real enforcement.

## 10. Decisions and questions for the product owner

1. Approve the glossary in §3.1. Specifically, is **"Team chat"** the right name for groups, or does your team already say "channel", "group" or something else?
2. Approve the three access presets in §3.4, or name the job types your team actually has.
3. Should Approvals live inside Tasks on phones (recommended), or stay a separate page with a badge?
4. Who should be the contact named in "Ask an administrator" messages: a specific person, or "your administrator"?
5. May I deploy the `invite-member` Edge Function to project `original-project` (B1)?
6. Can you arrange 30 minutes with two teammates (one non-technical) for the think-aloud in Phase 0 (B18)?

---

## 11. Implementation status (2026-10-28)

Decisions taken with the recommended defaults:
- **Chats:** the thing is called a "chat" ("New chat", "Chat tasks"), and the tab stays "Chats" so it fits on phones.
- **Roles:** "Administrator" for Super admin; "Workspace owner" for Platform owner.
- **Approvals:** live in Tasks as a "To approve" view, and `/approvals` is kept.
- **Contact:** messages say "your administrator".

| ID | Done | Where |
|---|---|---|
| B1 | Deployed `invite-member`; real invitation verified | `supabase/functions/invite-member` |
| B2 | One next step + "Change status" + reasons, from shared rules mirroring `tasks_before_write` | `features/tasks/rules.ts` (+ tests), `tasks/[taskId].tsx` |
| B3 | Title / Who's doing it / Due, rest under "More details"; Status only when editing | `features/tasks/TaskForm.tsx` |
| B4 | "What they can use" with access sets; every switch under "Customize" | `lib/permissions.ts` (`ACCESS_PRESETS`, `matchPreset` + tests), `admin/members/[userId].tsx` |
| B5, B13 | Vocabulary pass and leftovers removed | screens across `src/app`, `features/*` |
| B6 | More-tab count; "To approve" view in Tasks; sidebar count on Approvals | `AppShell.tsx`, `features/tasks/api.ts`, `tasks/index.tsx` |
| B7 | "My account" (Profile / Look & notifications / Password & sign-out); routes unchanged | `more.tsx`, `profile/*` |
| B9 | "What you can do" in plain sentences | `profile/index.tsx` |
| B10 | Audit log sentences | `features/admin/audit.ts` (+ tests), `admin/audit-log.tsx` |
| B11 | Invite uses the same access sets; "Customize" for single permissions | `admin/members/invite.tsx` |
| B12 | Success toasts; friendlier fallback and permission errors; `UserFacingError` | `components/ui/Motion.tsx`, `lib/errors.ts` |
| B14 | Home: "Waiting for your approval" before my tasks | `home.tsx` |
| B16 | Spam hint; invitation page explains "Forgot password?" when a link was already used | auth screens |
| B17 | "How access works" collapsed to the role chain, details on demand | `features/admin/components.tsx` |

**Corrections to the audit:**
- **B8:** long-press on a message already opened its actions (`chats/[groupId]/index.tsx:317`), so there was no gap; only the action name changed.
- **B16:** the invalid-link pages already offered a next step; they were extended rather than added.

**Not done:**
- **B15:** notifications grouped by day.
- **B18:** the think-aloud with two teammates, which still needs the owner.
