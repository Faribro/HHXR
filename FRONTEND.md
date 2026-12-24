# Frontend UI/UX Design Specification
## SAMADHAAN OS • HHXR — White Standard Government (MoHFW) Design System

---

## 1. Visual Language & Design Tokens
- **Theme**: Clean, high-contrast **White Standard Government (MoHFW)** aesthetic matching `SAMADHAAN OS`.
- **Palette**:
  - Background Canvas: `#F8FAFC` (Slate 50)
  - Card Surface: `#FFFFFF` with `1px solid #E2E8F0` border and subtle `shadow-sm`
  - Primary Navy: `#0F3A68` (Headers, active pills, primary buttons)
  - Action Blue: `#2563EB` (Primary CTAs, active timeline step)
  - Clinical Emerald: `#15803D` / `#DCFCE7` (Completed steps, Sheet write-back confirmation, high linkage)
  - Warning Amber: `#B45309` / `#FEF3C7` (Pending Diagnosis / Pending Treatment / Pending ART)
  - Alert Red: `#B91C1C` / `#FEE2E2` (Pending Referral / Overdue)
- **Typography**: Inter / System Sans-Serif; tabular numerals (`tabular-nums`) for all KPI counts, percentages, and table figures.
- **Date Display Standards**:
  - Month labels: `Jan' 26`, `Feb' 26`, ..., `Dec' 26`
  - Day labels: Ordinal format — `1st Jan'26`, `2nd Feb'26`, `18th Feb'26`, `25th Jan'26`

---

## 2. Global Scroll-Compacting Swiss Header (`TopHeader.tsx` + `lib/useScrollHeader.ts`)
- **Two-State Sticky Shell**: `border-b-[1.5px] border-[#0A0A0A]`, zero drop shadow, `56px` (`h-14` pure `#FFFFFF`) at rest → `44px` (`h-11 bg-white/95 backdrop-blur-md`) when scrolled (`scrollY > 48` & overflow `>= 100px`; expands below `16px`). Includes a GPU-only `2px` `#1E3A8A` `scaleX` scroll progress hairline on the bottom edge (`print:hidden`, `print:static`).
- **Left Compartment**: Borderless Alliance India emblem (`h-7 → h-6`), hairline vertical rule, bold `#0F2942` **`SAMADHAAN OS`**, and sharp matte-black **`HHXR`** chip.
- **Center Compartment (`md+`)**: Scroll-revealed uppercase mono route context (`MADHYA PRADESH (MP) · OVERVIEW`, `FEB 2026`, `18 FEB 2026`, `UPDATE FOLLOW-UP`, `ALL STATES · PM CONSOLIDATED`).
- **Right Compartment (Unified Segmented Utility Bar)**: One continuous `border-[1.5px] border-[#0A0A0A] rounded-[2px]` control (`h-9 → h-7`, `divide-x divide-[#111111]`) combining the **Notification Bell** (with inline sharp crimson square badge when `> 0`) and **Profile & Role** (`MP · SPM` / `PM · NATIONAL`), opening flat Swiss dropdowns anchored cleanly below.

---

## 3. Screen-by-Screen UI Specifications

### 3.0 Entry Lockup Gate (`/login` — Pass 21)
- **7.2s Full-Bleed Lockup Intro (`LockupGateExperience.tsx` + `public/media/`)**: Compressed `lockup-intro.webm` (`1.13 MB`) + `lockup-intro.mp4` (`1.34 MB`) with `lockup-poster.webp` and `lockup-lock-still.webp`, automatic Ken Burns fallback if video stalls/blocks, `Skip Intro` (`Escape`), `Replay Intro`, `Volume2`/`VolumeX` audio toggle, and `sessionStorage`/`prefers-reduced-motion` instant skip.
- **Embedded Weathered Steel Door-Lock Keypad (`DiegeticLockTerminal.tsx` + `DiegeticLockTerminal.module.css` — Pass 21B)**: Recessed oxidized gunmetal-and-rust plate pinned mathematically inside the 4 corner hex bolts (`16:9` cover-locked stage wrapper), SVG metal grain patina, 4 corner rivets, no floating card shadows or top status text (`SAMADHAAN OS` / `LOCKED` removed; LED dot glow + `sr-only` `aria-live`), anti-glare olive-charcoal LCD with custom dark ARIA listboxes (`DESIGNATION` on top pruned strictly to `PM / SPM / ME` with smart pairing, `STATE / SCOPE` below, 6 compact PIN dots), and rugged 3×4 stamped-steel keypad (`1–9`, rust-crimson `×`, `0`, tarnished-bronze `↵`) with watermark-free 86%-cropped media assets.
- **Procedural + Local Hybrid Audio (`lib/lockAudioEngine.ts`)**: Zero-CDN Web Audio mechanical key clicks, damped denied thud, and 3-stage heavy iron gate unlock synthesis (with optional `/audio/prison-gate-unlock.mp3` override), synced to the sliding vertical iron-bar gate reveal (`0.85s` cubic-bezier `[0.22, 1, 0.36, 1]`).

