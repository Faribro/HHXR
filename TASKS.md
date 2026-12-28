# Task Checklist & Change Log
## SAMADHAAN OS • HHXR — Multi-State Clinical Follow-Up & ART Linkage System

---

## Master Execution Checklist

### Group 1 — Repo Cleanup & Zero-DB Foundation
- [x] Strip binary bloat (`bin/gh.exe`, `gh.zip`, `gh-installer.msi`) and `public/models/` face-api shards (`67.92 MB` → `0.34 MB`).
- [x] Remove Prisma/PostgreSQL (`prisma/`, `lib/prisma.ts`, `.env.pooler`, `@prisma/client`).
- [x] Remove PC role (`app/dashboard/pc/*`), WebAuthn routes, and Kiosk components.
- [x] Configure `lib/env.ts` for `HHXR_STATES_ROOT_FOLDER_ID`, `SAMADHAAN_OS_BASE_URL`, `SAMADHAAN_HHXR_FOLDER_URL`, and `HHXR_SNAPSHOT_GCS_URI`.
- [x] Configure NextAuth RBAC strictly for `PM`, `SPM`, and `ME` roles.

### Group 2 — Google Sheets-Native Engine & Write-Back API
- [x] Implement dynamic state folder & twin-tracker discovery in `lib/driveDiscovery.ts` & `lib/sheetsEngine.ts`.
- [ ] Inspect live representative state Sheets (e.g., Madhya Pradesh) with GCP ADC to verify exact header aliases.
- [x] Build header-name column resolver and `Patient ID` join engine (`lib/clinicalMapper.ts`).
- [x] Build `DDMMYYYY` / `YYYY-MM-DD` / Excel serial parser and `Jan' 26` / `18th Feb'26` display formatters (`lib/dateUtils.ts`).
- [x] Implement in-memory rollup cache + gzipped GCS snapshot hydration.
- [x] Implement `PATCH /api/v1/linelist/follow-up` (`values.batchUpdate`, whitelisted columns, optimistic row check, IST audit stamp, zero deletions).
- [x] Implement read APIs (`/api/v1/pm/summary`, `/api/v1/states`, `/months`, `/calendar`, `/linelist`, `/inmate/[inmateId]`, `/imaging/resolve`, `/imaging/[inmateId]`, `/sync`, `/api/health`).

### Group 3 — 4-Tier MoHFW UI/UX & `vertex.tsx` Refactor
- [x] Build Level 0: PM Consolidated View (`/dashboard/pm`) with 5-card KPIs, state table, heatmap, and zero side drawer.
- [x] Build Level 1: State Month-Wise Summary Breakdown (`/dashboard/[state]`) with 12 month cards and state heatmap.
- [x] Build `components/hhxr/vertex.tsx` for Level 2 (`/dashboard/[state]/[month]`): expanded full-month calendar, tight header spacing, Vertex Trends sidebar, no linelist below.
- [x] Build Level 3: Daily Linelist (`/dashboard/[state]/[month]/[day]`) with ordinal date title (`18th Feb'26`), Day/Month KPI toggle, and Actions dropdown vertical clinical timeline (green `Done`, blue `Next Step`, SAMADHAAN `.dcm`/`.pdf` links, no "Mark Linkage Completed").
- [x] Build Level 4: Prefilled Contextual Update Form with inmate context banner, 4-step stepper, conditional HIV+ ART Linkage block, and `Save & Write-Back to Google Sheets`.

### Group 4 — Verification, QA Gates & Cloud Run Deployment
- [x] Add unit tests for header mapping, join logic, ordinal date formatting, and write-back guardrails (`tests/sheetsEngine.test.ts` — 6/6 passing).
- [x] Pass all 4 quality gates: `type-check`, `lint --quiet`, `test`, `build` (`EXIT 0`).
- [ ] Verify `medical-migration-sa` Sheet permissions (Viewer on PC Trackers, Editor on SPM & M&E Trackers).
- [ ] Deploy to Cloud Run (`--project=medical-migration --region=asia-south1 --no-use-http2 --no-cpu-throttling`, `cs-p3-production` untouched).
- [ ] Verify live PM view, MP month-wise breakdown, Vertex calendar, daily linelist, `.dcm`/`.pdf` links, and live Sheets write-back.

---

