# Reference Audit — `stitch_daymark_team_workspace.zip`

The archive has 12 screens (each a `screen.png` + Tailwind `code.html` export) and one design system (`warm_operational_minimalism/DESIGN.md`). The HTML is static mock markup with hard-coded data. It served as visual input only; no markup was copied.

## Screens reviewed

| Reference | What it shows | What Daymark keeps |
|---|---|---|
| Authentication / sign in | Logo, email + password, a **"rapid access persona" demo switcher**, "SSO", "remember 30 days", security footer | Email + password, forgot-password link, calm centered card. **Dropped:** the persona/role switcher (the spec forbids role selection at sign-in), the fake SSO button, the fake cluster/TLS badges |
| Admin — organization & members | KPI cards, role hierarchy banner, member table, department allocation bars, "security vault" | Member list (name, email, role, status), invite, role/status edit, protected Platform Owner. **Dropped:** vanity KPIs, allocation bars, fake MFA toggles |
| Chats (desktop) | 3 panes: conversation list, thread, convert-to-task inspector with checklist | List + thread split on wide screens. Converting a message opens the task form, prefilled from the message |
| Chats (mobile) | Pills, cards with "Actionable" blocks, FAB | Plain conversation rows with unread/mention badges; message actions in a sheet (no hover-only actions) |
| My Tasks + inspector | KPI cards, list/board/calendar toggles, task cards, side inspector, checklist, activity, submit for approval | Tabs (Mine / Assigned by me / Group / Completed), rows, detail route with checklist, comments, submit for review. **Dropped:** board view, export, "sprint capacity" donut |
| Mobile to-dos | Due/urgent/done counters, stale banner, task cards | Due-soon/overdue counts on Home; overdue shown in text *and* color |
| Calendar (desktop) | Month grid, inspector, horizon list, "all systems nominal" | Week strip + agenda (Overdue / day / upcoming). **Dropped:** month grid (agenda covers it), capacity bars, status tiles |
| Mobile calendar | Week strip, "deadlines in next 48h", today blocks, upcoming list | Taken almost as-is: week strip + agenda sections |
| Review & approvals (desktop) | Queue, SOP checklist, artifacts, telemetry, radio decision, attestation checkbox | Queue → task detail with **Approve** / **Request changes (comment required)** and an append-only review history. **Dropped:** "approve conditional", telemetry, batch approve, SLA metrics |
| Request-changes modal | Category select, checkpoints, notes, SLA, ping toggle, draft | One dialog: required comment, then submit. No drafts, no fake SLA |
| Mobile approvals | Cards with Approve / Request changes | Same pattern in the approvals list |
| Notification center | Tabs (All/Warnings/Mentions), critical warnings, deadlines, mentions with inline actions | All / Unread tabs, typed rows, mark read / mark all read. Content comes from RLS-checked joins, so nothing leaks |

## Design tokens (consolidated)

`DESIGN.md` defines two palettes that overlap but disagree: the Material-style YAML block (`primary #a82f31`, `surface #fef8f5`) and the prose roles (`primary #C94747`, background `#F8F6F1`, text `#292725`). Daymark keeps **one canonical set**, the master prompt's palette, which follows the YAML values. `#C94747` on white measures 4.4:1 and fails AA for small text; `#A82F31` measures 6.1:1 and passes. The full light and dark sets are in `src/theme/tokens.ts`, with a contrast unit test in `src/theme/__tests__/contrast.test.ts`.

- Radii: 12 for surfaces, 10 for inputs/buttons, pills for chips, 8 for avatars (rounded squares).
- Spacing: 4px/8px rhythm (`space` scale 4…32).
- Type: Plus Jakarta Sans for headings, Inter for body, both bundled through `@expo-google-fonts`. Counts and times use tabular numerals.
- Depth: tonal surfaces and hairline borders. The only shadow is a single soft one on overlays.

## Reusable patterns

- Status/priority pills (`Badge`) in the sage / amber / red / lavender variants.
- A "From chat" link chip on tasks converted from a message (lavender).
- Checklist rows with progress ("1 of 3").
- Bottom tab bar on mobile (Chats, Tasks, Calendar, Alerts) and a left sidebar on desktop with counts.

## Contradictions and simplifications applied

1. The role switcher at sign-in conflicts with "no role selector" and was removed.
2. "Light mode only" in DESIGN.md conflicts with the System/Light/Dark requirement. Daymark adds a first-class dark palette.
3. The references use a 3-pane layout everywhere. Daymark uses split view only for Chats on wide screens; every other module is list → detail.
4. KPI cards, capacity bars, telemetry, SLA badges, exports and "security vault" panels are vanity or fake data and were dropped.
5. Task IDs such as `#TK-1082` imply a sequence. Daymark shows UUID-backed records by title. The ID is never exposed in the UI.
6. "Approve conditional" and "dual sign-off" toggles have no defined semantics, so the workflow is **submit → approve | request changes**.
7. Notification "Nudge", "Reschedule" and "Snooze" actions have no backend. Rows link to the item instead.
