# Daymark: Production Readiness and Media Optimization Audit

**Date:** 2026-11-01.
**Status:** Approved changes are implemented and tested. **Nothing has been deployed or committed.** Vercel itself has not been tested, because there is no Vercel project or credential here.

---

## 1. Executive summary and readiness

**Daymark is ready to deploy to Vercel as a web app, once you complete the manual steps in section 11.** It is an Expo single-page app that talks directly to Supabase, so Vercel only serves static files. There are no Vercel functions, workers or server-side file processing to fit within its limits.

| Area | Status |
|---|---|
| Web build | Passes from exactly the 200 files git would publish, on Node 24 |
| Routing and deep links | Fixed with `vercel.json`; tested on a local server following its rules |
| Security headers | Added; 0 policy errors on the screens and uploads tested |
| Uploads | Pictures optimized; every file type checked by content; tested against real storage |
| Dependencies | Expo patch updates applied; `expo-doctor` 20/20; 0 high-severity advisories |
| Database and security rules | Unchanged; all 313 checks pass |
| First-load speed | **Still 694 kB gzipped.** The icon fix wasn't approved, so this is the largest open improvement |
| Vercel, Linux build | **Not verified.** The first real Vercel build is the first proof |
| iPhone and Android | Code written, **not tested on a device** |
| Safari and Firefox | **Not tested.** All browser tests ran in Chromium |

**Compression against the 40–45% target** (shipped code; details in section 3):

| File type | Measured saving | Target met? |
|---|---|---|
| JPEG | 55.7–78.4% in 7 test photos, 87.0% on a noisy 24 MP photo (3 of these 8 were also scaled down) | **Yes**, no visible loss expected (SSIM at least 0.98) |
| PNG, transparent, over 100 KB | 91.6% in the one sample that qualified (as WebP) | Yes, transparency kept exactly |
| PNG screenshots | None: every method made them larger | No: original kept |
| PDF | None, by your decision | No: stored unchanged |
| Word, Excel (synthetic samples) | None: re-packing saved only 0–3.7% | **No: not safely achievable** |

**40–45% is not safely achievable for documents.** They are already compressed, and the only large saving left is shrinking pictures inside them, which changes the document.

---

## 2. Upload inventory and storage flow

There are no binary columns in the database. File bytes live in Supabase Storage, and tables hold only paths and metadata.

| Upload | Code | Bucket | Limits and types | Access | Optimization |
|---|---|---|---|---|---|
| Chat attachment | `src/features/chat/attachments.ts`, `Composer.tsx` | `chat-files` (private) | Stored 10 MB; images may be picked up to 25 MB. JPEG, PNG, WebP, GIF, PDF, TXT, CSV, DOC/X, XLS/X, PPT/X | RLS, then signed URL for 1 hour | **New:** see section 3 |
| Profile photo | `src/features/profile/photo.ts` | `avatars` (public) | 5 MB; JPEG, PNG, WebP | Public read, owner write | Unchanged. Web: 512 px JPEG. Phones: picker quality 0.85 |
| Backup restore | `src/features/backup/api.ts` | `chat-files` | Same as chat | Administrator flow | **Never**: its checksums are signed, so it stays byte-exact |

Tasks and task comments have no attachments.

**New chat upload flow**

1. Pick a file. Its type and size are checked.
2. Its bytes are checked against the claimed type. Mismatches stop here.
3. Pictures are optimized on the device. The composer shows "Optimizing…".
4. If the result is still over 10 MB, it's refused with a plain reason.
5. It uploads with `upsert: false` to a new random path, recording the original size and type in the Storage metadata. The composer shows "Uploading…".
6. The composer shows the final size and "saved N%".
7. On sending, the database trigger still sets type and size from Storage, so the client can't lie about them.

**Cleanup:** an unsent file is now removed when it's replaced, removed, or the person leaves the chat, including if the upload finishes after they left.

**Checksum:** Storage already records an `eTag` for every object, so no separate checksum is stored.

**Known remaining gaps**
- Closing the browser tab with an unsent file still leaves an orphan, because the app gets no reliable chance to clean up. This needs a scheduled server-side sweep (backlog).
- **One older orphan remains**, because removal wasn't approved: `094d6aca-…/21193359-…/Long_Day_Naturally_Nourished.png`, 2,196 kB.
- The content check runs on the sender's device. It stops mistakes and disguised files, not someone calling the Storage API directly. The bucket's type and size limits are the server-side rules.
- No thumbnails. Chat renders the full image in a 220×160 box. A thumbnail path needs a policy change (backlog).

