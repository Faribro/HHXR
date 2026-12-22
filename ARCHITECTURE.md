# Architecture & Technical Specifications
## SAMADHAAN OS • HHXR — 100% Google Sheets-Native Engine

| Component | Technology / Standard |
| :--- | :--- |
| **Framework** | Next.js (App Router, TypeScript, React 18+) |
| **Styling** | Tailwind CSS + shadcn/ui (White MoHFW Government Design System) |
| **Data Store** | **Zero-DB** — Google Sheets API v4 (Read + Two-Way Write-Back) + Google Drive API v3 |
| **Caching / Cold-Start** | In-Memory Rollup Map + Gzipped GCS Snapshot Hydration (`DRIVE_SNAPSHOT_GCS_URI`) |
| **Authentication** | NextAuth (SPM / M&E / PM roles) + GCP Application Default Credentials (ADC) via `medical-migration-sa` |
| **Deployment** | Google Cloud Run (`--project=medical-migration --region=asia-south1`, `--no-use-http2`) |

---

## 1. Repository Cleanup & Dependency Diet (`faribro/hhxr`)
Before implementing the Sheets-native engine, the legacy repository must be stripped of dead binaries, unused ML models, and PostgreSQL/Prisma dependencies:
- **Remove Binaries & Bloat**: `bin/gh.exe` (~50.5 MB), `gh.zip` (~13.1 MB), `gh-installer.msi`, `public/models/` (face-api shards ~6.6 MB), `deployment/`, `ecosystem.config.js`, `vercel.json`, `DEPLOYMENT_FIX.*`, `add-*secrets*`.
- **Remove Legacy Auth & Kiosk**: `components/NeuralFace*.tsx`, `components/TargetClientKiosk.tsx`, `app/kiosk/`, `app/api/auth/webauthn/`, `actions/webauthn.ts`, `lib/faceUtils.ts`.
- **Remove PC Role**: `app/dashboard/pc/`, PC-specific routes, and PC intake wizards.
- **Remove Database Layer**: `prisma/`, `lib/prisma.ts`, `@prisma/client`, `prisma`, `.env.pooler`, `seed*.ts`.
- **Add Lean Cloud Dependencies**: `google-auth-library` (for ADC-based Drive v3, Sheets v4, and GCS REST calls without heavy SDK bloat).

---

## 2. Environment Configuration (`lib/env.ts`)
All external IDs and URLs must be environment-driven (accepting either raw IDs or full Google Drive/Sheets URLs):

```env
# Multi-State Drive Root (contains state subfolders)
HHXR_STATES_ROOT_FOLDER_ID=109Wv1IHHlv7tqe4ZM_wCbDWtmLs_SuYF

# SAMADHAAN OS Cross-App Imaging Bridge
SAMADHAAN_OS_BASE_URL=https://samadhaan-os-689729715473.asia-south1.run.app
SAMADHAAN_HHXR_FOLDER_URL=https://samadhaan-os-689729715473.asia-south1.run.app/?folderId=16YSn61pYlR5i7vYF1UMlpXrOTZO3AJg1

# Optional: Extracted Data / Master Register Sheets for Patient ID -> Archive resolution
GOOGLE_MASTER_REGISTER_SHEET_IDS=

# Caching & Snapshot Hydration
SHEETS_CACHE_TTL_MS=300000
HHXR_SNAPSHOT_GCS_URI=gs://<bucket>/hhxr/state-snapshot-latest.json.gz

# Auth
NEXTAUTH_SECRET=
NEXTAUTH_URL=
```

---

## 3. Multi-State Discovery & Sheets-Native Join Engine (`lib/sheetsEngine.ts`)

### 3.1 Dynamic State Discovery
1. Query Google Drive API v3 (`files.list`) under `HHXR_STATES_ROOT_FOLDER_ID` for child folders (`mimeType = 'application/vnd.google-apps.folder' and trashed = false`), ignoring `_`-prefixed utility/quarantine folders.
2. Inside each state folder, list Google Spreadsheets (`mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`) and classify:
   - **PC Tracker** (read-only intake baseline).
   - **SPM & M&E Tracker** (read + write-back clinical follow-up tracker).
3. Cache the discovered state manifest (`StateManifest[]`) with sheet IDs, webViewLinks, and linkage health status.

