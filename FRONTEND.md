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

## 2. Global Header & Breadcrumb Bar
- **Left**: MoHFW / Alliance India emblem + full unclipped **`SAMADHAAN OS • HHXR`** + subtitle (`National TB Elimination Programme • Multi-State Follow-Up & ART Linkage System`).
- **Right (Minimal Controls Only)**: Notification Bell icon button + consolidated **Profile** dropdown menu (`w-80`) containing:
  1. **Identity & Role Header**: Logged-in name/email + dark navy role pill (`SPM & M&E (<STATE>)` or `PROJECT MANAGER (PM)`).
  2. **`GOOGLE SHEETS & SYNC`**: `Open <State> PC Tracker (Sheets)`, `Open <State> SPM & M&E Tracker (Sheets)` (or `Open HHXR Archive (Drive)` on PM view), and `Sync Live Sheets` with timestamp pill.
  3. **Account Footer**: `Sign Out` button (`signOut({ callbackUrl: "/login" })`).
- **Breadcrumb Strip** (Levels 1–4): `← Back` + clickable hierarchy (`MADHYA PRADESH (MP) > MONTH-WISE SUMMARY > FEB' 26 CALENDAR > 18TH FEB'26 LINELIST`).

---

## 3. Screen-by-Screen UI Specifications

### 3.1 Level 0 — Project Manager (PM) Consolidated View (`/dashboard/pm`)
- **No side drawer** on this screen.
- **5-Card Cascade KPI Strip**: `Total Screened (CXR)`, `Presumptive / Referred`, `Diagnosed (TB + HIV)`, `TB Treatment Initiated`, `ART Initiated (HIV+)`, each with progress bar/sparkline and sub-metrics.
- **Multi-State Filter Chips**: Horizontal pill bar (`All States (N)`, `Maharashtra (MH)`, `Gujarat (GJ)`, `Madhya Pradesh (MP)`, etc.).
- **State-Wise Consolidated Breakdown Table**:
  - Columns: `State`, `Screened (CXR)`, `Referred`, `Diagnosed`, `TB Linkage`, `ART Linkage`, `Pending Follow-Up`, `Actions`.
  - Actions per row: `Open PC Tracker`, `Open SPM & M&E Tracker`, `View Linelist ↗` (solid primary blue button).
- **Full-Width Multi-State Heatmap**: Positioned below the table; GitHub-style 7-row contribution matrix (`Mon`, `Wed`, `Fri` labels, month headers, `Less` → `More` legend, right-aligned year switcher `2026 | 2025`).

### 3.2 Level 1 — State Month-Wise Summary Breakdown (`/dashboard/[state]`)
- **5-Card State Cascade KPI Strip** with sparklines/progress bars.
- **Month-Wise Breakdown Grid**: 5-column desktop grid (`Jan' 26` – `Dec' 26`) with year toggle (`2026 | 2027`).
  - Each entire month card is a clickable `<Link>` with no bottom buttons and no green active dot; subtle right chevron (`>`) cues clickability.
  - Clean text-only metric rows: `Screened`, `Diagnosed`, `TB Treatment`, `ART Initiated`, and amber `Pending Follow-Up` pill.
- **Full-Width State Heatmap**: GitHub-style daily follow-up & treatment initiation calendar below the month cards.

### 3.3 Level 2 — Expanded Vertex Milestone Calendar (`/dashboard/[state]/[month]`)
- **Tight Vertical Spacing**: Month heading (`February 2026`) sits directly above the 5-card Cascade KPI strip with minimal whitespace.
- **No Linelist Table Below**: The calendar expands to occupy the primary viewport.
- **Refactored `vertex.tsx` Calendar Grid**:
  - Header bar: `VERTEX (vertex.tsx) — <Month Year> Daily Follow-Up & Milestone Calendar`, color legend (`Referred`, `Diagnosed`, `TB Initiated`, `ART Initiated`, `Pending Action`), and hint `(Click date to view full linelist on next page →)`.
  - 7-column Mon–Sun grid showing daily counts per cell (e.g., `14 CXR • 3 Referred`, `1 Diagnosed`, `1 TB Tx Initiated`). Active/selected day highlighted in primary navy `#0F3A68`.
  - Clicking any day cell routes directly to `/dashboard/[state]/[month]/[day]`.