---

## 3. Per-file-type strategy and measured savings

**How this was measured.** The shipped optimizer ran in Chromium. Scores compare the result against the source: SSIM (1.0 is identical; above about 0.98 is generally not visible) and PSNR (above about 40 dB is generally not visible). **No real user files were used.**

**Sample limits**
- JPEGs are Windows wallpapers. "Camera-style" rows re-save them at quality 95 to imitate a camera. Real phone photos have more noise, so results will vary.
- PNGs are the app's own icons and an Edge screenshot.
- PDFs were produced by Edge and pdf-lib.
- **Word and Excel samples are synthetic**, because this PC has no Office. Re-test with real files.

**Settings** are in one place, `IMAGE_SETTINGS` in `src/features/chat/imageOptimizer.ts`.

| Setting | Value | Why |
|---|---|---|
| JPEG quality | 0.85 | Reached the target without visible loss |
| WebP quality | 0.9 | Keeps text and edges clean |
| Long edge | 4096 px | iPhone browsers can't process a much larger canvas |
| Minimum saving | 10% | Below this the original is kept, which also prevents recompressing a re-upload |
| Minimum size | 100 KB | Small pictures have too little to gain |

### JPEG

| Sample | Before | After | Saved | Size change | Whole picture SSIM / PSNR | 100% crop SSIM / PSNR |
|---|---|---|---|---|---|---|
| img100 | 1,033 kB | 223 kB | **78.4%** | None | 0.9982 / 51.7 dB | 0.9980 / 50.6 dB |
| img102 | 1,390 kB | 387 kB | **72.1%** | 6400×4000 → 4096×2560 | 0.9955 / 49.0 dB | n/a (resized) |
| img104 | 680 kB | 192 kB | **71.8%** | None | 0.9980 / 52.9 dB | 0.9974 / 50.9 dB |
| img100 camera-style | 518 kB | 230 kB | **55.7%** | None | 0.9983 / 52.2 dB | 0.9980 / 51.6 dB |
| img102 camera-style | 1,693 kB | 388 kB | **77.1%** | 6400×4000 → 4096×2560 | 0.9954 / 49.1 dB | n/a (resized) |
| img104 camera-style | 508 kB | 198 kB | **61.0%** | None | 0.9980 / 53.1 dB | 0.9974 / 51.3 dB |
| Rotated photo | 680 kB | 205 kB | **69.8%** | Stays upright (2400×3840) | 0.9980 / 52.9 dB | 0.9975 / 50.9 dB |
| Noisy 24 MP photo | 15.3 MB | 1.98 MB | **87.0%** | 6000×4000 → 4096×2731 | 0.9815 / 45.1 dB | n/a (resized) |

- **img102 reaches 72% only because it's scaled down.** Without scaling, it saved 27.8% at this quality.
- Uploading any of our own output again saved **0.0%**, so the original was kept and not recompressed.
- Re-encoding removes EXIF data, **including GPS location**. That's a privacy gain, but camera details are lost. Originals kept under the 10% rule keep their EXIF.
- Wide-gamut colors may convert to sRGB (not measured).
- Encoding took 100–410 ms here. Low-end phones will be slower.

### PNG

| Sample | Before | After | Saved | Result |
|---|---|---|---|---|
| App icon, 1024×1024, transparent | 799 kB | 67 kB | **91.6%** | WebP, alpha exact, SSIM 0.9929, PSNR 44.1 dB |
| Report screenshot, 1440×2000 | 146 kB | 146 kB | 0% | Original kept: WebP was larger |
| Foreground icon, 79 kB | 79 kB | 79 kB | 0% | Original kept: under 100 KB |
| Grid, 54 kB | 54 kB | 54 kB | 0% | Original kept: under 100 KB |

- Before these rules, WebP saved 18–65% on the two small icons, and re-saving as PNG through canvas made every file larger (−20% to −106%).
- The file's name changes (`photo.png` → `photo.webp`), as you approved. Some older desktop programs can't open WebP.
- Safari can't encode WebP from a canvas, so the signature check keeps the original there (unit tested, not run on Safari).

### Other images
- **GIF:** unchanged, to keep animation.
- **Animated PNG and WebP:** detected and left unchanged.
- **WebP:** re-encoded at quality 0.9, kept only if it saves at least 10%.
- **Damaged images:** if a picture can't be decoded, the original is kept and the normal size limit still applies.

