# Testing

## Automated

```bash
npm run typecheck        # tsc --noEmit (strict)
npm run lint             # eslint (expo flat config)
npm run format:check     # prettier
npm test                 # jest: unit + component tests
npm run build:web        # expo export --platform web
DATABASE_URL=… npm run test:db   # RLS matrix against a real Postgres, rolled back
```

| Suite | Covers |
|---|---|
| `src/lib/__tests__/permissions.test.ts` | Catalog matches SQL (CHECK constraint + `role_permissions()`); deny-by-default; scoped vs org-wide grants; navigation filtering by grants |
| `src/lib/__tests__/lib.test.ts` | Validation (sign-in, passwords, titles, messages); due-state classification; DST-safe day stepping; Monday weeks; agenda bucketing; datetime-local round trip; error mapping (RLS → friendly, no internal details leaked) |
| `src/theme/__tests__/theme.test.tsx` | WCAG AA contrast for 13 text/background pairs in **both** palettes; System/Light/Dark resolution; persists the *choice* (`system`), restores on launch |
| `src/lib/__tests__/auth-config.test.ts` | Client config guard (rejects secret/service-role keys, bad URLs, accepts publishable/anon); chunked SecureStore round-trip, shrink, torn write |
| `src/lib/__tests__/avatars.test.ts` | Photo validation: real type from bytes (SVG rejected), 5 MB limit, owner-scoped versioned paths that match the DB constraint, no deleting outside your own folder |
| `src/features/__tests__/admin-screens.test.tsx` | Members list, invite and member detail render for a super admin |
| `src/features/__tests__/features.test.tsx` | Sign-in form validation, trimmed submit, friendly error with values kept, no role selector; notification text is neutral when RLS hides the item |
| `src/features/applock/__tests__/applock.test.tsx` | Weak-PIN list matches SQL; 10-minute idle boundary; sign-in time read from the JWT; PIN error messages; base64url for WebAuthn; PIN pad submits on the 4th digit and clears after a refusal |
| `src/features/tasks/__tests__/recurrence.test.ts` | Repeat wording, schedule validation, what's sent to the server, co-assignee rights, the 15-minute edit window, offline wording |
| `src/features/backup/__tests__/archive.test.ts` | Real ZIPs: good backup, path tricks, ZIP bomb, oversize files, edited chats and files, missing items, wrong counts, newer versions |
| `src/lib/__tests__/wording.test.ts` | Retired wording stays out of what people read |
| `src/lib/__tests__/webpush.test.ts` | Push encryption matches the worked example in RFC 8291 and can be read back; new key every message; VAPID signature, audience and expiry; request headers |
| `src/features/notifications/__tests__/sw.test.ts` | The real `public/sw.js` displays alerts in the foreground and background, handles unreadable messages, and keeps taps inside Daymark |
| `src/features/notifications/__tests__/push.web.test.ts` | Public key discovery, registration failure and retry, device tests, permission, opt-out, key changes, iPhone Home Screen and sign-out cleanup |
| `src/features/notifications/__tests__/push-ui.test.tsx` | Preferences switch and every state, the one-time Home card, where a tapped alert leads |
| `supabase/tests/rls.sql` | See SECURITY_MODEL.md: unauthorized access via direct SQL as `authenticated`/`anon` |

Not automated yet: end-to-end flows that need a signed-in browser session (task create → submit → approve, message → task, invite). These need test accounts on a dev/staging Supabase project. They're in the manual checklist below.

## Manual QA checklist

Use a dev project with three accounts: **Owner** (super admin), **Ana** (member with the starter set, in group *Production*), **Ben** (member, no groups).

### Auth
- [ ] `npm run provision:super-admin` → invitation email → set password → sign in → Home loads, sidebar shows **Administration**, Profile shows "Super admin" and the org name
- [ ] With `--password`: sign in → "Set a new password" blocks the app; reusing the same password is rejected; a new one unlocks it
- [ ] Unauthenticated: open `/admin/members` → redirected to `/sign-in`
- [ ] A normal member opens `/admin/members` → neutral "You don't have access to this page"
- [ ] Sign-in with wrong password → "Email or password is incorrect.", fields kept
- [ ] Forgot password → neutral confirmation; email link opens `/account/reset-password`; expired link → "not valid" page
- [ ] Invite Ana from Members → email → `/account/accept-invitation` → set name/password → lands on Home
- [ ] A dashboard-created user without an invitation sees "Waiting for activation"; after an admin activates them, "Check again" opens the app
- [ ] Deactivate Ana while she's signed in → within ~60 s (or immediately via realtime) she sees "access deactivated"
- [ ] Sign out → back button doesn't reveal cached data