- **Right-Hand `Trends` Sidebar (`Trends ([MMM' YY])` / `Milestone Summary & Performance`)**:
  - **2×2 Cumulative Totals Cards** (neutral slate `Total Screened`, soft amber `Suspected (Referred)`, soft emerald `Diagnosed (TB)`, soft blue `TB Treatment Initiated`).
  - **Monthly Cascade Conversion Bars** (4 evenly spaced horizontal progress bars with `0–100%` clamped fills, division-by-zero guards, and `min-w-[6px]` sliver when count > 0).

### 3.4 Level 3 — Daily Linelist & Action Timeline (`/dashboard/[state]/[month]/[day]`)
- **Header**: Clean ordinal date title (e.g., **`18th Feb'26`** — no "- Daily Detailed Linelist" suffix) + subtitle (`<State> State Workspace • N Inmates Screened on 18th Feb'26`).
- **Right Controls**: Segmented toggle **`18th Feb'26 (Day)` | `Feb' 26 (Month)`** (switches the 5 KPI cards between day-level and month-level totals) + `< 17th Feb | 19th Feb >` day stepper.
- **Filter Toolbar**: Search input (`Search Inmate ID, Name, Prison Facility, Status...`), status filter chips (`All`, `Presumptive`, `Pending Referral`, `Pending Diagnosis`, `Pending Treatment`, `Pending ART`, `Completed`), `Export to Sheets`, and `+ Add Follow-Up`.
- **Linelist Table**:
  - Columns: `Inmate ID`, `Patient Name / Age / Sex`, `Prison Facility`, `CXR Screening`, `Referral Status`, `Diagnosis (TB/HIV)`, `TB Treatment`, `ART Initiation`, `Status`, `Actions`.
- **Actions Dropdown Menu (Vertical Clinical Progress Timeline)**:
  - Header: `FOLLOW-UP TIMELINE — <PATIENT NAME>`
  - Connected vertical stepper:
    1. `Update Referral Status` — Green checkmark + `Done` pill (if completed)
    2. `Update Diagnosis Result` — Green checkmark + `Done` pill (if completed)
    3. `Initiate TB Treatment` — Blue active radio dot + highlighted row + `Next Step` pill
    4. `Initiate ART Linkage` — Muted circle (if pending/conditional)
  - Divider → `SAMADHAAN OS ARCHIVE`:
    - `View CXR Scan (.dcm)` (`SAMADHAAN` green badge)
    - `View Medical Report (.pdf)` (`SAMADHAAN` red badge)
  - Divider → `Add Follow-Up Note / Audit Log`
  - *(Note: "Mark Linkage Completed" is intentionally omitted.)*

### 3.5 Level 4 — Prefilled Contextual Clinical Form (`/dashboard/[state]/[month]/[day]/[inmateId]/update`)
- **Inmate Context Banner**: Soft blue-tinted summary box showing Patient Name, Age/Sex, Inmate ID, Prison Facility, CXR Date, Referral Facility, and inline `View SAMADHAAN CXR Scan (.dcm)` + `View Diagnostic Report (.pdf)` buttons.
- **4-Step Horizontal Stepper**: `Screening (Complete)` → `Referral (Complete)` → `Diagnosis (Complete)` → `TB Treatment (IN PROGRESS)`.
- **Two-Column Structured Form**:
  - Left (`Diagnosis Confirmation`): Test Method, Test Result, HIV Status, Diagnosis Date, Lab / Notification Number.
  - Right (`TB Treatment Initiation` / `ART Linkage`): Initiation Date, Treatment Facility, Regimen / Drug Category, Patient Weight Band, DOTS Provider / In-Charge, Nikshay ID / National TB Reg No., Current Treatment Status radio (`Initiated / On Treatment`, `Pending`, `Refusal/LAMA`).
  - Full-width `Clinical Notes / Remarks` textarea.
- **Action Footer**: Live target indicator (`Auto-saving to <State> SPM & M&E Google Sheets Tracker (Row N) • Logged by <User>`) + `Cancel` + green **`Save & Write-Back to Google Sheets`** CTA.