### 3.1 Level 0 — Project Manager (PM) Consolidated View (`/dashboard/pm`)
- **No side drawer** on this screen.
- **5-Card Cascade KPI Strip**: `Total Screened (CXR)`, `Presumptive / Referred`, `Diagnosed (TB + HIV)`, `TB Treatment Initiated`, `ART Initiated (HIV+)`, each with progress bar/sparkline and sub-metrics.
- **Multi-State Filter Chips**: Horizontal pill bar (`All States (N)`, `Maharashtra (MH)`, `Gujarat (GJ)`, `Madhya Pradesh (MP)`, etc.).
- **State-Wise Consolidated Breakdown Table**:
  - Columns: `State`, `Screened (CXR)`, `Referred`, `Diagnosed`, `TB Linkage`, `ART Linkage`, `Pending Follow-Up`, `Actions`.
  - Actions per row: `Open PC Tracker`, `Open SPM & M&E Tracker`, `View Linelist ↗` (solid primary blue button).
- **Full-Width Multi-State Heatmap**: Positioned below the table; GitHub-style 7-row contribution matrix (`Mon`, `Wed`, `Fri` labels, month headers, `Less` → `More` legend, right-aligned year switcher `2026 | 2025`).

### 3.2 Level 1 — State Month-Wise Summary Breakdown (`/dashboard/[state]`)
- **Pass 9 Chamfered SmartArt Cascade Nodes (`01`–`05`)** (`CascadeKpiStrip.tsx`).
- **Editorial Section Header & Borderless Underline Year Switcher**:
  - Left: bold `Month-wise Breakdown`, thin vertical divider, uppercase `<YEAR> ARCHIVE • <N> ACTIVE MONTH(S)`.
  - Right: borderless `2026 | 2027` underline rail (bold `#1E3A8A` + `2.5px` underline bar on active year).
- **Framed `4 × 3` Swiss Architectural Grid (`border-[1.5px] border-[#111111]`, `gap-px bg-[#1A1A1A]`)**:
  - Unified pure-white header strip across all 12 boxes: month label left; hollow `6px` matte-black circle `<N> Pending` pill + `↗` on active months with pending follow-ups; `↗` only when pending is `0`; hover-fade `↗` on dry months.
  - Active months mount reusable dot-free `LiquidCellCanvas` (`reserveHeaderPx={0}`, `weightMaxCap={maxMonthScreened}`) with single-line stage labels (`<N> Screened`, `<N> Referred`, `<N> Diagnosed · <TB> TB[ · <HIV> HIV]`, `<tx>/<tbPos> TB Tx · <pct>%`, `<tx>/<hivPos> ART · <pct>%`).
  - Outlined dashed bottom ribbon for zero-initiated pending positives (`0/<tbPos> TB Tx · Pending` or `0/<hivPos> ART · Pending`).
  - Zero-activity months stay pure white with no canvas or `0` clutter, revealing `No activity • Open calendar` on hover.