### Word, Excel, PowerPoint: stored unchanged

| Sample (synthetic) | Before | Re-packed at level 9 | Saving | Contents identical |
|---|---|---|---|---|
| Text DOCX | 7.9 kB | 7.9 kB | −0.0% | Yes |
| DOCX with 2 photos | 1,716 kB | 1,652 kB | 3.7% | Yes |
| XLSX, 8,000 rows | 221 kB | 221 kB | −0.0% | Yes |

These are already ZIP files, and re-packing also breaks any digital signature. Older DOC, XLS, PPT, plus TXT and CSV, are validated and stored as they are.

### PDF: stored unchanged, by your decision

The lossless `pdf-lib` pass was evaluated and not built. It saved 65.2% on a text PDF and 0.1% on a photo-heavy one, with zero pixels changed in pdf.js on 3 samples. It would add a library last published in 2022 and hadn't been tested in Adobe Reader or Apple Preview. Shrinking pictures inside PDFs safely would need a server tool such as Ghostscript or qpdf, which can't run in the browser, Vercel functions or Supabase Edge Functions.

### Integrity against real storage

Run through the real composer on the production build, in Demo Group 2, with security headers on. Each file was uploaded, downloaded through a signed link, compared by SHA-256, then removed. **No message was sent.**

| File | Picked | Stored | Saved | Stored type | Download identical | Removed |
|---|---|---|---|---|---|---|
| `img102.jpg` | 1,390 kB | 387 kB | 72.1% | JPEG, 4096×2560 | Yes | Yes |
| `rotated.jpg` | 680 kB | 205 kB | 69.8% | JPEG, upright 2400×3840 | Yes | Yes |
| `icon.png` | 799 kB | 67 kB | 91.6% | WebP, renamed `icon.webp` | Yes | Yes |
| `screenshot.png` | 146 kB | 146 kB | 0% | PNG, same bytes as source | Yes | Yes |
| `text.pdf` | 111 kB | 111 kB | 0% | PDF, same bytes as source | Yes | Yes |
| `mixed.pdf` | 3,128 kB | 3,128 kB | 0% | PDF, same bytes as source | Yes | Yes |
| `images.docx` | 1,716 kB | 1,716 kB | 0% | Word, same bytes as source | Yes | Yes |
| `data.xlsx` | 221 kB | 221 kB | 0% | Excel, same bytes as source | Yes | Yes |
| 15.3 MB photo | 15.3 MB | 1.98 MB | 87.0% | JPEG, 4096×2731 | Yes | Yes |

| Refused before any upload | Message shown |
|---|---|
| Program renamed `invoice.pdf` | "This file doesn't match its type (PDF). It may be damaged or have the wrong extension." |
| 26 MB image | "This image is 26.0 MB. Images can be up to 25 MB." |
| 11 MB PDF | "This file is 11.0 MB. Files can be up to 10 MB." |

- Leaving the chat with an unsent file: the file was readable before leaving and gone afterwards.
- Afterwards, live storage held only the same 2 files as before the test.
- An existing image message rendered under the security policy.

**Not tested:** cross-organization access by hand (the existing RLS suite still covers file rules), interrupted uploads on a real connection, real PDFs with signatures, and real Office files.

---

## 4. Database and Supabase performance

Reviewed read-only inside a `READ ONLY` transaction on the live project. PostgreSQL 17.11, 16 MB, max 60 connections, about 31 in use. Statement timeouts: anon 3 s, authenticated 8 s.

**Tables hold at most 17 rows, so query plans show only the shape, not behavior at scale.**

| Read | Time now | Note |
|---|---|---|
| Chat page (40 messages) | 3.9 ms | Fine |
| `list_my_groups` | 10.5 ms | Fine; watch as chats grow |
| My tasks | 1.8 ms | Fine |
| Unread count | 0.09 ms | Fine |
| Message search (`ilike '%…%'`) | 3.4 ms | Will scan all messages. Add `pg_trgm` near 100,000 messages |

**Already good:** no duplicate indexes; every policy using `auth.uid()` wraps it in `(select …)`; no bytes in rows; cron healthy (`daymark-task-series` 425 runs in a day, average 6 ms, maximum 53 ms, 0 failed).

**Proposed indexes: not applied, because you didn't approve them.** 37 foreign keys lack an index, but most only reference the single organization. These 10 are worth adding as data grows:

