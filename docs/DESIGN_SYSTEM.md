# Design system (Apple style)

Daymark uses iOS-style typography, grouped lists, glass navigation and soft spring motion. Shared components live in `src/components/ui/` and design tokens in `src/theme/tokens.ts`.

## Foundations

| | |
|---|---|
| **Color** | iOS system neutrals: grouped background `#F2F2F7` / `#000`, secondary surfaces `#FFF` / `#1C1C1E`, label grays. Each color theme only sets the tint. Theme ids stay stable (`profiles.color_theme`): Daymark (red), Graphite (`yy`), Blue (`ocean`), Green (`forest`), Indigo (`dusk`). Every palette passes WCAG AA, enforced by `theme.test.tsx`, which is why the tints are Apple's accessible variants (for example `#0066CC`, not `#007AFF`). |
| **Type** | iOS uses the system face (SF Pro). Android bundles [Inter](https://github.com/google/fonts/tree/main/ofl/inter) as one variable font. Web prefers the Apple system face and serves a local Latin Inter WOFF2 where needed. Both Inter files use the [SIL Open Font License](../public/assets/fonts/Inter-OFL.txt). The type scale uses 34, 28 and 22 for titles, 17 for headlines and body text, 15 for labels and 12 for captions. |
| **Shape** | 8-pt grid. Radii are 12 (fields), 22 (cards), 32 (sheets) and capsules for buttons. Continuous ("squircle") corners on iOS. |
| **Icons** | Lucide, tuned to read like SF Symbols: about 2 px strokes, heavier when selected, thin for empty states. |
| **Motion** | iOS curve `cubic-bezier(0.32, 0.72, 0, 1)` and soft springs, on opacity and transform only. Everything respects "Reduce motion". |

## Wallpaper and glass cards

- **Wallpaper (`Backdrop`).** Three soft tint blobs per theme (`ambientA/B/C`) over the background color. It is static.
  - **Web:** painted once for the whole app as one CSS gradient layer in the root layout. Screens are transparent (`Canvas`, `nativeOnly()`).
  - **Native:** each screen paints its own static SVG, so native push transitions never show the previous screen through. `Canvas opaque` paints it inside Modals too (lock screen).
- **Glass cards (`glassCard()`).** A translucent `card` fill, a hairline `glassBorder`, a bright inset `glassHighlight` and a soft shadow (none on Android). The wallpaper is already soft, so cards look frosted without real blur, at no GPU cost.
- **Controls on glass** use Apple's translucent `fill`: text fields, search, segmented track, chips, stat tiles and passcode keys.
- **Contrast.** `theme.test.tsx` blends the real layers and checks AA in every palette: text on each wallpaper blob, then text, links and status colors on a card over each blob, then gray text on a control over that card. Light blobs stay pastel and dark blobs stay deep for this reason.

## Glass, and when there isn't any

`Glass` is used only for chrome: the tab bar, the nav bar once content scrolls under it, and toasts.

| Platform | What draws it |
|---|---|
| iOS 26+ | Apple's Liquid Glass (`expo-glass-effect`) |
| Web | CSS `backdrop-filter`, only when supported and the device has more than 4 GB of memory and more than 4 cores |
| Android, older iOS, low-end devices, "Reduce transparency" | An opaque surface with the same layout and no GPU cost |

Lists, cards and sheets are always solid, so long screens stay cheap to scroll.

## Components

- **Screen and PageHeader.** This is the iOS navigation pattern. A sticky nav bar holds the back circle and actions. The large title scrolls under it, and the bar turns to glass while the compact title fades in. It runs on the native driver, so the JavaScript thread does no work while scrolling.
  - `eyebrow` adds the small date line used on Home.
  - `large` keeps a large title in custom lists, such as Chats.
- **Card / ListRow.** Inset grouped lists. Use `Card list` for rows that run edge to edge with inset separators. `icon` gives a Settings-style tile. `destructive` makes the tile and title red, for anything that removes or ends something.
- **Buttons.**
  - Filled: tint capsule.
  - `secondary`: gray fill with tint text.
  - `ghost`: plain tint text.
  - `destructive`: tinted red.
  - `ink`: black or white.
  - `IconButton variant="surface"`: the iOS 26 circle button.
- **Fields.** Gray-fill text fields with a soft focus ring, a capsule search bar, Reminders-style round checkmarks, tint chips, and a green iOS switch.
- **Segmented.** One thumb that springs to the chosen option. Use it for switching views, chips for choosing a value, and buttons for actions. Keep it to what fits on a phone; put the rest behind a "More views" sheet rather than scrolling sideways.
- **Sheet.** A floating iOS 26 sheet with a grabber, a centered title and a circle close button. The backdrop fades and the panel springs up. Confirm buttons stack like an action sheet on phones.
- **Feedback.**
  - Contacts-style monogram avatars.
  - Apple "content unavailable" empty states.
  - Banners with status symbols.
  - Dynamic-Island-style toasts.
- **Shell.**
  - Phones: a floating glass tab bar whose selection pill springs between tabs.
  - iPad and desktop: a macOS sidebar with tinted symbols and an accent-filled selection.

## Screens

| Screen | Treatment |
|---|---|
| Home | Health-style date eyebrow and large greeting. Widget tiles with big numbers, an Activity-style week chart, grouped lists |
| Chats | iMessage: monogram group avatars, unread capsules, a white canvas with gray incoming and tint outgoing bubbles, and a capsule composer with an up-arrow send button |
| Tasks | Reminders: a status ring, then title, badges and a slim progress bar |
| Calendar | Apple Calendar week strip: today in the tint, the chosen day in a filled circle |
| Profile, More, Admin, Notifications | Settings-style grouped lists. Sign out is a red action |
| Sign-in, lock screen | App icon and large title. The passcode keypad has filled round keys with ABC letters |

## Interaction details

- **Switch (`Toggle`):** Apple's UISwitch on iPhone. Elsewhere, a matched 51×31 switch: the white thumb springs across and the green fades in (native driver). It is `role="switch"` with `aria-checked`, and works from the keyboard.
- **Haptics (`lib/haptics.ts`):** a selection tap on tab changes, segmented changes and switches. Phones only; it's ignored on web or when the native module is missing.
- **Loading:** three skeleton rows with a soft pulse (one native-driver loop), static under reduced motion.
- **Entrance:** the first six sections of a screen fade and rise in, 45 ms apart.
- **Accessibility:** react-native-web no longer emits `aria-*` from `accessibilityState`, so `Pressy` mirrors it (`aria-checked`, `aria-selected`, `aria-disabled`, `aria-busy`, `aria-expanded`).
- **Tap sizes:** buttons, chips and view switchers are at least 44 px tall to tap. The view switcher's track stays smaller; only its touch area grows.
- **Headings and titles:** `PageHeader` sets the browser tab and is the page's `h1`. `SectionTitle` and sheet titles are `h2`. `Screen` is the page's `main` region.
- **Saving:** switches and chips may save straight away, and every save shows a toast or a visible result. Anything that removes access, stops something or archives asks first.
- **Mobile web:** controls can't be text-selected and have no long-press callout. Inputs are at least 16 px, so iOS doesn't zoom on focus. There is no tap highlight.
- **Reduce transparency:** the OS setting (on Windows, "Transparency effects" off) turns the blurred bars opaque. Cards keep their translucency because their contrast is verified.

## Measured (2026-10-30, browser pane at 375 px)

- Scrolling Home: 100 fps (the display's refresh rate), no slow frames, worst frame 10 ms. Same with real blur forced on the tab bar.
- About 980 DOM nodes on Home, and 1 wallpaper layer. At most 2 blur layers (tab bar and nav bar), plus 1 for the chat composer.
- No horizontal overflow at 320 px.
- Not measured: a real low-end phone (needs a device or a development build).

## Performance rules

1. No blur on lists, cards, sheets or backdrops.
2. Animate only opacity and transform, on the native driver. The only exception is the segmented thumb (one view).
3. No web fonts.
4. Web CSS transitions limit themselves to color, plus transform and opacity on pressables.