- **Full-Width State Heatmap (`ConsistencyHeatmap.tsx`)**: Swiss architectural `1.5px solid #0A0A0A` frame (`rounded-[2px]`, zero shadow), bold uppercase header, flush segmented `2026 | 2027` toggle (`AVAILABLE_YEARS`), bold `11px` `JAN`–`DEC` & `MON`/`WED`/`FRI` labels, `rounded-[1px]` square tiles with crisp `#F0FDF4 → #86EFAC → #22C55E → #15803D → #14532D` ramp, flat Swiss hover/focus tooltip, `aria-label` per day, and active-date click-through to `/dashboard/[state]/[YYYY-MM]/[YYYY-MM-DD]`.

### 3.3 Level 2 — Full-Width Monthly Milestone Calendar (`/dashboard/[state]/[month]`)
- **Pass 13 Single-Row Swiss Architectural Navigation Bar & Inline Sparkline (`MonthNavBar.tsx` + `lib/monthNav.ts`)**:
  - Continuous `1.5px solid #0A0A0A` outer frame (`rounded-[2px]`, zero shadows, desktop `h-[72px]`), flush with Cards `01` and `05`, `mb-7` breathing room above the floating `01`–`05` badges.
  - Full-height `1px solid #111111` dividers separating `← MONTHS` (preserving `?year=<YEAR>`), `<STATE> (<CODE>) • <YEAR> ▾` (flat inline year popover, keyboard navigable, preserves current month slot), `‹`, borderless dot-free `JAN`–`DEC` rail (solid `#0A0A0A` sliding full-height active tab), and `›`.
  - **Pass 20B Railway-Track Rail & Single-Layer 5-Color Sparkline**: Full-height `1px` `divide-x divide-[#1A1A1A]` vertical sleepers across all 12 columns; pure white active compartment framed by a sliding `3px solid #0A0A0A` inner border (`data-testid="active-month-border"`), bold `#0A0A0A` label, and centered `20px` `2px` underline bar; single uninterrupted 5-color Fritsch–Carlson monotone spline SVG (`#1E3A8A` + 12% navy wash, `#D97706`, `#DC2626`, `#0EA5E9`, `#16A34A`) with `r=3.5`/`r=2.5` white-halo vertex dots on non-zero months only, shared honest Y-axis, `selectedStage` spotlighting (`0.18` dim), and flat 5-indicator Swiss hover tooltip.
  - True chronological year rollover via shared `AVAILABLE_YEARS = [2026, 2027]` (`DEC 2026` + `›` → `JAN 2027`, no same-year wrap-around, disabled `#94A3B8` at `2026-01` and `2027-12`).
  - Responsive: single row `h-12` at `>= 1280px`; scrollable `JAN`–`DEC` rail at `1024px–1279px`; 2-row compact stack inside the same frame on `< 768px`.
- **Pass 18D Infinite Rightward Parallax & Dynamic IST Time-of-Day Theme (`istDayPhase.ts` + `ClosedSettingsBackdrop.tsx` + `CascadeKpiStrip.tsx` + `CascadeKpiStrip.module.css`)**:
  - Seamless two-layer rightward-scrolling `w-[200%]` parallax tracks (`parallax-far` `120s`, `parallax-mid` `60s`, constant during `DISPATCH` to prevent horizontal teleporting, frozen on pause/`prefers-reduced-motion`) using dual `1320×180` tiles (`tileSuffix: "a" | "b"`), evenly spaced pickets (`66 × 20px = 1320px`) & wall lamps (`6 × 220px = 1320px`), and stationary masonry gatehouse piers.
  - Hydration-safe IST (`Asia/Kolkata`) time-of-day theming (`morning` `05:00–10:59`, `day` `11:00–16:59`, `evening` `17:00–19:59`, `night` `20:00–04:59`) refreshing every 60s via `useEffect`, conditionally hiding wall lamps and locomotive headlamp in bright `day`, showing clouds/sun/stars/moon per phase, and surfacing `PRISONS & OCS · CARE CASCADE · <Phase> IST` in crisp white ink with soft drop shadow.
  - Asymmetric `grid-cols-[1.34fr_1fr_1fr_1fr_1fr]` keeps all 5 illuminated white KPI window bays equal width while housing Carriage `01`'s `74px` dark-steel front boiler, headlamp beam, crimson smokestack, bobbing amber crown, 4-puff radial-gradient steam plume, `28px`/`38px` golden-amber spoked wheels, and true 8-point counter-clockwise circular crank-orbit connecting rods (`r = 4.5px`).
  - Preserves exact props contract, `cascadeTrainModel.ts` state machine (`idle | dispatching | paused | depot | reduced`), `CO-INF.` display, click-to-filter callbacks, and strict `prefers-reduced-motion: reduce` freeze.