## Change Log
- **2026-12-23 18:27 IST** — Pass 22 Pre-Flight Audit & Production Release: verified Passes 17–21B (`UI_HITS: 0`, `type-check`, `test` 50/50, `lint --quiet`, `build` EXIT 0, watermark-free `public/media/*`, strict `PM`/`SPM`/`ME` designation allowlist, zero fallback codes in production, zero secrets leaked), synced docs, committed & pushed to `origin/main`, and deployed to Cloud Run `samadhaan-os-hhxr` (`medical-migration`, `asia-south1`).
- **2026-12-23 18:25 IST** — Pass 21B Embedded Rusty Iron Lock Plate Alignment, Designation Pruning & Watermark Crop (`public/media/*`, `lib/accessCodesService.ts`, `DiegeticLockTerminal.{tsx,module.css}`, `LockupGateExperience.tsx`, `tests/accessCodesService.test.ts`): cropped bottom-right watermark out of all 4 media assets via `ffmpeg` (`0.86` top-left 16:9 crop), pruned designations strictly to `PM`/`SPM`/`ME`, removed LCD header text (`SAMADHAAN OS` / `LOCKED`), swapped `DESIGNATION` above `STATE / SCOPE` with smart pairing & custom dark ARIA listboxes, rebuilt weathered rusty steel `3×4` keypad (`1–9`, `×`, `0`, `↵`), and pinned keypad dead-center inside the 4 corner hex bolts via a shared `16:9` cover-locked stage.
- **2026-12-23 17:52 IST** — Pass 21 Interactive Lockup Gate, Diegetic Mechanical Keypad & `_HHXR_Access_Codes` Server Auth (`public/media/*`, `lib/lockGateMachine.ts`, `lib/lockAudioEngine.ts`, `lib/unlockRateLimiter.ts`, `lib/accessCodesService.ts`, `app/api/auth/lock-options/route.ts`, `app/api/auth/unlock/route.ts`, `components/hhxr/DiegeticLockTerminal.{tsx,module.css}`, `components/hhxr/LockupGateExperience.tsx`, `app/login/page.tsx`, `tests/lockGateMachine.test.ts`, `tests/accessCodesService.test.ts`): transcoded 7.2s video (`1.13 MB` WebM, `1.34 MB` MP4) + WebP posters, built finite state machine + Web Audio gate-unlock synth + constant-time SHA-256 Sheet auth + rate limiter + NextAuth JWT session cookie issuance + bolted 3D mechanical keypad UI; localhost-only gate held.
- **2026-12-23 16:45 IST** — Pass 20B Railway-Track Month Navigation Rail (`MonthNavBar.tsx`): added full-height `divide-x divide-[#1A1A1A]` vertical sleepers across all 12 months, replaced solid `#0A0A0A` active fill with pure-white compartment + sliding `3px solid #0A0A0A` inner border (`data-testid="active-month-border"`) + centered `2px` underline, removed dual-layer `<clipPath>` inversion in favor of a single uninterrupted 5-color sparkline with white-halo vertex dots on non-zero months only; localhost-only gate held.
- **2026-12-23 16:40 IST** — Pass 20 Swiss Scroll-Compacting Sticky Header (`TopHeader.tsx`, `lib/useScrollHeader.ts`, `tests/scrollHeader.test.ts`): implemented `56px → 44px` hysteresis scroll-compacting sticky header with short-page guard, GPU-only `2px` `#1E3A8A` `scaleX` progress hairline, bold `SAMADHAAN OS` + matte-black `HHXR` badge, scroll-revealed center route context, unified `1.5px #0A0A0A` segmented Bell + `<STATE> · <ROLE>` utility bar with inline crimson count badge, flat Swiss popovers, print rules, and 3 unit tests in `tests/scrollHeader.test.ts`; localhost-only gate held.
- **2026-12-23 16:28 IST** — Pass 19 Swiss Activity Heatmap (`ConsistencyHeatmap.tsx`): replaced soft shadow card with `1.5px solid #0A0A0A` `rounded-[2px]` frame, uppercase `13px` bold header, flush segmented `AVAILABLE_YEARS` toggle (`bg-[#0A0A0A]` active), bold `11px` `JAN`–`DEC` & `MON`/`WED`/`FRI` labels, `rounded-[1px]` square tiles (`#F0FDF4`, `#86EFAC`, `#22C55E`, `#15803D`, `#14532D`), flat Swiss hover/focus tooltip with edge clamping, `aria-label` per cell, `motion-reduce:transition-none`, and active-date click-through to `/dashboard/[state]/[YYYY-MM]/[YYYY-MM-DD]`; localhost-only gate held.
- **2026-12-23 15:42 IST** — Pass 18D Infinite Rightward Parallax & Dynamic IST Theme (`istDayPhase.ts`, `ClosedSettingsBackdrop.tsx`, `CascadeKpiStrip.tsx`, `CascadeKpiStrip.module.css`, `tests/istDayPhase.test.ts`): added hydration-safe IST (`Asia/Kolkata`) 4-phase palette (`morning`/`day`/`evening`/`night`, 60s refresh), seamless dual-tile `w-[200%]` rightward parallax (`parallax-far` `120s`, `parallax-mid` `60s`, constant during `DISPATCH`, frozen on pause/reduced-motion), conditional headlamp & lamps off in bright `day`, `PRISONS & OCS · CARE CASCADE · <Phase> IST` top-left label, and unit tests in `tests/istDayPhase.test.ts`; localhost-only gate held.
- **2026-12-23 15:29 IST** — Pass 18C Addendum Daylight Institutional Theme Override (`ClosedSettingsBackdrop.tsx`, `CascadeKpiStrip.module.css`, `CascadeKpiStrip.tsx`): switched twilight palette to crisp daytime sky (`#dbeafe → #eff6ff → #fef3c7`, `1.5px solid #0a0a0a`, zero shadow), daylight haze `.ocsSkyGlow`, dressed-stone masonry `.gatePier`, concrete/slate building gradients with `#334155` strokes, `#1e293b` recessed arch, daylight glass windows, `#f0fdf4`/`#15803d` emerald clinic cross badge, glare-free `#475569` pickets/caps, and dark-ink `text-[#0f172a]/80` top-left label; localhost-only gate held.
- **2026-12-23 15:26 IST** — Pass 18C Refined Prisons & OCS Architectural Backdrop (`ClosedSettingsBackdrop.tsx`, `CascadeKpiStrip.module.css`, `CascadeKpiStrip.tsx`): replaced moon/stars/mountains/tunnel piers with pure static `aria-hidden` OCS institutional horizon (`viewBox="0 0 1320 180"`, `preserveAspectRatio="xMidYMax slice"`, zero searchlight clutter, emerald clinic cross clear of controls), added `.ocsSkyGlow` and `.gatePier`, added quiet top-left `PRISONS & OCS · CARE CASCADE` label, kept locomotive/coaches/viaduct/props untouched, localhost-only gate held.
- **2026-12-23 15:14 IST** — Pass 18B Night-Viaduct Steam Locomotive Convoy (`CascadeKpiStrip.tsx`, `CascadeKpiStrip.module.css`): upgraded to scoped twilight viaduct stage (`#013971 → #001b3a → #000c18`), X-truss bridge (`trussCrawl`), `grid-cols-[1.34fr_1fr_1fr_1fr_1fr]` with `74px` dark-steel boiler/chimney/headlamp/4-puff radial-gradient steam on `01`, `28px`/`38px` golden-amber spoked wheels flush on the rail, 8-point counter-clockwise `crankOrbit` white connecting rods, beveled steel buffer couplers, removed unused `CascadeNodeCard` import, preserved props/state machine/`data-testid`s, and kept push/deploy held.
- **2026-12-23 15:06 IST** — Pass 18 Swiss-minimalist Clinical Cascade Train Strip (`CascadeKpiStrip.tsx`, `CascadeKpiStrip.module.css`, `cascadeTrainModel.ts`, `tests/cascadeTrainModel.test.ts`): transformed `01`–`05` cascade strip into a coupled 3-band convoy (chimney + `DISPATCH`/`IDLE` control pill, 4 articulated drawbar couplers with sweep pulse, cowcatcher on `01`, tail-lamp on `05`, `14px` spoked wheel bogies + coupling side-rod on `01`, continuous `1.5px #0A0A0A` rail + sleeper bed), compositor-only CSS keyframes + Framer Motion spring wave, deterministic state machine (`idle|dispatching|paused|depot|reduced`), preserved props contract & click-to-filter, localhost-only gate held.
- **2026-12-23 13:59 IST** — Pass 17B Complete 32-column schema, 6 categorized sections & light-red unupdated highlighting (`lib/spmLinelistSchema.ts`, `FollowUpFormClient.tsx`, `tests/spmLinelistSchema.test.ts`): defined all 32 canonical columns with exact Sheet choice enums, searchable multi-select checklist for `10s Symptoms Present?`, `getSectionCompletion` with conditional skips, light-red `#FEF2F2` / `#DC2626` unupdated section fill & field tints, non-blocking save-time summary banner, 6-section jump strip, and kept push/deploy held.
- **2026-12-23 13:49 IST** — Pass 17 Swiss Update Follow-Up Dossier (`FollowUpFormClient.tsx`, `update/page.tsx`): replaced stacked breadcrumb/title/rounded form with single-row `1.5px solid #0A0A0A` command bar (`← LINELIST`, `[STATE] • UPDATE FOLLOW-UP`, mono Patient ID chip), quiet provenance + dirty-state line, unified `1.5px solid #111111` dossier frame with 4-column metadata strip, rectangular `.dcm`/`.pdf` buttons, flush `01`–`04` stage stepper strip, sharp `rounded-[2px]` inputs, flush `Yes / No / Pending` segmented choice controls, solid `#0A0A0A` `Save Follow-Up` footer with `beforeunload` guard, and kept push/deploy held.
- **2026-12-23 13:42 IST** — Pass 16 Addendum B full-row light indicator tinting (`lib/linelistFilters.ts`, `DailyLinelistClient.tsx`): applied uniform light stage wash (`ART` `#DCFCE7/55`, `TB Tx` `#E0F2FE/55`, `Diagnosed` `#FEE2E2/55`, `Suspected` `#FEF3C7/60`, `Screened` `#EFF6FF/45`) directly to every `<td>` with `group-hover:` shifts, inset `3px` left accent stripe on `INMATE ID`, deeper pending bottleneck tints (`/75`), crisp white `ACTIONS ⌄` button surface, and kept push/deploy held.
- **2026-12-23 13:41 IST** — Pass 16 Addendum subtle stage-matched row highlighting (`lib/linelistFilters.ts`, `DailyLinelistClient.tsx`, `tests/linelistFilters.test.ts`): added `getRowHighlightTier` (`ART` mint `#16A34A` > `TB Tx` sky `#0EA5E9` > `Diagnosed` rose `#DC2626` > `Suspected` amber `#D97706` > `Screened` slate-navy `#1E3A8A`) with inset `box-shadow` left accent stripes (zero grid shift) and deeper pending cell tints (`/85`), keeping push/deploy held.
- **2026-12-23 13:40 IST** — Pass 16 Searchable Multi-Select Column Header Filters (`ColumnFilterHeader.tsx`, `lib/linelistFilters.ts`, `DailyLinelistClient.tsx`): upgraded all 9 data columns (`ACTIONS` non-filterable) with React Portal Excel-style faceted dropdowns (inverted `#0A0A0A` active header + white count badge, auto-focused search, visible-subset `Select all`, OR-within / AND-across logic, `(Blank / —)` support, `Reset`/`Apply` footer, global active-filter reset strip synced with `↓ EXPORT CSV`), added `tests/linelistFilters.test.ts`, and kept push/deploy held.
- **2026-12-23 13:34 IST** — Pass 15B Daily/Month Linelist polish (`DailyLinelistClient.tsx`): switched desktop ledger to `lg:table-fixed` with explicit `100.0%` column budget (`ACTIONS` 100% visible with zero horizontal scroll at `1280px+`), added crisp `1px` `border-r border-[#1A1A1A]` vertical column lines matching the calendar & `4×3` grid, tightened toolbar search + filter tab spacing so all 7 tabs fit on one line, compacted `TB TX`/`ART` dates with full ISO tooltips, stacked `CO-INF.` cleanly under diagnosis chip, and kept push/deploy held.
- **2026-12-23 13:29 IST** — Pass 15 Swiss Daily & Month Linelist (`DailyLinelistClient.tsx`, `lib/monthNav.ts`, `lib/sheetsEngine.ts`): replaced stacked breadcrumb/pills with single-row `1.5px solid #0A0A0A` command bar (`← CALENDAR`, dynamic screened count, flush `DAY | MONTH` toggle, cross-month/year stepper via `resolveAdjacentDay`), unified `1.5px solid #111111` ledger with borderless Search + `3px` underline filter tabs + `↓ EXPORT CSV`, added 5-segment `STAGE` micro-bar (`buildInmateStageSegments`), tinted `○ Pending` cells, flat `#DC2626`-striped Diagnosis chips with `CO-INF.`, auto-flipping flat Swiss `ACTIONS ⌄` timeline popover, print hiding, extended `tests/monthNav.test.ts`, and kept push/deploy held.
- **2026-12-23 13:14 IST** — Pass 14 Multi-Series Sparkline Addendum (`MonthNavBar.tsx` + `lib/monthNav.ts`): upgraded Zone 4 to all 5 clinical cascade indicators (`Screened`, `Suspected`, `Diagnosed`, `TB Tx`, `ART`) on a single shared linear Y-axis (`computeMultiSeriesSparklineGeometry`), neutral `#94A3B8` baseline hairline, dual-layer active-column color inversion, `selectedStage` spotlight dimming (`opacity=0.18`), 5-row flat Swiss hover tooltip, extended `tests/monthNav.test.ts`, and kept push/deploy held.
- **2026-12-23 13:11 IST** — Pass 14 Addendum strict `1:1` `aspect-square` calendar cells (localhost gate only): replaced adaptive dry row heights with strict `aspect-square overflow-hidden` across all date cells inside `max-w-[1320px]` (`min-w-[980px]` scroll floor `< 1024px`), removed unused `weekHasActivity`, added tight-square safeguard (`headerSpacePx=24`, `minBandPx=19` when `< 155px`) + unit test in `liquidMath.test.ts`, and kept push/deploy held.
- **2026-12-23 13:09 IST** — Pass 14 final visual & functional polish (localhost gate only): eliminated `MADHYA PRADESH` truncation in `MonthNavBar.tsx`, lifted sparkline `baselineY` by `4px` with flush `x=0..width` edges and crisp `#FFFFFF` peak dot (`r=3`, `1px #0A0A0A` stroke), added adaptive dry/active week-row heights (`weekHasActivity`) to pull liquid-glass cells above the fold, added `computeCoInfected` cue on Card `03` & month cards, dynamic facility subtext on Card `01`, operational calendar masthead + single-line legend, click-to-highlight cascade triage (`01`–`05` → calendar grid, `Escape` clears), actionable flat Swiss Notification Bell popover + softened logo mark in `TopHeader.tsx`, `@media print` rules in `globals.css`, extended `tests/monthNav.test.ts`, and kept push/deploy held.
- **2026-12-23 13:02 IST** — Pass 13 Addendum inline sparkline (`MonthNavBar.tsx` + `lib/monthNav.ts`): added live 12-month `monthlySeries` to `VertexCalendarPayload` & `getVertexCalendar`, implemented Fritsch–Carlson `buildMonotoneSpline` + `computeSparklineGeometry` (zero extra deps, non-overshoot `y <= baselineY`), upgraded Zone 4 to `h-[72px]` dual-layer `#1E3A8A`/inverted-`#FFFFFF` SVG sparkline with `ResizeObserver`, animated active black column & pulsing dot (`prefers-reduced-motion` aware), added flat Swiss hover tooltip, extended `tests/monthNav.test.ts`, and kept push/deploy held.
- **2026-12-23 12:58 IST** — Pass 13 single-row Swiss architectural navigation bar (localhost gate only): created shared `lib/monthNav.ts` (`AVAILABLE_YEARS = [2026, 2027]`, `resolveAdjacentMonth`, `buildYearSwitchMonth`), extracted `components/hhxr/MonthNavBar.tsx` (continuous `1.5px solid #0A0A0A` frame, `1px` dividers, inline year dropdown preserving month slot, dot-free `JAN`–`DEC` rail with full-height `#0A0A0A` active tab, chronological year rollover without wrap-around, disabled outer bounds), wired `vertex.tsx` + route `?year=` + `routeStateParam`, added `tests/monthNav.test.ts`, and kept push/deploy held.
- **2026-12-23 12:48 IST** — Pass 12 State Month-wise Breakdown redesign (localhost gate only): rewrote `StateMonthsClient.tsx` into a framed `4 × 3` Swiss `1.5px solid #111111` grid with editorial header, borderless underline year rail (`2026 | 2027`), unified white header strip with hollow-ring `<N> Pending` pill, reusable dot-free `LiquidCellCanvas` (`reserveHeaderPx={0}`), dashed outlined pending bottom ribbon (`0/<n> TB Tx · Pending` / `0/<n> ART · Pending`), pure-white dry months, extended `tests/liquidMath.test.ts`, and kept push/deploy held.
- **2026-12-23 12:40 IST** — Pass 11 real-time liquid glass calendar cells (localhost gate only): installed `framer-motion` (`^15.0.3`) & `simplex-noise` (`^4.0.3`), built modular `components/hhxr/liquid/` (`liquidMath.ts`, shared `liquidClock.ts`, DPR-scaled Canvas 2D `LiquidCellCanvas.tsx`), upgraded `vertex.tsx` active cells to dot-free shallow-water glass tanks with miniature water-band swatch legend, added `tests/liquidMath.test.ts` (5 new test suites), and kept push/deploy held.
- **2026-12-23 12:24 IST** — Pass 10 Swiss architectural calendar (localhost gate only): redesigned `vertex.tsx` with `1.5px solid #111111` frame, editorial header bar with harmonized cascade legend + hollow black circle for `Pending Action`, collapsed `1px` `#1A1A1A` grid, `-45deg` diagonal hatched out-of-month cells, clutter-free empty days, and inverted `#111111` `SELECTED` day highlight.
- **2026-12-23 12:20 IST** — Pass 9 UI polish (localhost gate only): added unified heading row + dot-free borderless underline month rail (`< Jan ... Dec >`), built reusable SVG-backed chamfered SmartArt process node cards (`CascadeNodeCard.tsx` + `01`–`05` `CascadeKpiStrip.tsx` with continuous `1.5px` border, flush `5px` top band, AA contrast `#14532D` badge on `05`, `N/A` zero-denominator guard, no fake sparklines/arrows), removed header subtitle/footer/duplicate status column/Add Follow-Up button, and aligned linelist filter toolbar onto one line.
- **2026-12-23 11:55 IST** — Pass 8 UI cleanup: removed `Trends` sidebar and expanded monthly calendar to full width (`w-full`), removed `VERTEX (vertex.tsx)` text from UI/breadcrumb/footer, updated top KPI strip (`Total Screened` → `Suspected` with `<X.X>% of Screened • <N> Referred`), and replaced all visible UI `CXR` labels with `Screened` / `Screening` (preserving `lib/clinicalMapper.ts` sheet-header aliases untouched).
- **2026-12-22 18:10 IST** — Pass 7 UI polish & cascade sanity fix: redesigned `vertex.tsx` right sidebar as minimalist **`Trends ([MMM' YY])`** (2×2 soft-tinted cumulative totals + 4 clamped cascade conversion bars), kept button-free clickable 5-column month cards (no green active dot), implied `isTbDiagnosed = true` when ATT initiation is recorded (eliminating `>100%` linkage), and aligned `FollowUpFormClient.tsx` strictly to live `SPM Linelist` columns.
- **2026-12-22 17:06 IST** — Completed Passes 1–4 locally inside `HHXR/`: stripped repo bloat (`67.92 MB` → `0.34 MB`), removed Prisma/PC/WebAuthn/Face API, implemented Zero-DB Google Drive/Sheets engine + safe write-back APIs + route aliases (`/api/v1/pm/summary`, `/api/v1/imaging/[inmateId]`), built all 4-tier White MoHFW screens + `vertex.tsx` + conditional HIV+ ART form section, added `Dockerfile`/`.dockerignore`/`.env.example`, synced 5 root spec docs, and passed all 4 quality gates (`type-check`, `lint --quiet`, `test` 6/6, `build`).
- **2026-12-22 16:50 IST** — Finalized all 5 specification documents (`PRD`, `Architecture`, `Frontend UI/UX`, `Phased Plan`, `Task Checklist`) reflecting the 100% Google Sheets-native write-back architecture, removed PC role, 4-tier hierarchical navigation (PM → Month-Wise → Expanded `vertex.tsx` → Daily Linelist with Timeline Dropdown → Prefilled Write-Back Form), and `SAMADHAAN OS` imaging bridge.


