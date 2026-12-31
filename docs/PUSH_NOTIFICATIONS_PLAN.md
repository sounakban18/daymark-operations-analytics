# Push Notifications Plan

**Status (2026-11-02):** web push is built and tested on this PC. **It is not live.** Nothing has been applied to the production database, deployed or committed. Section 5 lists what's left. The phone app is planned for later (section 9).

**Goal:** tell people when Daymark has something for them, with the app closed, without weakening any existing rule.

## 1. In short

- **Web push came first, because it reaches almost everyone now.** Most of the team uses Android, and Chrome on Android receives web push from a normal website with no app to install. Desktop browsers work the same way. iPhones work too, once Daymark is added to the Home Screen.
- **So no phone app is needed yet.** That removes the Apple account, Firebase, EAS and the unknown work of running Daymark on a phone for the first time. A phone app can still come later, and the database side is ready for it.
- **The site must be online first.** Web push needs an HTTPS address, so Daymark has to be on Vercel before anyone can use this on a phone.

## 2. Decisions

| # | Question | Decision |
|---|---|---|
| Q1 | How does this reach phones? | The team is small and mostly Android, so web push in Chrome. No installable app for now. |
| Q2 | Permanent app identifiers | **Not needed yet.** See section 9. It only matters when an installable phone app is built. |
| Q3 | Does every chat message send a push? | **Yes**, as well as mentions and replies. Someone mentioned or replied to gets one alert, not two. |
| Q4 | What happens when Do not disturb ends? | **Nothing is pushed.** Everything is waiting in the app, delivered once as today. |
| Q5 | Web push? | **Yes, built.** |
| | Earlier decisions | Push only, no email. Do not disturb holds everything for the owner and administrators. |

**Decided while building (say if you disagree):**

| Decision | Why |
|---|---|
| Alerts use fixed text: no names, chat names, task titles or message text | A lock screen is visible to anyone nearby, and access can change after delivery |
| One switch, "Every new chat message", turns off the plain-message pushes | It's the way out for anyone finding it too much. Mentions and replies still push |
| **No per-chat mute yet** | The plan said every-message push "also needs" this. I left it out to keep this first version small. The cost: one busy chat buzzes on every message unless the person turns that switch off. Add it if people find it too noisy: about 1 day |
| Messages from one chat replace each other on screen, with a buzz each time | The tray doesn't fill up, but every message still alerts, as you asked |
| A browser with Daymark focused shows no alert; other devices still get one | The app already shows it. Knowing which device someone is looking at isn't possible with current presence data |
| Ask for permission only from a button: a one-time card on Home, or Preferences | Browsers require this, and people who understand why are more likely to say yes |
| A push waits at most 1 day for a device that's off, and at most 1 hour in our queue | No stale burst later. The in-app list always has everything |

**Left out on purpose:** email, an app icon count, quiet hours, action buttons on alerts, and a list of my devices (Sign out everywhere already covers a lost phone). Add any of them when someone actually needs it.

## 3. How it works

```
message            → messages_enqueue_push ─┐
task, approval,                             │
scheduler → notify → notifications_enqueue_push (only rows really inserted, never held ones)
                                            ├─ push_queue row, in the same transaction
                                            └─ push_wake: pg_net POST after commit, once per
                                               transaction, errors swallowed

send-push Edge Function (takes no input, checks one secret header)
  ├─ push_claim      checks everything again; returns browser address, keys, fixed text, link
  ├─ encrypts and sends to the browser's push service (Google, Mozilla, Apple or Microsoft)
  └─ push_settle     clears the queue; removes browsers that have gone (404 or 410)

public/sw.js in the browser: shows the alert, or stays quiet if Daymark is focused.
A tap brings Daymark forward and moves inside the app, so drafts survive.

pg_cron, every minute: push_sweep wakes the function if anything is waiting.
```

- **`notify` and `release_offline` are unchanged.** That is deliberate: re-running old migrations alone is a known trap on the live database, and this migration is safe to apply by itself.
- **The wake has no input.** A forged call can only start a drain of what's already queued. It carries a separate low-value secret because `pg_net` keeps headers in a table until sent, and Supabase warns about exactly this. The service-role key never goes there.
- **A failure here can't stop a message being sent.** The queue insert is local, the wake is inside an exception handler, and preferences are compared as JSON rather than cast.
- **The sender only calls real push services.** `register_push_subscription` accepts only Google, Mozilla, Apple and Microsoft addresses. Without this, a signed-in person could make our server call any address.
- **Message contents are safe in transit.** They are encrypted to the browser (RFC 8291), so push services can't read them. They contain only fixed text and ids anyway.

**A gap this also closes:** due-soon and overdue reminders used to be created only when someone opened the app, so they could never alert a closed app. `generate_deadline_notifications` now runs every 15 minutes with the same dedupe keys. When it first runs, it adds in-app reminders for old overdue tasks, which people would otherwise get on their next visit.