### 3.2 Header-Name Column Resolution & Join Logic
- **Never hardcode column letters** (e.g., `F`, `G`, `H`). On each Sheet read, parse the header row into a normalized header-to-column-index map (`Map<string, { colIndex: number; colLetter: string }>`).
- **Join Key**: Normalize `Patient ID` / `Inmate ID` (trim, uppercase, collapse whitespace) to left-join **PC Tracker** intake rows with **SPM & M&E Tracker** follow-up rows.
- **Date Normalization**: Parse both canonical `DDMMYYYY` and legacy `YYYY-MM-DD` / `DD/MM/YYYY` strings into a canonical `YYYY-MM-DD` sort key and ordinal display format (`18th Feb'26`).

### 3.3 Two-Way Write-Back Contract (`updateFollowUpRow`)
- Uses Google Sheets API v4 `spreadsheets.values.batchUpdate` with `valueInputOption: 'USER_ENTERED'`.
- **Column Guardrail**: Writes strictly to whitelisted SPM/M&E follow-up columns (Referral Status/Facility/Date, Diagnosis Method/Result/Date, HIV Status, Lab/Notification No., TB Treatment Status/Date/Facility/Regimen/Weight Band/DOTS Provider/Nikshay ID, ART Status/Date, Clinical Notes, `Updated By`, `Updated At`).
- **Zero-Destruction Guardrail**: Never overwrites PC intake columns, never calls `values.clear`, and never deletes rows.
- **Optimistic Concurrency & Cache Invalidation**: Validates `rowIndex` + `inmateId` match before writing; on success, immediately patches the in-memory state cache and recomputes affected day/month/state rollups in $O(1)$ without forcing a full multi-state re-crawl.

---

## 4. Sub-50ms Performance & Space Optimization
- **In-Memory Rollup Map**: Pre-compute `StateRollup`, `MonthRollup`, `DayRollup` (for `vertex.tsx`), and `HeatmapBuckets` (by year) during sync so `GET` endpoints serve pre-aggregated JSON in `<20ms`.
- **GCS Snapshot Hydration**: After a full or incremental sync completes, persist a gzipped JSON snapshot to `HHXR_SNAPSHOT_GCS_URI`. On Cloud Run cold start, hydrate RAM from GCS in a single stream read before serving traffic.
- **Single-Flight Locking**: Deduplicate concurrent `POST /api/v1/sync` calls with an in-process promise lock.
- **HTTP Caching**: Return `ETag` and `Cache-Control: private, max-age=30, stale-while-revalidate=120` on read endpoints.

---

## 5. REST API Contract

| Endpoint | Method | Role Access | Description |
| :--- | :--- | :--- | :--- |
| `/api/v1/states` | `GET` | PM, SPM, M&E | Lists discovered states, Sheet links, sync health, and national 5-card KPIs. |
| `/api/v1/states/[stateCode]/months` | `GET` | PM, SPM, M&E | Returns 12-month breakdown cards + state heatmap buckets for a selected year. |
| `/api/v1/states/[stateCode]/calendar` | `GET` | PM, SPM, M&E | Returns `vertex.tsx` daily milestone counts & Vertex Trends for `YYYY-MM`. |
| `/api/v1/states/[stateCode]/linelist` | `GET` | PM, SPM, M&E | Returns daily (or monthly) joined inmate linelist + Day/Month KPI toggle payloads. |
| `/api/v1/linelist/follow-up` | `PATCH` | **SPM, M&E** | Validates payload, writes targeted cells to the state's SPM & M&E Sheet, updates cache. |
| `/api/v1/imaging/resolve` | `GET` | PM, SPM, M&E | Resolves `patient_id` to `SAMADHAAN OS` `.dcm` and `.pdf` URLs. |
| `/api/v1/sync` | `POST` | PM, SPM, M&E | Triggers single-flight live Sheets refresh and updates GCS snapshot. |

---

## 6. SAMADHAAN OS Cross-App Imaging Bridge
- For any inmate row or prefilled form, the UI constructs env-driven links to `SAMADHAAN_OS_BASE_URL`:
  - **DICOM Scan**: `${SAMADHAAN_OS_BASE_URL}/api/v1/files/dicom?patient_id=${encodeURIComponent(inmateId)}`
  - **PDF Report**: `${SAMADHAAN_OS_BASE_URL}/api/v1/files/pdf?patient_id=${encodeURIComponent(inmateId)}`
- Header button **`Open HHXR Archive (Drive)`** routes directly to `SAMADHAAN_HHXR_FOLDER_URL`.