## Pass 23 (2026-12-24) — Role-Based Designation Gate, Searchable State Dropdown, 6-Digit Dynamic `_HHXR_Access_Codes` & Weathered Steel Hardware
- [x] Removed `"Default for State"` across `DiegeticLockTerminal.tsx`, `LockupGateExperience.tsx`, `accessCodesService.ts`, and tests.
- [x] Added pure helpers in `lib/lockTerminalModel.ts` (`DEFAULT_DESIGNATION_CODE = "SPM"`, `getWorkspaceStates`, `filterWorkspaceStates`, `getRoleDesignations`).
- [x] Updated `lib/accessCodesService.ts` to fetch `_HHXR_Access_Codes!A1:J100` dynamically by header rows (`State_Code` and `Designation_Code`), added `validateRoleScope`, and aligned dev fallback fixtures to 8 states + `ALL` 6-digit numeric SHA-256 hashes.
- [x] Enforced strict `zod` designation allowlist (`PM | SPM | ME`) and role-to-scope validation in `POST /api/auth/unlock`.
- [x] Upgraded `DiegeticLockTerminal.tsx` and `DiegeticLockTerminal.module.css` with PM direct-PIN mode (hides `STATE / SCOPE`, fixed-height olive-slate LCD), searchable all-states ARIA combobox with keypad listener pause, and photorealistic weathered cast-steel bezel + 6 recessed screws + sculpted `3×4` stamped metal keys.
- [x] Localhost verification (5 quality gates + visual check on `http://localhost:3000/login`).
- [x] Pass 24: Released to `origin/main` & Cloud Run `samadhaan-os-hhxr` with live `HHXR_ACCESS_CODES_SHEET_ID`.