## 4. How push respects the existing rules

Everything is checked when the push is queued where that applies, and again just before sending, in `push_still_allowed`.

| Rule | Behaviour | If it fails just before sending |
|---|---|---|
| Per-type preferences | Same list as in-app, plus "Every new chat message" | Dropped |
| Active member | Subscriptions deleted on deactivation or removal, and re-checked | Dropped |
| Do not disturb | Held rows are never queued, and it's re-checked for anyone who just turned it on | Dropped; still in the app |
| Turning Do not disturb off | `release_offline` only updates rows, and the trigger is insert-only, so no flood | n/a |
| Who is told about a task | `task_row_visible_to`. Administrators who can only view a task stay untold | Dropped |
| Chat access | In the chat, and holds `chat.read` | Dropped |
| Deleted message | Cascades through to the queue | Nothing to send |
| Already read | | Dropped |
| Restored backup messages | Never queued | n/a |
| Your own actions | Never pushed to you | n/a |

**Wording.** The title is always `Daymark`. The body comes from `push_text`:

| Type | Body |
|---|---|
| `message` | New message in a chat |
| `assignment` | You have a new task |
| `mention` | You were mentioned in a chat |
| `reply` | Someone replied to you in a chat |
| `due_soon` | A task is due within 24 hours |
| `overdue` | A task is overdue |
| `approval_requested` | A task is waiting for your approval |
| `approval_result` | Your task was approved or sent back |
| `task_update` | A task's status changed |
| `series_notice` | There's an update on a repeating task |
| anything else | You have a new notification |

A tap on an alert opens through ids only. The target screens re-check access and show their existing neutral page if it's gone.

## 5. What's left to go live

These steps touch production or need your secrets, so they're yours to approve. Exact commands are in `docs/SETUP.md`, section 10.

1. **Put the site on Vercel** (`docs/SETUP.md`, section 9).
2. **Create the keys** with one command. The private key goes only to Supabase.
3. **Apply the migration** to production, then run `npm run test:db`.
4. **Deploy the `send-push` function** with JWT verification off.
5. **Add the public key to Vercel** and redeploy.
6. **Switch it on** with one line of SQL. Deleting that line's row later is the kill switch.
7. **Run the checklist in section 6** with your second account.

**Choose the final address before telling the team to turn this on.** Browser permission belongs to a web address. If Daymark moves from a `vercel.app` address to your own domain later, everyone has to turn push on again there.

## 6. Manual checklist

Use a real Android phone in Chrome, a desktop browser, and your second account "Sounak Test Account". The two-account checks are yours, because an agent must not write as a teammate on the live project. An iPhone is also useful if anyone on the team has one.

**Turning it on**

- [ ] Sign in on the phone: Home shows the card, and the browser asks nothing until you press Turn on
- [ ] Not now hides the card for good; Preferences can still turn it on
- [ ] Press Allow: Preferences shows it on
- [ ] Block it in Chrome: Preferences explains how to allow it again
- [ ] iPhone, in a Safari tab: Preferences says to add to Home Screen; after doing so and opening from there, it can be turned on

**Delivery, with Chrome closed and the screen locked**

- [ ] A plain message from the second account arrives within about 10 seconds
- [ ] The lock screen says exactly "New message in a chat", with no name, chat or text
- [ ] A mention says "You were mentioned in a chat", and arrives once, not twice
- [ ] Assignment, approval request, approval decision and status change each show their fixed text
- [ ] A task coming due within 24 hours arrives within 15 minutes; the same for overdue
- [ ] A repeating task created by the scheduler arrives
- [ ] With Daymark on screen: no alert, and the bell updates
- [ ] Phone and desktop both on one account: both get it

**Tapping**

- [ ] From closed, a mention opens that message after the app lock, and marks it read
- [ ] With Daymark already open, it moves there and a half-typed draft survives
- [ ] Removed from the chat after delivery, then tap: the neutral no-access page
- [ ] Message deleted after delivery, then tap: no error

**Rules**

- [ ] Turn off Mentions: no push and no in-app row
- [ ] Turn off Every new chat message: plain messages are silent, mentions still push
- [ ] Turn off Push on this device, close Chrome, reopen: still off
- [ ] Do not disturb on: the phone is silent and Home counts what's waiting
- [ ] Do not disturb off: everything appears in the app once, and the phone stays silent
- [ ] Demote an administrator with Do not disturb on: released, no flood

**Sign-out and access**

- [ ] Sign out: the next message is silent and the tray is cleared
- [ ] Sign out everywhere from the desktop: the phone goes silent
- [ ] Deactivate someone: the next message is silent; reactivate and reopen: it resumes
- [ ] Second account signs in on the same phone: only their alerts arrive

**Failure**