| Index | What it helps | Cost |
|---|---|---|
| `messages(reply_to_id)` | Deleting a message sets replies to null, which today scans all messages. **Most important** | Small write cost on each message |
| `notifications(message_id)`, `notifications(task_id)`, `notifications(group_id)` | Delete cascades | Small write cost on each notification |
| `group_reads(user_id)`, `department_members(user_id)` | Lookups by person | Small |
| `permission_grants(group_id)`, `groups(department_id)` | Deleting a chat or department | Small |
| `task_comments(author_id)` | Removing a person | Small |
| `audit_logs(actor_id)` | The "Changed by" filter | Small |

They won't change anything measurable today. Before applying, prove the difference on a temporary copy with about 200,000 rows, inside a transaction that is rolled back.

**Realtime**
- Published tables: `messages`, `notifications`, `organization_members`, `user_availability`.
- `useInboxStream` listens to all message inserts and deletes, with RLS limiting delivery. Cost grows with users × messages. Fine for a team; revisit at hundreds of concurrent users.
- DELETE events can't be filtered by chat, which is a platform limit.
- All 4 channels clean up on unmount.

**Polling:** presence every 15 s (paused when hidden), chat access and availability every 30 s, account every 60 s. About 100 active users would produce roughly 8–10 requests per second, which is acceptable.

---

## 5. Framework, Node and package compatibility

Clean run from **exactly the 200 files git would publish**, on Windows.

| Item | Version | Result |
|---|---|---|
| Node | 24.22.2 | No engine warnings |
| npm | 10.9.9 | `npm ci`: pass, 76 s |
| `engines.node` | `^22.13.0 \|\| ^24.3.0` | Vercel supports 22.x and 24.x. Set the project to 24.x |
| This PC's Node | 25.9.0 | **Unsupported.** Use `fnm use` (already installed). Vercel isn't affected |
| Expo | 58.0.19 → **~58.0.22** | Updated |
| React Native | 0.88.0 → **0.88.1** | Updated |
| expo-router | 58.0.26 → **~58.0.29** | Updated |
| expo-linking, expo-splash-screen, expo-system-ui, react-native-screens, jest-expo | Patch updates | Updated |
| expo-image-manipulator | **~58.0.16** | Added for phones only; not in the web bundle |
| React / react-native-web | 19.3.0 / 0.21.x | Compatible |
| TypeScript | 6.0.3 | Passes |
| `expo-doctor` | | **20/20** (was 19/20) |
| Force flags | None used | Neither `--force` nor `--legacy-peer-deps` was needed |

**Linux compatibility (Vercel builds on Linux; this PC is Windows)**
- Lockfile includes the Linux native packages (`lightningcss`, `@parcel/watcher`, `@unrs/resolver`, `@expo/modules-macros`, `noxcturnal`).
- All 632 local imports across 137 files match on-disk letter case, including the new files.
- All packages come from the npm registry. Only 3 have install scripts: `@parcel/watcher`, `fsevents`, `unrs-resolver`.
- **Not run on Linux.** There's no WSL or Docker here.

**Advisories (`npm audit --omit=dev`)**
- Before: 31 (2 high, 28 moderate, 1 low). After: **30 (0 high, 29 moderate, 1 low).**
- The moderate ones mostly trace to `glob` and `minimatch` in build tools. npm's only offered fix is downgrading Expo to 51, which **I did not do**. They don't ship to users.

**The `zod` override** in `package.json` (`eslint-plugin-react-hooks` → 4.6.6) is a lint-only pin. It causes no conflict, so it stays.

**Bundle (first-load JavaScript)**

| Build | `__common` | `entry` | Total gzipped | Total raw |
|---|---|---|---|---|
| **Current** | 2,945 kB / 401 kB gz | 1,119 kB / 293 kB gz | **694 kB** | 4.06 MB |
| With Expo tree shaking (trial only) | 759 kB / 194 kB gz | 1,106 kB / 290 kB gz | 483 kB | 1.87 MB |

The biggest part is `lucide-react-native` at 1,582 kB, the whole icon library, though the app uses 84 of about 1,900 icons. **This fix wasn't approved, so it wasn't made.** The recommended version is a small `src/components/icons.ts` that imports only the icons used. Expo's docs still call tree shaking experimental. Route-level splitting already works (40 files).

---

## 6. Vercel compatibility