## Pass 25 (2026-12-24) — Swiss Architectural State-wise Consolidated Breakdown Table (Localhost Only)
- [x] Added pure helpers in `lib/pmBreakdownModel.ts` (search/filter/sort, consolidated weighted totals, linkage tone, zero-PII CSV export).
- [x] Redesigned `components/hhxr/PmConsolidatedClient.tsx` to match the Swiss Architectural reference (`1.5px` outer frame, flush segmented toolbar, full vertical column dividers + `1.5px` group dividers, inline micro-bars, Pass 17 rose-red pending cell wash, compact `PC`/`SPM & M&E`/`Linelist ↗` actions, dynamic totals footer).
- [x] Added unit tests in `tests/pmBreakdownModel.test.ts` and wired into `package.json`.
- [ ] Localhost visual sign-off on `http://localhost:3000/dashboard/pm` (holding push/deploy).


## Pass 25B (2026-12-24) — Light Comic-Swiss Refinement & Single `Actions ▾` Dropdown (Localhost Only)
- [x] Added deterministic `getStateBadgeColor` pastel palette in `lib/pmBreakdownModel.ts`.
- [x] Upgraded `components/hhxr/PmConsolidatedClient.tsx` with `border-2` + `4px` offset ink frame, pastel group headers, inked `5px` linkage bars, coral-blush pending alert cells, warm totals footer, and single Portal `Actions ▾` dropdown (strictly `Open PC Tracker ↗` and `Open SPM & M&E Tracker ↗`; zero `Linelist`).
- [x] Updated unit tests in `tests/pmBreakdownModel.test.ts`.
- [ ] Localhost visual sign-off on `http://localhost:3000/dashboard/pm` (holding push/deploy).