### Navigation and permissions
- [ ] Ben sees only Home and Notifications (desktop sidebar / mobile tabs)
- [ ] Ben opens `/chats/<production id>` or `/tasks/<production task id>` → neutral "no access" page with no name shown
- [ ] Grant Ben `tasks.read` → Tasks tab appears within ~60 s or on refocus
- [ ] Remove Ana from Production while the thread is open → within 30 s the screen shows "no access"

### Chat
- [ ] Send, Enter to send / Shift+Enter for a new line (web), long message wraps, URL and emoji display
- [ ] Offline send → "Not sent" + Retry; retry doesn't duplicate
- [ ] @mention a member → they get a Mention notification; mentioning someone outside the group does nothing
- [ ] Reply shows the quoted context; the replied-to author gets a Reply notification
- [ ] Message actions → "Create task from message" → prefilled title, linked message card, group locked → task shows "From chat"; the message shows a task chip
- [ ] Older history loads on scroll; unread badges clear on open

### Tasks / approvals / calendar
- [ ] Create with checklist, due date, assignee; edit; delete (confirmation)
- [ ] Assignee without manage rights: status buttons work, Edit is hidden
- [ ] Submit for review → reviewer notified → Approve completes it; Request changes needs a comment and returns it to In progress; history recorded
- [ ] Calendar: week navigation, overdue shown with text + color, 48 h summary

### Profile photo
- [ ] No photo → initials avatar in the sidebar, mobile header, Profile and members list
- [ ] Profile → Upload photo → preview sheet → Save → photo updates everywhere without a reload, and persists after sign-out/sign-in
- [ ] Change photo → old file removed (Storage → avatars → your folder holds one file)
- [ ] Cancel in the preview → saved photo unchanged
- [ ] A 6 MB file or a .gif/.svg → readable error, nothing changes
- [ ] Remove → confirm → initials return

### Simplicity pass (2026-10-28)
- [ ] Task: one main button (Start working / Mark done / Ask for approval / Reopen); "Change status" lists every other allowed move; a sentence explains when you can't act
- [ ] New task: only Title, Who's doing it, Due until "More details"; editing opens all fields
- [ ] Tasks → "To approve" (approvers only) matches Approvals; the More tab shows a count when approvals or notifications are waiting
- [ ] Member page: access sets (Basic member, Reviewer, Team lead) add the missing permissions; "Customize" shows every switch
- [ ] Audit log reads as sentences, e.g. Sounak gave Grace "Read messages"
- [ ] Invite: autofilling the email doesn't crash; a failing or undeployed invite service shows a specific reason

### File optimization and deployment (2026-11-01)
- [ ] Attach a large JPEG: the bar shows "Optimizing…", then "Uploading…", then the final size and "saved N%"; the opened picture looks the same and is upright
- [ ] Attach a transparent PNG over 100 KB: it becomes .webp with its transparency kept (on Safari it stays .png)
- [ ] Attach a screenshot PNG, a PDF, a Word file and an Excel file: stored unchanged, and each opens normally after download
- [ ] Attach an image between 10 and 25 MB: accepted if it optimizes to 10 MB or less, otherwise a plain reason
- [ ] Rename a program or text file to `.pdf` and attach it: refused with "doesn't match its type"
- [ ] Attach a file, then leave the chat without sending: the file is removed from Storage
- [ ] On a phone build: repeat the JPEG and PNG checks, and check that a portrait photo stays upright (not yet tested on a device)
- [ ] After deploying: open a deep link such as `/tasks` in a new tab, sign in, reset a password from the email link, and check the browser console for security-policy errors

