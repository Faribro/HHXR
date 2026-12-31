export type HhxrRole = "PM" | "SPM" | "ME";

export interface HhxrUser {
  id: string;
  email: string;
  name: string;
  role: HhxrRole;
  states: string[]; // ["*"] for PM, or ["MP", "MH"] for SPM/ME
  isApproved: boolean;
}

export interface SheetReference {
  id: string;
  name: string;
  url: string;
  tabName?: string;
}

export interface StateManifest {
  code: string; // e.g., "MP", "MH", "GJ"
  name: string; // e.g., "Madhya Pradesh"
  folderId: string;
  folderUrl: string;
  pcTracker: SheetReference | null;
  spmTracker: SheetReference | null;
  status: "connected" | "partial" | "missing_sheets" | "error";
  lastSyncedAt: string | null;
  error?: string;
  errorCode?: "QUOTA_429" | "TIMEOUT" | "PARSE_ERROR" | "DISCOVERY_FAILED";
  stale?: boolean;
}

export interface CascadeKpis {
  screened: number;
  readyInDrive: number;
  readyPct: number;
  referred: number;
  referredPct: number;
  documented: number;
  diagnosedTotal: number;
  diagnosedPct: number;
  diagnosedTb: number;
  diagnosedHiv: number;
  tbTreatmentInitiated: number;
  tbLinkagePct: number;
  tbPending: number;
  artInitiated: number;
  artLinkagePct: number;
  artPending: number;
  pendingFollowUp: number;
  completed: number;
  avgLinkageDays: number;
}

export type ClinicalMilestoneStatus =
  | "completed"
  | "pending_referral"
  | "pending_diagnosis"
  | "pending_treatment"
  | "pending_art"
  | "normal";

export interface InmateRecord {
  inmateId: string;
  normalizedId: string;
  stateCode: string;
  stateName: string;
  patientName: string;
  age: string;
  sex: string;
  prisonFacility: string;
  district: string;
  // Screening (PC Tracker - Read-only baseline)
  cxrDate: string; // canonical YYYY-MM-DD
  cxrDateDisplay: string; // e.g. "18th Feb'26"
  cxrResult: "Presumptive" | "Normal" | "Pending" | "Other";
  hasDriveReady: boolean;
  // Referral (SPM & M&E Tracker - Write-back)
  referralStatus: string;
  referralFacility: string;
  referralDate: string;
  // Diagnosis (SPM & M&E Tracker - Write-back)
  testMethod: string;
  testResult: string;
  tbDiagnosed?: string;
  tbType?: string;
  diagnosisResult: string;
  diagnosisDate: string;
  hivStatus: string;
  labNumber: string;
  // TB Treatment (SPM & M&E Tracker - Write-back)
  tbTreatmentStatus: string;
  tbTreatmentDate: string;
  treatmentCompletionDate?: string;
  registrationDate?: string;
  tbTreatmentFacility: string;
  tbRegimen: string;
  weightBand: string;
  dotsProvider: string;
  nikshayId: string;
  // ART Initiation (SPM & M&E Tracker - Write-back)
  artStatus: string;
  artNumber?: string;
  artDate: string;
  artFacility: string;
  artRegimen: string;
  // Meta & Audit
  remarks?: string;
  clinicalNotes: string;
  updatedBy: string;
  updatedAt: string;
  // Sheet coordinates for safe targeted write-back
  inmateType?: string;
  pcSheetRowIndex?: number | null;
  pcTabName?: string | null;
  pcTabGid?: number | null;
  spmSheetRowIndex: number | null; // 1-based row number in SPM & M&E Tracker
  spmTabName: string | null;
  spmTabGid?: number | null;
  // Derived cascade state
  isPresumptive: boolean;
  isReferred: boolean;
  isTbDiagnosed: boolean;
  isHivPositive: boolean;
  isTbTreatmentInitiated: boolean;
  isArtInitiated: boolean;
  derivedStatus: ClinicalMilestoneStatus;
  derivedStatusLabel: string;
  nextStep: "referral" | "diagnosis" | "tb_treatment" | "art_linkage" | "none";
}

export interface StateSummaryRow {
  code: string;
  name: string;
  folderUrl: string;
  pcTrackerUrl: string | null;
  spmTrackerUrl: string | null;
  status: StateManifest["status"];
  kpis: CascadeKpis;
  lastSyncedAt: string | null;
  errorCode?: StateManifest["errorCode"];
  stale?: boolean;
}

export interface MonthSummaryCard {
  yearMonth: string; // e.g., "2026-02"
  label: string; // e.g., "Feb' 26"
  monthIndex: number; // 0..11
  kpis: CascadeKpis;
  hasData: boolean;
}