## Pass 26 (2026-12-24) — Light Comic-Swiss Activity Heatmap, Full `MON–SUN` Axis & IST Date-Parser Fix (Localhost Only)
- [x] Added `normalizeClinicalDateToIST` & `normalizeClinicalDateToISTWithDiag` in `lib/dateUtils.ts`.
- [x] Added pure UTC calendar & KPI helpers in `lib/heatmapModel.ts`.
- [x] Updated `computeHeatmapBuckets` in `lib/clinicalMapper.ts` to emit real `screened` and `followUps` counts.
- [x] Redesigned `components/hhxr/ConsistencyHeatmap.tsx` in Light Comic-Swiss style with all 7 `MON–SUN` labels, 4-cell pastel KPI strip, metric toggle, dynamic quartiles, Today ring, and keyboard-accessible tooltip.
- [x] Fixed `2027 → 2026` blank-screen bug via `heatmapCacheRef` in `PmConsolidatedClient.tsx`.
- [x] Added unit tests in `tests/heatmapModel.test.ts` and wired into `package.json`.
- [ ] Localhost visual sign-off on `http://localhost:3000/dashboard/pm` (holding push/deploy).


## Pass 26B (2026-12-24) — Interactive 5-Stage Cascade Funnel & Red-Shade `Follow-Ups` Heatmap (Localhost Only)
- [x] Added per-day cascade fields (`referred`, `diagnosed`, `linked`, `pendingFollowUp`) in `types/hhxr.ts` & `lib/clinicalMapper.ts`.
- [x] Added `computeCascadeFunnel`, `computeSqrtBarWidth`, `RED_HEATMAP_PALETTE`, `EMERALD_HEATMAP_PALETTE`, and IST label formatters in `lib/heatmapModel.ts`.
- [x] Upgraded `components/hhxr/ConsistencyHeatmap.tsx` with 5-stage interactive Cascade Funnel, click-to-filter tile interaction + `Escape` reset, red-shade `Follow-Ups` palette, and royal cobalt `#1D4ED8` `Today` ring.
- [x] Wired `fallbackFullYearFunnel` in `PmConsolidatedClient.tsx`.
- [x] Updated unit tests in `tests/heatmapModel.test.ts`.
- [ ] Localhost visual sign-off on `http://localhost:3000/dashboard/pm` (holding push/deploy).


