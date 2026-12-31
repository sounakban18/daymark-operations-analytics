# UI Redesign Audit (2026-10-27)

## What the six references share

| Pattern | Seen in | Daymark adoption |
|---|---|---|
| Neutral canvas with clearly separated white cards (big radii, ~20–28px), no heavy shadows | all | Canvas a step darker than cards in light mode; card radius 20; hairline borders only |
| One saturated accent + **ink (near-black) for selection/emphasis** | Lemon AI (lime + black), construction (orange + black), task apps | Keep Daymark's muted-red brand accent for primary CTAs; selection states (segmented, active nav, chosen chips) use ink |
| Fully pill-shaped buttons, chips, segmented filters, search | all | Buttons/chips/search become pills; inputs get 14px radius |
| Circular icon buttons for back/actions in headers | Lemon AI, construction, doctor | `IconButton variant="surface"` (round, bordered) in page headers |
| Large friendly greeting + bold headline on Home, avatar + bell top-right | task apps, construction | Home hero: greeting, name, summary headline, avatar/bell |
| Progress/summary card at top of Home | green task app, construction | "Today" summary card (overdue / due in 48h / in review) with actions |
| Horizontal day strip with rounded day pills, selected filled | task app, doctor, Lemon (date chip) | Calendar week strip restyled; today dot |
| Task cards: title, chips, date row with icon, assignee avatar | all task refs | `TaskCard` replaces dense list rows |
| Chat bubbles: inbound on light surface, outbound on dark; quick chips; pill composer + round send | Lemon AI | Mine = ink bubble right-aligned, others = surface bubble left with avatar; pill composer, round ink send |
| Floating capsule bottom nav with active pill | construction, task apps | Floating capsule (in layout flow, never covers content), active item ink pill |
| Circular photo avatars | all | `Avatar` becomes circular and supports uploaded photos |

Not adopted: decorative gradients and illustrations (task app 1), stock-photo heroes (doctor), fake metrics (budget charts, "replies in 5 sec").

## Current inconsistencies (before)

- Mixed radii (10/12) and rectangular buttons next to pill chips.
- Selection colors inconsistent: sidebar used brand red fill, segmented used ink, chips used red tint.
- Light canvas (#FEF8F5) and cards (#FFF) were nearly indistinguishable, so pages read flat.
- Task lists were dense text rows; metadata (status, priority, due) competed with the title.
- Chat messages were flat rows with no bubble or ownership distinction.
- Avatars were initials only; there was no profile photo.
- Bottom tabs were a plain bar; header actions were bare icons.
- Missing semantic tokens: info, selected, disabled, focusRing, sizes, motion.

## Shared rules (implemented in `src/theme/tokens.ts`)

- Colors: semantic only (`background`, `surface`, `surfaceSubtle`, `surfaceMuted`, `surfaceRaised`, `text`/`textMuted`/`textSubtle` = primary/secondary/muted, `border`, `borderSubtle`, `primary`, `onPrimary`, `primaryHover`, `primarySurface`, `selected`/`onSelected` (ink), `info`/`infoSurface`, `success`, `warning`, `danger` + surfaces, `disabled`, `focus`, `overlay`). Each has a tuned dark value; contrast is unit-tested.
- Radii: `sm 6`, `control 14`, `surface 20`, `sheet 24`, `pill 999`, avatars circular.
- Sizes: touch target 44, small control 36, icon 16/20/24; motion 120/200 ms (disabled under reduce-motion).
- Spacing: 4/8 rhythm (unchanged).

## Screens and components updated

Primitives (Button, IconButton, TextField, SearchField, Segmented, ChipSelect, Card, ListRow, PageHeader, Badge, Avatar, Sheet), AppShell (sidebar, floating bottom nav, TopActions), Home, Tasks list/cards, Calendar strip, Chat list + conversation + composer, Profile (+ photo), and Auth card. Approvals, Notifications, Admin and the forms inherit the primitives.

## Functionality that must stay unchanged

Routes and URLs; Supabase auth flows (sign-in, recovery, invitation, forced password change); permission-aware navigation and `RequirePermission`; every RLS-backed query and mutation; task status transitions, assignment, checklist, comments; submit/approve/request-changes; message send/retry/replies/mentions/realtime and message → task; notification read state and neutral wording; admin members/invite/grants/departments/groups/audit; theme preference storage (`system | light | dark`, profile sync, no-flash script).

The only schema addition is profile photos: `profiles.avatar_path` plus an `avatars` Storage bucket and policies (see `SECURITY_MODEL.md`).

## Themes (2026-10-27)

Color theme and appearance are separate choices: `colorTheme` (`daymark` | `yy`) × `preference` (`system` | `light` | `dark`). Each theme is a light + dark `Palette` with identical keys (contract-tested) in the `themes` registry in `tokens.ts`; adding a theme means adding one registry entry plus the id in the `profiles_color_theme_known` check.

| Theme | Canvas / cards | Actions & selection | Accent (charts, headline highlight) | Status chips |
|---|---|---|---|---|
| Daymark | warm paper / white (dark: warm charcoal) | muted red primary, ink selection | = primary | tinted fill |
| YY (from the "orange construction app" reference) | cool gray `#EDEDEF` / white, borderless feel (dark: `#0E0E10` / `#19191C`) | black pills (dark: near-white) | orange `#E85418` light / `#FF7A45` dark | outlined |

The reference orange `#F25C1F` measured 2.84:1 on the YY canvas, so it was nudged to `#E85418` (≥3:1, the bar for graphics and large text). Accent is never used for body text.

**Glass** (`src/components/ui/Glass.tsx`): only on small floating UI, namely the bottom nav capsule and sheet backdrops. It uses `backdrop-filter: blur() saturate()` on web; native, browsers without support, and OS "reduce transparency" get the opaque `glassFallback` token. It is never used on lists or reading surfaces.

**Motion** (tokens `motion.fast/base/chart`): press scale 0.98, chart bars grow in once, sheets slide. Every one is off under reduced motion. Global CSS transitions are limited to color properties.

**Data-backed additions:** Home "Your week" (completion %, completed per day for the last 7 days, open tasks by status) from `useMyWeekStats`, which reads only tasks assigned to the signed-in user under RLS. Task cards show checklist progress (`x/y`). No static or demo numbers; an empty week shows "—", not 0 %.