| Concern | Finding |
|---|---|
| Build | `expo export -p web` → `dist/`. Passes with and without values |
| Routing | `web.output: "single"`. All paths fall back to `index.html`, except missing files under `_expo/` and `assets/`, which return a real 404 instead of HTML |
| Server code | None on Vercel |
| Edge Functions | `app-lock` and `invite-member` stay on Supabase |
| Background work | `pg_cron` on Supabase. No change |
| Realtime and chat presence | Browser ↔ Supabase WebSocket. Doesn't involve Vercel |
| Media optimization | On the device, before upload. Doesn't involve Vercel |
| Backup and restore | ZIP built in the browser; files go directly to Supabase |
| Local files or in-memory state | None on the server side |
| Cookies | None used. Sessions live in browser storage per address |
| Environment values | `EXPO_PUBLIC_*` are **fixed at build time**, so changing one needs a redeploy |
| Build without Supabase values | Succeeds, then the site shows a configuration notice. A forgotten value won't fail the build |
| Preview deployments | **Off by your decision:** values are set for Production only, so previews can't reach real data |
| Old tabs after a new release | A tab left open may request a file from the previous release and get a 404, which shows the app's error screen until reload. Vercel's fix for this, Skew Protection, is a paid feature |

**`vercel.json` as added:** install `npm ci`, build `expo export -p web`, output `dist`, rewrites, one-year cache for hashed files, and these headers:

| Header | Value |
|---|---|
| Content-Security-Policy | Scripts only from the app; styles from the app plus inline (React Native Web needs this); images and connections to the app and `*.supabase.co`; no frames, no plugins |
| X-Frame-Options | DENY |
| X-Content-Type-Options | nosniff |
| Referrer-Policy | no-referrer |
| Permissions-Policy | No camera, microphone or location. **Update this if a web feature ever needs them** |

The theme script moved from `index.html` to `public/theme-init.js`, so inline scripts can stay forbidden without a hash that could break across line endings.

---

## 7. Security and environment checklist

| Check | Status | Evidence |
|---|---|---|
| Secrets in files git would publish | Pass | Matches were only guard code, tests and placeholders |
| Secrets in Git history | Pass today | No remote, zero commits. Check again before the first push |
| `.env`, `.env.*` ignored | Pass | `.env` wasn't in the 200-file copy |
| `.env.example` | **Fixed** | Names only |
| Secrets in the built bundle | Pass | `service_role` and `sb_secret_` appear only in code that **refuses** such keys; no database URL or password |
| Client refuses a service-role key | Pass | `src/lib/config.ts` |
| Upload authorization and RLS | Pass | 313 checks; private bucket; signed URLs; no policy changed |
| Content validation | **Fixed** (client side) | Section 2 explains the limit |
| Security headers | **Fixed** | 0 policy errors on the screens tested |
| Edge Function CORS | Acceptable | `*`, but every call needs a bearer token and no cookies are used. Could be narrowed once there's a final address |
| Logs | Pass with a note | Supabase error messages and function replies, no message content or tokens. The `invite-member` reply is logged in the browser console |
| Auth redirect URLs | **Manual** | Section 11 |
| Custom SMTP | **Manual** | Built-in sender allows only a few emails per hour |
| Credential rotation | Not needed | Nothing was exposed |

**Your side:** the local `.env` starts with a stray bare URL line. It's harmless but worth removing.

---

## 8. Remaining backlog

| P | Item | Effort | Risk | Depends on | Done when |
|---|---|---|---|---|---|
| 1 | Icon bundle fix | S | Low | Your approval | First-load JS near 483 kB gz; all icons render |
| 1 | Test on Safari, Firefox and phones | S | n/a | A device or deployment | The checks in `docs/TESTING.md` pass |
| 2 | 10 indexes | S | Low | Your approval | Proof on temporary data; RLS checks unchanged |
| 2 | Remove the older orphan file | XS | None | Your approval | File gone; 1 file left in `chat-files` |
| 2 | Sweep for orphans from closed tabs | M | Low | A scheduled Edge Function | Unsent files older than a day are removed |
| 3 | Server-side content check | M | Medium | An Edge Function in the upload path | A mismatched file is refused even through the API |
| 3 | Chat thumbnails | M | Medium | Policy migration | Chat loads a small image; full size on open |
| 3 | Message search index | S | Low | About 100,000 messages | Search stays fast |
| 3 | Server PDF optimization | L | High | Outside worker | Separate decision |
| 3 | Narrow Edge Function CORS | XS | Low | Final address | Only listed origins succeed |
| 3 | Faster answer for a malformed task link | XS | None | None | `/tasks/not-a-real-id` doesn't sit on the placeholder for 10 seconds or more. It's the retry policy on a database 400; valid-format IDs answer at once |