## Pass 27B (2026-12-24) — Real Grounded 3-Layer Railway Tracks (Localhost Only)
- [x] Replaced crisscross X-truss lattice in `CascadeKpiStrip.tsx` & `CascadeKpiStrip.module.css` with 3-layer grounded track (gravel ballast + timber sleepers with tie-plates + twin brushed-steel rails).
- [x] Aligned all wheels flush at `bottom: 24px` (`0px` float) with elliptical contact shadows.
- [x] Added Pass 27B assertion in `tests/cascadeTrainModel.test.ts`.
- [ ] Localhost visual sign-off on `http://localhost:3000/dashboard/pm` (holding push/deploy).


## Pass 27C (2026-12-24) — 6-Car Minified Level Cascade Train (Localhost Only)
- [x] Expanded `cascadeTrainModel.ts` & `CascadeKpiStrip.tsx` to 6 cars (`01`–`06`), inserting Royal Violet `03 Referred` (`#6D28D9`).
- [x] Uniformly minified banner height (`<= 220px`), leveled all 6 carriage heights, kept `W/H >= 1.35` landscape proportions, preserved Pass 27B 3-layer grounded tracks.
- [x] Updated unit tests in `tests/cascadeTrainModel.test.ts`.
- [ ] Localhost measurement & visual sign-off (holding push/deploy).