- [ ] Delete the Vault row `push_function_url`: messages still send, in-app works, no push
- [ ] Restore it: anything less than an hour old goes out

## 7. Risks

| Risk | Impact | What's in place |
|---|---|---|
| Delivery isn't guaranteed | Someone misses an alert. Android battery saving can delay Chrome, and Chrome must not be force-stopped | In-app stays the record |
| Every message buzzes | A busy chat could annoy people into turning push off | The chat-message switch; per-chat mute is the next step |
| Sign-out with no network | The browser can't always tell the server. Alerts stop anyway if unsubscribing works locally; otherwise neutral alerts continue until the next sign-in or the 90-day cleanup | Neutral text |
| First contact with the push service is slow | Turning on took 28 seconds on a brand-new Chrome profile here; it should be faster on an established one | The card closes straight away and shows an error if it fails |
| The address changes later | Everyone must turn push on again | Choose it before rollout |
| The private key leaks | Someone could send alerts to subscribed browsers, though only if they also hold the subscription details | Stored only in Edge Function secrets. Replace with `npm run push:keys`; browsers resubscribe on next open |
| Supabase project paused, or function down | Pushes older than an hour are dropped | In-app unaffected. Stuck-queue query in `docs/SETUP.md` |
| Reminders at night | A task due at 2am alerts at 2am | Phone Focus and Do Not Disturb modes; quiet hours later if asked |

**Not verified yet, because it needs the real thing:**

- A real Android phone or iPhone. Testing here used Chrome on Windows.
- A person physically tapping an alert. The tap handler is tested, but a script can't bring a window forward, so that one step only happens with a real tap.
- Supabase's hosted runtime and real `pg_net`. Locally the function ran on Deno, and a stand-in replaced Supabase's API and `pg_net`.
- Firefox, Safari and Edge. Their push addresses are accepted, but only Chrome was exercised.

## 8. What was tested (2026-11-02)

| Check | Result |
|---|---|
| `supabase/tests/rls.sql` on a local Postgres, with Supabase's parts stubbed | 431 checks pass: the existing 314 plus 117 new |
| Each rule broken on purpose, 8 ways | All 8 caught |
| Encryption against the worked example in RFC 8291 | Identical, byte for byte |
| Real Chrome, Google's real push service, the real function on Deno, the real SQL | Plain message, mention, replacing alerts, focused silence, chat messages off, wrong secret, and a gone browser cleaned up: all pass |
| The real built app in real Chrome, with `vercel.json`'s security headers and canned Supabase answers | Card, Not now, Turn on, Preferences, switching off and on, opening from an alert, sign-out: 29 checks pass, no console errors |
| `npx jest`, `npx tsc --noEmit`, `npx expo export --platform web` | All pass |
| `npx eslint .` | New code is clean. 5 errors and 1 warning remain in `public/theme-init.js`, which this work didn't touch |

## 9. Later: the phone app

Not started. Web push covers the team for now, so build this only when there's a reason, such as better reliability on phones or a store presence. Native code keeps working in the meantime: `src/features/notifications/push.ts` is a do-nothing version, and the switch stays hidden.

**The question that was unclear (Q2):** an installable phone app needs a permanent internal ID, written like a web address backwards, such as `com.yourcompany.daymark`. People never see it. It has to be chosen before the first build and can't practically change afterwards. If you have a company domain, use that. There's nothing to decide today.

**What it will take:**

- Identifiers, an Expo account, a Firebase project for Android, and a $99 a year Apple account if anyone needs iPhone
- A private install: Android APK by link, and iPhones by Ad Hoc, limited to 100 a year
- Set `EXPO_PUBLIC_*` values in EAS, because `.env` isn't uploaded. Build with `EAS_NO_VCS=1` while the repository has no commits
- `npx expo install expo-notifications expo-dev-client`, and fill in `push.ts` using the SDK 58 docs
- Add a token column to `push_subscriptions`, and a send path through the Expo Push Service to `send-push`, including its receipts. Everything else, including the queue, the checks and the wording, is reused
- **Effort:** about 2 days for push, plus 2 to 5 days to fix whatever the first phone build reveals, because Daymark has never run on a real phone

## Sources (read 2026-10-31 and 2026-11-02)

- [expo-notifications, SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/) and [Expo push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/)
- [EAS internal distribution](https://docs.expo.dev/build/internal-distribution.md) and [project upload](https://docs.expo.dev/build-reference/project-upload/)
- [RFC 8291: Message Encryption for Web Push](https://www.rfc-editor.org/rfc/rfc8291)
- [Supabase pg_net](https://supabase.com/docs/guides/database/extensions/pg_net) and [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions)
- [iOS requirements for web push](https://pushpad.xyz/blog/ios-special-requirements-for-web-push-notifications) and [Web Push in iOS](https://notificare.com/blog/2024/09/16/web-push-in-ios-add-to-home-screen/)