### Chat files, chat administration, presence (2026-10-28)
- [ ] Composer: paperclip attaches a PDF/JPG/PNG/Office/text file (10 MB, or images up to 25 MB before optimizing); unsupported or oversize files show a reason; a file can be sent with or without text
- [ ] Images show a preview and other files a chip. Ordinary non-members cannot request new chat file links. Existing signed links can remain valid for up to an hour.
- [ ] Emoji button inserts at the cursor
- [ ] Only the workspace owner/administrators see "New chat", "Edit details" and "Export chat"; a manager with "Archive and restore chats" can still archive
- [ ] Export downloads a .txt (web) / opens Share (phone) and appears in the audit log
- [ ] Administration → Active now: online within ~30 s of opening Daymark, away when the tab is in the background, offline right after sign-out or closing the tab (or ≤ 75 s)

### App lock (2026-10-28)
- [ ] First sign-in after the update shows "Create your app lock PIN", then a confirmation step
  - [ ] 1111 and 1234 are refused
  - [ ] A mismatched confirmation starts again
- [ ] "Turn on Windows Hello" (or Touch ID / fingerprint) is offered where available; "Not now" skips it
- [ ] Profile → Security → Lock now locks every open Daymark tab; unlocking one tab unlocks the others, including background tabs
- [ ] On an enrolled device, tap the Home padlock immediately after sign-in. Check that biometrics are the primary action, the keypad is hidden and no scan starts until you choose to unlock. Verify a successful biometric unlock.
- [ ] Lock again, choose **Use PIN instead**, try a wrong PIN and then enter the correct PIN. Biometrics should come first on the next lock. Without enrollment the keypad should appear immediately.
- [ ] Reopen a locked browser tab. Verify the biometric prompt appears only in the foreground. Cancel to use the keypad, then retry with the fingerprint key.
- [ ] Locks after 10 minutes without use; reopening Daymark in a new window locks; reloading an unlocked tab doesn't
- [ ] Five wrong PINs show a wait message; the right PIN works again after the wait; a Windows Hello unlock clears the wait
- [ ] Forgot PIN signs you out; after signing in with the password, you're asked to "Create a new PIN"
- [ ] Change PIN asks for the current PIN; Turn off and Remove work; the device list shows the web address each device is tied to
- [ ] While locked:
  - [ ] Tab can't reach the app behind the lock screen
  - [ ] A screen reader reads only the lock screen
  - [ ] Open sheets stay covered
- [ ] **Phones (dev build only):**
  - [ ] The Face ID / fingerprint prompt appears on unlock
  - [ ] Switching apps shows the cover
  - [ ] Returning after 15 s locks

### Offline mode, editing, repeating tasks, backup (2026-10-31)
- [ ] Offline (needs two people): go offline; a teammate writes and @mentions you. Nothing appears in chats, the chat list or notifications, and Home counts what's waiting. Opening the chat doesn't mark it read. The teammate sees no difference and you show offline on Active now.
- [ ] Coming back delivers everything once, with unread counts and the mention intact
- [ ] Another tab or device follows the switch within seconds; it survives a refresh and an app restart
- [ ] Demoting an offline administrator ends it, and nothing stays hidden
- [ ] Long-press (phone) or "…" (web) a message: Edit appears only on your own for 15 minutes; Delete only for administrators
- [ ] Editing keeps position, replies and files, and shows "Edited" to others live. A draft you were typing comes back when you cancel.
- [ ] A deleted message disappears for others live, from search, previews, quotes and notifications; its file link stops working
- [ ] Choosing several people on a task: all see it and can change its status; the list shows "+N"
- [ ] Repeat: "Does not repeat" shows nothing else. Daily, Weekly (several days) and Monthly on the 31st each give the right summary and dates.
- [ ] A repeating task appears at its start time with Daymark closed, as its own task, with the due time and an unticked checklist
- [ ] Run `npm run test:db` on a migrated test project. The scheduler checks simulate ten pending dates, retries, a failed batch, date and count limits, and a schedule edit during catch-up.
- [ ] On staging, confirm the existing `daymark-task-series` job runs every minute. After a pause, check that each pending date creates one task with its original deadline and the next scheduled date moves into the future.
- [ ] Tasks → Repeating lists it; editing shows "This task only / This and future tasks"; Stop repeating ends future ones and keeps existing ones
- [ ] Deactivate one person on a series: the next task continues with the others and the creator is told once
- [ ] Backup: download; the audit log shows it; the ZIP matches docs/CHAT_BACKUP.md
- [ ] Restore: the preview is accurate, nothing changes until RESTORE is typed, missing items return in place, nobody is notified, Undo removes them
- [ ] Restoring an edited ZIP, another workspace's ZIP or the same backup twice is refused with a clear reason
- [ ] On a phone, Chat backup says to use a computer