---

## 9. Changes implemented and files modified

**Decisions you made:** keep only the optimized copy; PNG to WebP; PDFs unchanged; images up to 25 MB when picked; web on Vercel with the phone app to follow; this Supabase project is production with previews off; no domain work for now; Expo patch updates approved.

**Not done, because not approved:** icon bundle fix, 10 database indexes, removing the orphan file.

**Live changes:** none lasting. The upload test briefly stored and removed test files in `chat-files`. No schema, policy, setting or function changed.

| File | Change |
|---|---|
| `src/features/chat/fileContent.ts` | New. Checks bytes against the claimed type; detects animation |
| `src/features/chat/imageOptimizer.ts` | New. Settings and the keep-or-replace decision |
| `src/features/chat/encodeImage.web.ts` | New. Browser canvas encoder |
| `src/features/chat/encodeImage.ts` | New. Phone encoder using Expo's image module |
| `src/features/chat/attachments.ts` | 25 MB image pick limit, content check, optimization, Storage metadata, saving label |
| `src/features/chat/Composer.tsx` | Progress stages, final size and saving, removal of unsent files |
| `src/features/chat/__tests__/uploads.test.tsx` | New. 22 tests |
| `src/theme/__tests__/theme.test.tsx` | Follows the moved theme script; adds a check that inline scripts stay out |
| `public/theme-init.js`, `public/index.html` | Theme script moved to its own file |
| `vercel.json` | New. Build, routing, caching and security headers |
| `.env.example` | New. Names only |
| `package.json`, `package-lock.json` | Expo patch updates; `expo-image-manipulator` |
| `docs/SETUP.md` | New section 9 on deploying |
| `docs/TESTING.md`, `docs/SECURITY_MODEL.md` | Upload, deployment and header notes |

---

## 10. Commands and results

**Clean copy of the 200 files git would publish, Node 24.22.2, npm 10.9.9:**

| Command | Result |
|---|---|
| `npm ci` | Pass, 76 s, 0 engine warnings |
| `npx expo-doctor` | 20/20 |
| `npm audit --omit=dev` | 30: 0 high, 29 moderate, 1 low |
| `npx tsc --noEmit` | Pass |
| `npx expo lint` | Pass |
| `npm run format:check` | Pass |
| `npx jest` | **18 suites, 532 tests, all pass** |
| `expo export -p web` without values | Pass, 32 s |
| `expo export -p web` with placeholder values | Pass |
| Scan of the build for database URL or password | 0 files |

**Real project:**

| Check | Result |
|---|---|
| `npm run test:db` on the live project, always rolled back | **313 checks pass** |
| Production build on a local server following `vercel.json` | Pass |
| Routes `/`, `/sign-in`, `/tasks/123`, `/chats/abc?x=1` | 200, app shell |
| Missing `/_expo/…` and `/assets/…` files | 404 |
| Headers on a deep link; cache header on hashed files | Present |
| `/home`, `/calendar`, `/tasks`, `/tasks/create`, a chat, `/admin/members`, `/admin/audit-log`, `/notifications`, signed in | All render, none crashed |
| Unknown task ID in valid format | Neutral "You don't have access" page |
| Security-policy errors during all of the above | **0** |
| Real-storage upload and download | Section 3: all pass |

**The local server is my own stand-in. It proves the routing and headers are sensible, not that Vercel behaves identically.**

---

## 11. Remaining blockers and manual steps

Full steps are in `docs/SETUP.md` section 9.

**GitHub**
1. Run `git status` and confirm `.env` and `.env.provision` aren't listed.
2. Commit and push to a private repository. Nothing has been committed yet.

**Vercel**
1. Import the repository. Leave the preset as "Other".
2. Set Node to 24.x.
3. For **Production only**, add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. **Never add the service-role key or database password.**
4. Deploy and note the address.

**Supabase, once you have the address**
1. Authentication → URL Configuration: set the Site URL, and add `<address>/account/reset-password` and `<address>/account/accept-invitation`.
2. Edge Functions → Secrets: set `APP_LOCK_ORIGINS`. Until then biometric unlock isn't available there, but the PIN works.
3. Authentication → SMTP: set up an email provider before inviting people.
4. Check the plan, because free projects pause when inactive, which also stops repeating tasks.

**Only a real deployment can verify:** the Linux build, Vercel's handling of the Node range and rewrite pattern, live headers, and email links on the final address.