### Pass 28 — `MonthNavBar` Multi-Series Wave Scaling & Light Comic-Swiss Alignment
- [x] Audit monthly data aggregation & wire `normalizeClinicalDateToIST` + 6-series buckets (`suspected`, `referred`) in `lib/sheetsEngine.ts` and `types/hhxr.ts`.
- [x] Implement `buildMonthNavWavePaths` (per-series `sqrt` scaling, tiered ceilings, honest zero floor, Fritsch–Carlson splines) in `lib/monthNav.ts`.
- [x] Upgrade `MonthNavBar.tsx` with Light Comic-Swiss frame, separated `30px` / `62px` bands, explicit inline 12-col grid, mobile horizontal scroll (`min-w-[648px]`), and unclipped comic-framed hover tooltip.
- [x] Add Pass 28 unit tests in `tests/monthNav.test.ts` and verify `UI_HITS_RAW: 0`, `type-check`, `test` (`67/67`), `lint --quiet`.
- [ ] Awaiting user visual sign-off on localhost before `git commit` / `git push` / Cloud Run deploy.

### Pass 29 (Revised) — Submerged Water-Tinted Comic Clownfish
- [x] Create `lib/aquariumFishPhysics.ts` (BFS wet-cell pathfinding around dry boxes, dynamic water tints, `±28°` upright pitch, bubble cap, dry-cell peering).
- [x] Create `components/hhxr/AquariumFishOverlay.tsx` (procedural `38px` comic clownfish sprite, `source-atop` tint glaze, `ResizeObserver`/`IntersectionObserver`/`visibilitychange` controller).
- [x] Integrate strict interior-water-clipped slice rendering inside `LiquidCellCanvas.tsx` (behind text & borders) and add `Aquarium: On/Off` toggle in `vertex.tsx`.
- [x] Add `tests/aquariumFishPhysics.test.ts` and register in `package.json`.
- [ ] Localhost visual sign-off (holding push/deploy).

### Pass 30 — Sub-100ms SWR Backend & Clownfish Visibility Fix
- [x] Create `lib/compiledIndex.ts` (O(1) single-pass PII-free dashboard index) and gitignore `.hhxr-cache/`.
- [x] Upgrade `lib/sheetsEngine.ts` to `globalThis` singleton + non-blocking SWR + disk snapshot + `forceRefreshWithCooldown()`.
- [x] Add `instrumentation.ts` boot warmup, `POST /api/sync/refresh`, `app/dashboard/loading.tsx`, and `Server-Timing` headers.
- [x] Unify submerged (`z-10`) & airborne (`z-30`) canvases directly inside `AquariumFishOverlay.tsx` (single `rAF`, instant frame-1 paint, immune to OS reduced-motion vanish).
- [x] Add `tests/compiledIndex.test.ts` (125k-row compile & O(1) lookup benchmark).
- [ ] Verify live localhost latency & clownfish canvas pixels (holding push/deploy).

### Pass 30D — Double-Deck Horizontal Split Inside Carriage `04`
- [x] Replace Car `04` diagonal split SVG with horizontal double-deck TB top / HIV bottom layout (`#FDF2F8`, `#E11D48` rule, `#9D174D` left accent).
- [x] Add explicit plain-English co-infection subset pill (`↳ <coInf> of <hivPos> have TB-HIV` / `↳ 0 TB-HIV co-infected`).
- [x] Update `tests/cascadeTrainModel.test.ts` assertions.
- [ ] Verify live on `/dashboard/pm` at `1440px`, `1280px`, `390px` (holding push/deploy).

### Pass 29B — 360° Airborne Clownfish Leaps Over Dry White Boxes (Toggle Removed)
- [x] Remove `Aquarium: On/Off` button from `vertex.tsx` (keep `prefers-reduced-motion` support).
- [x] Implement `PREPARE_LEAP`, `LEAPING`, `planOmnidirectionalLeap`, `findOppositeWetCellAcrossDry`, `stepLeapState`, splash droplet & surface ripple pools in `lib/aquariumFishPhysics.ts`.
- [x] Upgrade `AquariumFishOverlay.tsx` with dual-layer unclipped `z-30` airborne `<canvas>` (detached shadow, splash crowns, glossy untinted comic clownfish) and skip submerged double-draw during `LEAPING`.
- [x] Expand `tests/aquariumFishPhysics.test.ts` with all 6 cardinal + diagonal leap directions across dry cell `11`, apex `arcZ`, untinted air, scale swell, pitch clamp, and tint recovery.
- [ ] Localhost visual sign-off (holding push/deploy).

### Pass 30 — Sub-100ms SWR Backend & Clownfish Visibility Fix
- [x] Create `lib/compiledIndex.ts` (O(1) single-pass PII-free dashboard index) and gitignore `.hhxr-cache/`.
- [x] Upgrade `lib/sheetsEngine.ts` to `globalThis` singleton + non-blocking SWR + disk snapshot + `forceRefreshWithCooldown()`.
- [x] Add `instrumentation.ts` boot warmup, `POST /api/sync/refresh`, `app/dashboard/loading.tsx`, and `Server-Timing` headers.
- [x] Unify submerged (`z-10`) & airborne (`z-30`) canvases directly inside `AquariumFishOverlay.tsx` (single `rAF`, instant frame-1 paint, immune to OS reduced-motion vanish).
- [x] Add `tests/compiledIndex.test.ts` (125k-row compile & O(1) lookup benchmark).
- [ ] Verify live localhost latency & clownfish canvas pixels (holding push/deploy).