### Simplicity pass (2026-10-31)
- [ ] Access set: choosing a smaller set on someone says nothing was removed, and their access doesn't change
- [ ] Removing someone from a chat, a one-chat permission or a department asks first, from their page
- [ ] Administrator on someone else's private task: can read it, its checklist and comments; sees "View only"; no Edit, Delete, status or comment box
- [ ] Member: Everyone's tasks doesn't appear, and someone else's private task shows the no-access page
- [ ] A private task with nobody on it appears in My tasks with "Nobody yet"
- [ ] Block the network on Home: it says "Couldn't check your tasks", never "You're all caught up"
- [ ] Home's Overdue, Due soon and To approve open exactly those tasks, including for someone without Calendar access
- [ ] Tasks: My tasks, To approve, More views at 320 px; every view opens; /tasks?view=completed opens Done; search and filters are hidden on Repeating
- [ ] To approve in Tasks and in Approvals: the same card, same buttons, and a confirmation after deciding
- [ ] New task: Repeat is one row; changing the chat says if anyone came off; Cancel and the back button ask only if you've typed something
- [ ] Repeating task opens on a summary; "Does not repeat" and Stop repeating both ask first
- [ ] Do not disturb: switch on My account; the notice shows on Home, Chats and Notifications with Turn off
- [ ] New chat with people; an empty chat offers Add people; Chat details adds several at once; removing yourself reads "Leave this chat?"
- [ ] A search result, a task's source link and a mention notification each land on the message and highlight it, including one older than the first 40; a deleted one says so
- [ ] "New messages" line appears once, above the first unread message from someone else
- [ ] The "…" on a message shows on hover, keyboard focus or tap, and every action is reachable
- [ ] Notifications group by Today, Yesterday, Earlier; Mark read and Mark unread are labeled; Repeating tasks can be turned off
- [ ] Members: first person on the first screen; Waiting combines invited and to activate; How access works opens a sheet
- [ ] Audit log: Show, Changed by and When filters; deleted messages, backups and repeating tasks each filter
- [ ] Sign out asks first from the sidebar, More and Security; the lock screen stays direct
- [ ] Change password needs the right current password; recovery and invitation links don't ask for one
- [ ] Browser tab shows the page name; screen reader reads the page title as a heading, then sections

### Push notifications (2026-11-02)
See the checklist in [PUSH_NOTIFICATIONS_PLAN.md](PUSH_NOTIFICATIONS_PLAN.md), section 6. It needs a real phone and a second account.

### Theme
- [ ] First launch follows the OS; switching the OS theme updates live while System is selected
- [ ] Light/Dark override persists across reload and sign-in on another device (stored in the profile)
- [ ] No light flash on reload in dark mode (web), for every color theme
- [ ] Look & notifications → Color theme: Daymark, YY, Ocean, Forest, Dusk switch live and persist across reload and devices (`profiles.color_theme`)
- [ ] Every theme in light and dark: Home, Tasks + filter sheet, Chat, Calendar, Profile, Preferences, Members
- [ ] Bottom nav is frosted where the browser supports `backdrop-filter`; with "reduce transparency" it is opaque
- [ ] OS "reduce motion" → no chart grow-in, no press scale, sheets appear without sliding
- [ ] Home "Your week" numbers match your own assigned tasks (no tasks due → "—" rather than 0 %)

### Responsive / accessibility
- [ ] 320, 375, 390–430 px: bottom tabs, no horizontal scroll, composer above the keyboard
- [ ] 768–1024 px: compact icon sidebar; Chats becomes split view at ≥1024
- [ ] 1280–1440+ px: full sidebar (collapsible), task detail with side facts panel
- [ ] Tab through sign-in and the task list: visible focus ring, sensible order
- [ ] Screen reader: buttons and icon buttons have labels; tabs announce selection
- [ ] OS "reduce motion" → no navigation animations
- [ ] 200% text size: no clipped controls

## Verified in this session

See the "Implementation status" section in IMPLEMENTATION_PLAN.md for exactly what was run and observed.