export interface DayMilestoneBucket {
  date: string; // YYYY-MM-DD
  day: number; // 1..31
  label: string; // e.g., "18th Feb'26"
  screened: number;
  referred: number;
  diagnosed: number;
  tbInitiated: number;
  artInitiated: number;
  pending: number;
  highlightInmate?: {
    inmateId: string;
    patientName: string;
    statusLabel: string;
  };
}

export interface PendingActionItem {
  inmateId: string;
  patientName: string;
  prisonFacility: string;
  date: string;
  stepLabel: string;
  stepCode: "Ref" | "Diag" | "TB Tx" | "ART";
}

export interface MonthlySeriesPoint {
  ym: string; // "YYYY-MM"
  screened: number;
  suspected?: number; // Card 02: Suspected pool (isPresumptive || isReferred)
  referred: number; // Card 03: Documented referral (isReferred && (referralDate || referralFacility))
  diagnosed: number;
  tbTx: number;
  artTx: number;
}

export interface VertexCalendarPayload {
  stateCode: string;
  stateName: string;
  yearMonth: string;
  monthLabel: string; // "February 2026"
  monthShortLabel: string; // "Feb' 26"
  kpis: CascadeKpis;
  facilityCount?: number;
  days: DayMilestoneBucket[];
  monthlySeries?: MonthlySeriesPoint[];
  pendingActions: PendingActionItem[];
  pcTrackerUrl: string | null;
  spmTrackerUrl: string | null;
  lastSyncedAt: string | null;
}

export interface HeatmapBucket {
  date: string; // YYYY-MM-DD
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  screened?: number;
  followUps?: number;
  suspected?: number; // Canonical Card 02: isPresumptive || isReferred
  documented?: number; // Canonical Card 03: isReferred && (referralDate || referralFacility)
  referred?: number; // Legacy field kept for backward compatibility (prefer `suspected` / `documented`)
  diagnosed?: number;
  linked?: number;
  pendingFollowUp?: number;
}

export interface UndatedRecordsSummary {
  screened: number;
  suspected: number;
  referred: number;
  diagnosed: number;
  diagnosedTb: number;
  diagnosedHiv: number;
  tbTreatmentInitiated: number;
  artInitiated: number;
  linked: number;
  pendingFollowUp: number;
}

export interface PmSummaryPayload {
  nationalKpis: CascadeKpis;
  states: StateSummaryRow[];
  heatmap: HeatmapBucket[];
  year: number;
  availableYears: number[];
  undatedSummary?: UndatedRecordsSummary;
  otherYearCount?: number;
  dataSource: "sheets" | "snapshot" | "demo";
  lastSyncedAt: string | null;
}

export interface StateMonthsPayload {
  stateCode: string;
  stateName: string;
  year: number;
  availableYears: number[];
  kpis: CascadeKpis;
  months: MonthSummaryCard[];
  heatmap: HeatmapBucket[];
  pcTrackerUrl: string | null;
  spmTrackerUrl: string | null;
  dataSource: "sheets" | "snapshot" | "demo";
  lastSyncedAt: string | null;
}

export interface DailyLinelistPayload {
  stateCode: string;
  stateName: string;
  yearMonth: string;
  monthShortLabel: string;
  date: string;
  dateDisplay: string; // "18th Feb'26"
  prevDate: string | null;
  nextDate: string | null;
  dayKpis: CascadeKpis;
  monthKpis: CascadeKpis;
  records: InmateRecord[];
  monthRecords?: InmateRecord[];
  pcTrackerUrl: string | null;
  spmTrackerUrl: string | null;
  lastSyncedAt: string | null;
}

export interface FollowUpUpdatePayload {
  stateCode: string;
  inmateId: string;
  spmSheetRowIndex: number;
  spmTabName?: string;
  // Referral
  referralStatus?: string;
  referralFacility?: string;
  referralDate?: string;
  // Diagnosis
  testMethod?: string;
  testResult?: string;
  tbDiagnosed?: string;
  tbType?: string;
  diagnosisDate?: string;
  hivStatus?: string;
  labNumber?: string;
  // TB Treatment
  tbTreatmentStatus?: string;
  tbTreatmentDate?: string;
  treatmentCompletionDate?: string;
  registrationDate?: string;
  tbTreatmentFacility?: string;
  tbRegimen?: string;
  weightBand?: string;
  dotsProvider?: string;
  nikshayId?: string;
  // ART Linkage
  artStatus?: string;
  artNumber?: string;
  artDate?: string;
  artFacility?: string;
  artRegimen?: string;
  // Notes
  remarks?: string;
  clinicalNotes?: string;
}

export interface FollowUpUpdateResult {
  success: boolean;
  stateCode: string;
  inmateId: string;
  updatedRowIndex: number;
  updatedColumns: string[];
  updatedBy: string;
  updatedAt: string;
  mode: "sheets" | "memory";
  record: InmateRecord;
}
