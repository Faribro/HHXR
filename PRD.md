# Product Requirements Document (PRD)
## SAMADHAAN OS • HHXR — Multi-State Clinical Follow-Up & ART Linkage System

| Attribute | Specification |
| :--- | :--- |
| **System Name** | SAMADHAAN OS • HHXR (Health-Hub Cross-Linkage & Referral) |
| **Owner** | MoHFW, National TB Elimination Programme (NTEP) & India HIV/AIDS Alliance |
| **Target Users** | National Project Managers (PM), State Programme Managers (SPM), M&E Officers |
| **Platform Model** | 100% Google Sheets-Native Web Application with Real-Time Two-Way Write-Back |
| **Data Source** | Multi-State Google Drive Hierarchy (`HHXR_STATES_ROOT_FOLDER_ID`) |
| **Imaging Bridge** | SAMADHAAN OS Cloud Run Archive (`.dcm` X-Ray & `.pdf` Diagnostic Reports) |
| **Target Environment** | Google Cloud Run (`asia-south1`, project `medical-migration`) |

---

## 1. Executive Summary & Purpose
**SAMADHAAN OS • HHXR** is a multi-state clinical follow-up and linkage platform that bridges prison Chest X-Ray (CXR) screening rosters with longitudinal referral, TB diagnosis, TB treatment initiation, and HIV/ART linkage across Indian states.

The application replaces the legacy PostgreSQL/Prisma stack in `faribro/hhxr` with a **100% Google Sheets-native, zero-database architecture**. It dynamically discovers state folders in Google Drive, joins each state's read-only **PC Tracker** with its writable **SPM & M&E Tracker**, provides a clean hierarchical workspace for PM, SPM, and M&E roles, and writes clinical updates directly back to Google Sheets in real time.

---

## 2. Core Problem & Objectives
1. **Fragmented Field Trackers**: Project Coordinators (PCs) record initial CXR screening data in state PC Trackers, while SPMs and M&E officers manage downstream referral, diagnosis, and treatment initiation in separate SPM & M&E Trackers.
2. **Cascade Attrition**: Without a unified longitudinal view, presumptive inmates drop off between screening, referral, GeneXpert/CBNAAT diagnosis, TB DOTS initiation, and ART linkage.
3. **Unnecessary PC Onboarding Overhead**: PCs already update their Google Sheets directly (or SPMs update on their behalf). Maintaining a separate PC login portal creates friction and data drift.
4. **Objectives**:
   - Eliminate PostgreSQL/Prisma and operate 100% natively on Google Sheets API v4.
   - Remove the PC role entirely; focus strictly on **PM**, **SPM**, and **M&E** workflows.
   - Deliver a 4-tier hierarchical UI (**PM Consolidated → State Month-Wise Summary → Vertex Daily Calendar → Daily Linelist & Prefilled Action Form**).
   - Provide one-click access to each inmate's `.dcm` and `.pdf` files hosted in **SAMADHAAN OS**.

---

## 3. User Roles & Permissions

| Role | Scope | Permissions | Primary Workspace |
| :--- | :--- | :--- | :--- |
| **Project Manager (PM)** | All States (National) | Read-only consolidated analytics, state comparison, drill-down into any state's month/calendar/linelist, direct links to state Sheets & HHXR Archive | National Consolidated Dashboard |
| **State Programme Manager (SPM)** | Assigned State(s) | Full read + **two-way write-back** to the state's SPM & M&E Tracker (Referral, Diagnosis, TB Treatment, ART Initiation, Notes) | State Month-Wise Summary → Vertex Calendar → Daily Linelist |
| **M&E Officer** | Assigned State(s) | Full read + **two-way write-back** to the state's SPM & M&E Tracker, audit verification, CSV/Sheets export | State Month-Wise Summary → Vertex Calendar → Daily Linelist |
| **Project Coordinator (PC)** | *Removed* | *No application login.* PCs continue updating their state PC Tracker Sheets directly. | N/A |

---

## 4. Clinical Cascade KPI Definitions
Every dashboard level displays a consistent **5-Card Clinical Cascade Strip** computed dynamically from the joined state Sheets:
1. **Total Screened (CXR)**: Total unique inmates screened (with Drive/Archive readiness percentage).
2. **Presumptive / Referred**: Inmates flagged as presumptive TB or referred to a diagnostic facility (% of Screened).
3. **Diagnosed (TB + HIV)**: Confirmed TB+ (GeneXpert/CBNAAT) and/or HIV+ cases (% of Referred, with TB/HIV split).
4. **TB Treatment Initiated**: Confirmed TB+ inmates started on DOTS / anti-TB regimen (Linkage % + pending count).
5. **ART Initiated (HIV+)**: Confirmed HIV+ inmates initiated on Anti-Retroviral Therapy (Linkage % + pending count).

---

## 5. Functional Requirements & Navigation Flow