- **Full-Width Swiss Architectural Calendar (`max-w-[1320px]`)**:
  - Outer frame: `#FFFFFF`, `1.5px solid #111111`, `rounded-[2px]`, zero drop shadow.
  - Editorial operational header bar: `<Month Year>` + vertical divider + live pending status (`<N> ACTIVE DAYS • <M> PENDING TB TX • ...`) + flat reset chip when filtered + single-line miniature water-band swatch legend + `Click date for linelist →`.
  - Collapsed `1px` matte-black grid (`grid-cols-7 gap-px bg-[#1A1A1A]`, `min-w-[980px]` scroll floor on `< 1024px`) with slim `py-2.5` `MON`–`SUN` header.
  - **Strict `1:1` `aspect-square` calendar cells** across every date cell (in-month active, in-month dry, and leading/trailing `-45deg` hatched cells), with `overflow-hidden` and border-neutral inset highlight rings.
  - Tight-square safeguard in `liquidMath.ts` scales `headerSpacePx=24` / `minBandPx=19` when cell height `< 155px` so 5-stage liquid tanks fit cleanly at `139px × 139px`.
  - **Click-to-Highlight Cascade Filter (`01`–`05` → Calendar Grid)**: clicking any node highlights matching active days with an inset accent ring and dims non-matching active days (`opacity-35`); second click, `×`, or `Escape` clears.
  - **Actionable Notification Bell (`TopHeader.tsx`)**: urgency-ordered pending-action popover (`TB Tx` → `ART` → `Referral`, oldest date first) with compact red count badge only when `> 0`.
  - **Real-Time Liquid Glass Cells (`components/hhxr/liquid/`)**: Active day cells mount a DPR-scaled Canvas 2D shallow-water spring-mass tank (`framer-motion` + `simplex-noise`, single shared `rAF` clock in `liquidClock.ts`, `IntersectionObserver` + `visibilitychange` pausing, `prefers-reduced-motion` static fallback). Zero colored bullet dots inside cells — each translucent water stratum represents its stage with square-root water-filling heights (`~96%` fill + `~4%` air gap), `log10` optical density scaling, double-stroke specular meniscus rims, capillary wall curve-ups, caustics, rising micro-bubbles, interactive cursor-wake ripples, and GPU-composited buoyant wave-synced text.
  - **Miniature Water-Band Swatch Legend**: Mini gradient chips replacing circular dots (`Screened`, `Referred`, `Diagnosed`, `TB Tx Initiated`, `ART Initiated`) plus hollow black circle for `Pending Action`.

### 3.4 Level 3 — Daily & Month Linelist (`DailyLinelistClient.tsx`, `/dashboard/[state]/[month]/[day]`)
- **Single-Row Swiss Command Bar (`max-w-[1320px]`, `border-[1.5px] border-[#0A0A0A]`, `h-12`)**:
  - `← CALENDAR` link (exact `[state]` casing) | `<STATE> (<CODE>) • <N> INMATES SCREENED` | flush `DAY | MONTH` scope toggle | chronological `‹ | 18 FEB 2026 | ›` stepper (cross-month/year rollover via `resolveAdjacentDay` / `resolveAdjacentMonth`).