### Pass 30D — Double-Deck Horizontal Split Inside Carriage `04`
- [x] Replace Car `04` diagonal split SVG with horizontal double-deck TB top / HIV bottom layout (`#FDF2F8`, `#E11D48` rule, `#9D174D` left accent).
- [x] Add explicit plain-English co-infection subset pill (`↳ <coInf> of <hivPos> have TB-HIV` / `↳ 0 TB-HIV co-infected`).
- [x] Update `tests/cascadeTrainModel.test.ts` assertions.
- [ ] Verify live on `/dashboard/pm` at `1440px`, `1280px`, `390px` (holding push/deploy).

---

### Pass 31 — Integrated PM-Only `VISION` Module (`/vision` + `/api/vision/*` + Header Button)
- **Status:** Complete (localhost verification pending sign-off; no commit/push/deploy).
- Ported `Files_transmitter` cleanly into `HHXR/lib/vision/`, `HHXR/components/vision/` (scoped `.vision-shell` CSS in `vision.css`), `HHXR/public/vision/icons/`, `HHXR/app/vision/**`, and all 12 API routes under `HHXR/app/api/vision/**`.
- Added pure policy helper `lib/pmSessionPolicy.ts`, server guard `lib/requirePmSession.ts`, and edge `middleware.ts` defense-in-depth (`401` unauthenticated, `403` non-PM).
- Added PM-only `VISION` launcher button to `components/hhxr/TopHeader.tsx` (active ink state on `/vision`, zero DOM emission for `SPM`/`ME`).
- Added `tests/visionAccess.test.ts` (`79/79` tests passing) and updated `Dockerfile` (`node:20-bookworm-slim` for `better-sqlite3`).

### Pass 31B — Animated CSS Eye + `Medical Files` Header Button (No Green Dot)
- **Status:** Complete (localhost verified; no commit/push/deploy).
- Added pure-CSS `22px × 22px` `AnimatedVisionEye.tsx` + `AnimatedVisionEye.module.css` (`visionEyeBlink` `7.5s`, `visionEyeLook` `6s`, `visionShineLook` `6s`, hover wide-open pull, `prefers-reduced-motion` freeze).
- Updated `TopHeader.tsx` PM-only `/vision` button label from `VISION` → **`Medical Files`** (title case, bold sans, no trailing emerald status dot).

### Pass 31C & Pass 33 — Shared Drive Auth Factory, `O(1)` Delta Index & Light Comic-Swiss `/vision` UI
- **Status:** Complete (localhost verified; no commit/push/deploy).
- Built `lib/googleDriveAuth.ts` (4-tier credential factory supporting split SA vars, raw/base64 JSON, `authorized_user` OAuth, keyfiles, and ADC fallback) + `tests/googleDriveAuth.test.ts`.
- Built `lib/visionDriveIndex.ts` (`globalThis.__HHXR_VISION_INDEX__` singleton, `O(1)` Maps, `applyDriveChangesDelta`, gzipped snapshot serialization) + `/api/vision/summary` and `/api/vision/browse` + `tests/visionDriveIndex.test.ts` (150k synthetic records built in `~601ms`).
- Redesigned `/vision` outer shell, 4-col KPI strip, `MISSING FILES BREAKDOWN`, `DRIVE API TELEMETRY` (live `syncPercent` donut gauge — zero hardcoded numbers!), and `INDEXED FILES` heatmap to Light Comic-Swiss while preserving custom navy-and-gold `DriveFolderTile` and `.dcm`/`.pdf` file cards untouched.
- Verified `UI_HITS_ALL: 0`, `type-check` exit `0`, `88/88` tests pass, `lint --quiet` exit `0`.

### Pass 34, Pass 34B & Pass 35 — Flat Bulk Drive Index, Dedicated Media Viewers & 5-Stage Color-Coded Linelist
- **Pass 34:** Upgraded `lib/visionDriveIndex.ts` to v2 (`q: "trashed = false"` sequential flat bulk scan, 4-level bottom-up `rollupFolderCounts()`, compact v2 gzipped tuple snapshot, single-flight `drive.changes.list` delta sync). Replaced recursive SQLite crawler in `lib/vision/driveIndex.ts` with a thin RAM-only adapter.
- **Pass 34B:** Created `lib/inmateMediaResolver.ts`, auth-guarded streaming routes `/api/media/inmate/[state]/[inmateId]/{status,dcm,pdf}`, and dedicated new-tab viewers `/viewer/scan/[state]/[inmateId]` (`DicomScanViewer.tsx`) and `/viewer/report/[state]/[inmateId]`. Wired `FollowUpFormClient.tsx` and `DailyLinelistClient.tsx` to open them in separate tabs.
- **Pass 35:** Created `lib/linelistRowTheme.ts` + `tests/linelistRowTheme.test.ts` (including TB+/HIV+ pending-ART clinical safety rule). Refined `DailyLinelistClient.tsx` to Light Comic-Swiss frame, slim `#FFF8E6` 5-color legend strip, edge-to-edge full-row status fills, and white inked `ACTIONS ▾` button.