### 5.1 Level 0 — National PM Consolidated View
- Displays aggregated 5-card Cascade KPIs across all discovered states.
- Multi-state filter chips (`All States`, `Maharashtra (MH)`, `Gujarat (GJ)`, `Madhya Pradesh (MP)`, etc.).
- State-wise consolidated breakdown table with per-state metrics and three action buttons per row:
  - `Open PC Tracker` (opens Google Sheet in new tab)
  - `Open SPM & M&E Tracker` (opens Google Sheet in new tab)
  - `View Linelist` (navigates to that state's Month-Wise Summary)
- Full-width GitHub-style **Multi-State Follow-Up Heatmap** below the table with year selector.
- Header includes **`Open HHXR Archive (Drive)`** routing directly to `SAMADHAAN_HHXR_FOLDER_URL`.
- **No side drawer** on the main PM page.

### 5.2 Level 1 — State Month-Wise Summary Breakdown (SPM / M&E Landing)
- Displays state-level 5-card Cascade KPIs and header shortcuts (`Open <State> PC Tracker`, `Open <State> SPM & M&E Tracker`, `Sync Live Sheets`).
- 12-card **Month-Wise Breakdown Grid** (`Jan' 26` through `Dec' 26`, with year switcher).
- Each month card shows Screened, Referred, Diagnosed (TB/HIV), TB Treatment Initiated, ART Initiated, and Pending Follow-Up badge, plus `View Linelist ->` and `Open Sheet`.
- Full-width state **Daily Follow-Up & Treatment Initiation Heatmap** below the month grid.

### 5.3 Level 2 — Expanded Vertex Daily Calendar (`vertex.tsx`)
- Opened when clicking `View Linelist` on a month card.
- Displays the month heading (tight vertical spacing, no excess whitespace), 5-card Cascade KPIs, and an **expanded full-month Vertex Calendar** (no linelist table below it).
- Right-hand **Vertex Trends** panel showing monthly Linkage Rate ring, Average Linkage Time (days), and top Pending Actions.
- Clicking any date cell navigates to **Level 3 — Daily Linelist** for that date.

### 5.4 Level 3 — Daily Linelist & Action Timeline Dropdown
- Clean ordinal date heading (e.g., **`18th Feb'26`** — without redundant "- Daily Detailed Linelist" suffix).
- **Day / Month Metrics Toggle** (`18th Feb'26 (Day)` | `Feb' 26 (Month)`) plus `< Prev Day` / `Next Day >` navigation.
- Search bar, status filter chips (`All`, `Presumptive`, `Pending Referral`, `Pending Diagnosis`, `Pending Treatment`, `Pending ART`, `Completed`), `Export to Sheets`, and `+ Add Follow-Up`.
- Full daily linelist table with an **Actions** dropdown per row containing:
  - **Vertical Clinical Progress Timeline**:
    - Completed steps marked with green checkmarks (`Done`).
    - Next required step highlighted in blue (`Next Step`).
    - Future/conditional steps shown as pending.
    - *(No "Mark Linkage Completed" button — completion is derived automatically from clinical milestones.)*
  - **SAMADHAAN OS Archive Links**: `View CXR Scan (.dcm)` and `View Medical Report (.pdf)`.
  - `Add Follow-Up Note / Audit Log`.

### 5.5 Level 4 — Prefilled Contextual Update Form (Two-Way Write-Back)
- Clicking any step in the Actions timeline (e.g., *Update Diagnosis Result* or *Initiate TB Treatment*) opens a dedicated, prefilled full-page form for that specific inmate.
- Displays an **Inmate Context Banner** (Name, Age/Sex, Inmate ID, Prison Facility, CXR Date, Referral Facility, and direct `.dcm`/`.pdf` archive buttons) and a **4-step horizontal progress stepper**.
- Editable clinical fields for Diagnosis Confirmation (Test Method, Result, HIV Status, Diagnosis Date, Lab/Notification No.) and TB/ART Treatment Initiation (Initiation Date, Facility, Regimen, Weight Band, DOTS Provider, Nikshay ID, Treatment Status, Clinical Notes).
- Footer displays target Sheet row metadata and **`Save & Write-Back to Google Sheets`**, executing a targeted Sheets API v4 update with optimistic UI feedback.

---

## 6. Non-Functional Requirements
- **Zero Hardcoding**: All state folders, sheet IDs, and counts are discovered dynamically from Drive/Sheets.
- **Latency**: Sub-50ms warm/cold dashboard reads via in-memory rollup caching and GCS snapshot hydration.
- **Data Safety**: Never call `values.clear`, never delete rows, and never overwrite PC intake columns during SPM/M&E write-back.
- **Auditability**: Every write-back stamps `updatedBy` (user email/role) and `updatedAt` (IST timestamp).
- **Isolation**: Deploy strictly to GCP project `medical-migration` (`asia-south1`); `cs-p3-production` must remain untouched.