- **Unified Swiss Architectural Ledger (`border-[1.5px] border-[#111111]`, zero drop shadows)**:
  - **Toolbar Row**: borderless Search compartment (`×` clear) | underline filter tab rail (`ALL`, `SUSPECTED`, `PENDING REF`, `PENDING TX`, `COMPLETED`, `PENDING DX`, `PENDING ART` — `3px` solid `#0A0A0A` underline on active, muted `#94A3B8` on `0`-count) | `↓ EXPORT CSV`.
  - **Columns**: `INMATE ID` · `PATIENT / AGE · SEX` · `FACILITY` · `STAGE` (5-segment Pass 9 micro-bar via `buildInmateStageSegments`) · `SCREENING` · `REFERRAL` · `DIAGNOSIS` (flat `#FEF2F2` + `#DC2626` left-stripe chip + `CO-INF.` cue) · `TB TX` · `ART` · `ACTIONS` (sharp `ACTIONS ⌄` button with auto-flipping flat Swiss timeline popover preserving all live mutation routes and `SAMADHAAN OS` `.dcm`/`.pdf` links).
  - **Searchable Multi-Select Column Header Filters (`ColumnFilterHeader.tsx` + `lib/linelistFilters.ts`)**: Excel-style faceted filtering across all 9 data columns (`ACTIONS` excluded) rendered via React Portal (`createPortal`, auto-flipping right-aligned on right-hand columns), inverted solid `#0A0A0A` active header with white count badge, auto-focused search, visible-subset `Select all`, OR-within / AND-across logic, `(Blank / —)` option, flat `Reset`/`Apply` footer, and active-filter reset strip synced with `↓ EXPORT CSV`.

### 3.5 Level 4 — 32-Column Swiss Clinical Dossier (`FollowUpFormClient.tsx` + `lib/spmLinelistSchema.ts`)
- **Single-Row Swiss Command Bar (`border-[1.5px] border-[#0A0A0A]`)**: `← LINELIST` | `[STATE] • UPDATE FOLLOW-UP` | mono Patient ID chip.
- **Unified Dossier Frame (`border-[1.5px] border-[#111111]`)**:
  - 4-column Metadata Strip (`INMATE NAME` · `AGE / SEX` · `UNIQUE ID` · `FACILITY`) + rectangular `.dcm`/`.pdf` evidence buttons.
  - Compact 6-section jump strip (`Staff & Facility` · `Inmate Profile` · `01 Screening` · `02 Referral & Dx` · `03 ATT` · `04 HIV/ART & Notes`) with live `filled/total` counts.
  - **All 32 canonical columns** with exact live Sheet choices, searchable multi-select checklist for `10s Symptoms Present?`, and flush `rounded-[2px]` segmented controls.
  - **Light-Red Unupdated Highlighting**: sections with `0` filled fields render in `bg-[#FEF2F2]` with `shadow-[inset_3px_0_0_0_#DC2626]`, `UNUPDATED` tag, and `bg-[#FEE2E2]/45` field surfaces; non-blocking summary banner above the solid `#0A0A0A` `Save Follow-Up` footer lists unupdated sections.


## Pass 23 — Role-Based Designation Gate, Searchable State Combobox & Weathered Steel Lock Hardware
- Removed `"Default for State"` everywhere; default designation is `State Programme Manager (SPM)`.
- Selecting `Project Manager (PM)` smoothly collapses `STATE / SCOPE`, locks `stateCode = "ALL"`, clears partial PIN digits, and keeps the recessed olive-slate LCD cavity at a **fixed physical height** (`132px`) so the machined cast-steel hardware never shrinks or jumps.
- Selecting `SPM` or `ME` renders a dark-LCD searchable ARIA combobox for `STATE / SCOPE` containing all `STATE_WORKSPACE` rows sorted A→Z (excluding `ALL`), with inline auto-focused search (`name` or 2-letter code), keyboard navigation (`ArrowDown`/`ArrowUp`/`Enter`/`Escape`), empty state (`No matching state`), and complete global keypad listener isolation while open/focused.
- Upgraded `DiegeticLockTerminal.module.css` with a molded weathered cast-steel bezel (`border-radius: 11px`), 6 recessed micro-screws with rust halos, mid-bar divider flange, SVG fractal-noise micro-grain, fixed-height anti-glare olive-slate LCD glass with diagonal sheen, warm amber LED PIN dots, and sculpted pewter-steel/iron-oxide-crimson/tarnished-brass `3×4` push-buttons with spring press physics.
- Dynamic `_HHXR_Access_Codes!A1:J100` header-based parsing supports 9+ state rows and shifted `Designation_Options`, with strict server-side role-to-scope verification (`PM` ↔ `ALL`, `SPM`/`ME` ↔ single state).
