import type {
  CascadeKpis,
  ClinicalMilestoneStatus,
  HeatmapBucket,
  InmateRecord,
} from "@/types/hhxr";
import { diffDaysIso } from "./dateUtils.ts";

export interface HeaderColumnRef {
  colIndex: number; // 0-based
  colLetter: string; // e.g., "A", "Z", "AA"
  rawHeader: string;
}

export type HeaderMap = Map<string, HeaderColumnRef>;

export interface IndexedSheetRow {
  row: string[];
  sheetRowIndex: number; // exact 1-based Google Sheet row number
}

export interface DetectedSheetTable {
  headerRowIndex: number; // 0-based index in values[]
  headerSheetRow: number; // 1-based Google Sheet row number
  skippedIndexRow: boolean;
  headers: string[];
  rows: IndexedSheetRow[];
}

export function normalizeHeader(header: string): string {
  return String(header || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normalizeInmateId(raw?: string | null): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9_-]/g, "")
    .trim();
}

export function normalizeCompositeJoinKey(
  inmateName: string,
  facilityName: string,
  isoDate: string
): string {
  const clean = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .trim();
  const n = clean(inmateName);
  const f = clean(facilityName);
  const d = clean(isoDate);
  if (!n || !d) return "";
  return `${n}|${f}|${d}`;
}

export function columnIndexToLetter(index: number): string {
  let n = index;
  let result = "";
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function buildHeaderMap(headers: string[]): HeaderMap {
  const map: HeaderMap = new Map();
  headers.forEach((raw, colIndex) => {
    const norm = normalizeHeader(raw);
    if (norm && !map.has(norm)) {
      map.set(norm, {
        colIndex,
        colLetter: columnIndexToLetter(colIndex),
        rawHeader: String(raw || "").trim(),
      });
    }
  });
  return map;
}

/**
 * Returns true when a row's first 5 non-empty cells are sequential integers (1, 2, 3, 4, 5).
 * Live PC & SPM Tracker sheets use Row 3 as a numeric column index row.
 */
export function isNumericIndexRow(row: string[] | undefined): boolean {
  if (!row || row.length < 5) return false;
  const nonEmpty = row
    .map((c) => String(c ?? "").trim())
    .filter((c) => c.length > 0)
    .slice(0, 5);
  if (nonEmpty.length < 5) return false;
  return nonEmpty.every((val, i) => val === String(i + 1));
}

/**
 * Scans Rows 1–6 (indices 0..5) to locate the true header row containing
 * BOTH `Unique ID` and `Inmate Name` (falling back to row with most non-empty cells),
 * skips any subsequent numeric column index row (1, 2, 3, 4, 5...),
 * and preserves the exact 1-based Google Sheet row number for every data row.
 */
export function detectHeaderAndDataRows(values: string[][]): DetectedSheetTable {
  if (!values || values.length === 0) {
    return {
      headerRowIndex: 0,
      headerSheetRow: 1,
      skippedIndexRow: false,
      headers: [],
      rows: [],
    };
  }

  const scanLimit = Math.min(6, values.length);
  let headerRowIndex = -1;

  // Priority 1: row containing both "Unique ID" (or inmate/patient id) and "Inmate Name" (or patient name)
  for (let i = 0; i < scanLimit; i++) {
    const normed = (values[i] || []).map(normalizeHeader);
    const hasUniqueId = normed.some((h) => h === "unique id" || h === "inmate id" || h === "patient id");
    const hasInmateName = normed.some((h) => h === "inmate name" || h === "patient name");
    if (hasUniqueId && hasInmateName) {
      headerRowIndex = i;
      break;
    }
  }

  // Priority 2: fallback to row with the highest non-empty cell count (ignoring pure numeric index rows)
  if (headerRowIndex === -1) {
    let maxNonEmpty = 0;
    headerRowIndex = 0;
    for (let i = 0; i < scanLimit; i++) {
      const row = values[i] || [];
      if (isNumericIndexRow(row)) continue;
      const count = row.filter((c) => String(c ?? "").trim().length > 0).length;
      if (count > maxNonEmpty) {
        maxNonEmpty = count;
        headerRowIndex = i;
      }
    }
  }

  const headers = values[headerRowIndex] || [];
  let dataStartIndex = headerRowIndex + 1;
  let skippedIndexRow = false;

  // Skip numeric column index row (1, 2, 3, 4, 5...) if present right below header
  while (dataStartIndex < values.length && isNumericIndexRow(values[dataStartIndex])) {
    skippedIndexRow = true;
    dataStartIndex += 1;
  }

  const rows: IndexedSheetRow[] = [];
  for (let i = dataStartIndex; i < values.length; i++) {
    const row = values[i] || [];
    if (row.every((c) => String(c ?? "").trim().length === 0)) continue;
    rows.push({
      row,
      sheetRowIndex: i + 1, // exact 1-based Google Sheet row number
    });
  }

  return {
    headerRowIndex,
    headerSheetRow: headerRowIndex + 1,
    skippedIndexRow,
    headers,
    rows,
  };
}

export const FIELD_HEADER_ALIASES = {
  // Exact live PC Tracker & SPM Linelist aliases
  staffName: ["name of the staff", "staff name"],
  state: ["state", "state name"],
  district: ["district", "district name", "city"],
  facilityType: [
    "facility type (prison/ocs/jh cci/drug rehab/others)",
    "facility type",
  ],
  inmateType: [
    "inmate type (under trial/convicted/other)",
    "inmate type",
  ],
  guardianName: ["father / husband's name", "father husband s name", "guardian name"],
  dob: ["date of birth", "dob"],
  contactNumber: ["contact number", "phone number", "mobile"],
  address: ["address"],
  symptoms: [
    "10s symptoms present? (you can select more than one symptoms)",
    "10s symptoms present",
    "symptoms present",
  ],
  pastTbHistory: [
    "whether any past history of tb? (yes/no)",
    "past history of tb",
  ],
  inmateId: [
    "unique id",
    "inmate id",
    "patient id",
    "uid",
    "inmate unique id",
    "participant id",
    "id",
  ],
  patientName: [
    "inmate name",
    "patient name",
    "full name",
    "client name",
    "name",
  ],
  age: ["age", "age yrs", "age years"],
  sex: ["sex (male/female/tg)", "sex", "gender"],
  prisonFacility: [
    "facility name",
    "prison facility",
    "jail name",
    "prison name",
    "institution",
    "center name",
    "facility",
  ],
  cxrDate: [
    "date of screening - ch-x ray (dd/mm/yy)",
    "date of screening ch x ray dd mm yy",
    "date of screening",
    "cxr date",
    "screening date",
    "date of cxr",
    "study date",
    "date",
  ],
  cxrResult: [
    "chest x ray result (suspected tb case / normal)",
    "chest x ray result",
    "cxr result",
    "x ray result",
    "xray result",
    "cxr status",
    "screening result",
    "cxr finding",
    "ai result",
  ],
  hasDriveReady: ["drive ready", "file status", "ready in drive", "archive status"],
  // Whitelisted SPM & M&E write-back columns
  referralStatus: ["referral status", "referred status", "referred", "referral"],
  referralFacility: [
    "name of facility where referred to",
    "referral facility",
    "referred to",
    "dtc facility",
    "diagnostic facility",
  ],
  referralDate: [
    "date of referral for tb examination (sputum) (dd/mm/yy)",
    "date of referral for tb examination",
    "referral date",
    "date of referral",
    "referred date",
  ],
  testMethod: ["test method", "diagnostic test", "tb test method", "lab test"],
  tbDiagnosed: ["tb diagnosed (y/n)", "tb diagnosed"],
  testResult: [
    "tb diagnosed (y/n)",
    "test result",
    "diagnosis result",
    "tb result",
    "genexpert result",
    "gene xpert result",
    "cbnaat result",
  ],
  tbType: ["type of tb diagnosed (p/ep)", "type of tb diagnosed", "tb type"],
  diagnosisDate: [
    "date of tb diagnosed (dd/mm/yy)",
    "date of tb diagnosed",
    "diagnosis date",
    "date of diagnosis",
    "result date",
  ],
  hivStatus: [
    "hiv status (positive/negative/unknown)",
    "hiv status",
    "hiv result",
    "hiv",
  ],
  labNumber: ["lab number", "notification number", "lab notification no", "lab id"],
  tbTreatmentStatus: ["tb treatment status", "tb treatment", "treatment status", "dots status"],
  tbTreatmentDate: [
    "date of starting att (dd/mm/yyyy)",
    "date of starting att",
    "tb treatment date",
    "treatment initiation date",
    "dots date",
    "tx start date",
  ],
  treatmentCompletionDate: [
    "date of treatment completion (dd/mm/yyyy)",
    "date of treatment completion",
  ],
  tbTreatmentFacility: ["tb treatment facility", "treatment facility", "dots center"],
  tbRegimen: ["tb regimen", "regimen", "drug category", "regimen drug category"],
  weightBand: ["weight band", "patient weight band", "weight"],
  dotsProvider: ["dots provider", "in charge", "provider", "dots provider in charge"],
  nikshayId: ["nikshay/abha id", "nikshay abha id", "nikshay id", "national tb reg no", "nikshay"],
  registrationDate: [
    "date of registration (dd/mm/yyyy)",
    "date of registration",
  ],
  artStatus: [
    "status at time of referral (pre art / on art)",
    "status at time of referral",
    "art status",
    "art initiation",
    "art linkage",
    "art",
  ],
  artNumber: [
    "art number (if on art at the time of referral)",
    "art number",
  ],
  artDate: ["art date", "art initiation date", "date of art"],
  artFacility: ["art facility", "art centre", "art center"],
  artRegimen: ["art regimen"],
  clinicalNotes: ["additional notes", "clinical notes", "remarks", "notes", "follow up note", "comments"],
  additionalNotes: ["additional notes"],
  remarks: ["remarks"],
  updatedBy: ["updated by", "last updated by", "modified by"],
  updatedAt: ["updated at", "last updated at", "modified at", "audit timestamp"],
} as const;

export type FieldKey = keyof typeof FIELD_HEADER_ALIASES;

/**
 * Strictly whitelisted fields permitted during SPM & M&E write-back.
 * PC intake baseline fields (inmateId, patientName, age, sex, prisonFacility, cxrDate, cxrResult)
 * are explicitly EXCLUDED to prevent accidental overwrite.
 */
export const WHITELISTED_SPM_WRITE_FIELDS: ReadonlySet<FieldKey> = new Set([
  "referralStatus",
  "referralFacility",
  "referralDate",
  "testMethod",
  "tbDiagnosed",
  "testResult",
  "tbType",
  "diagnosisDate",
  "hivStatus",
  "labNumber",
  "tbTreatmentStatus",
  "tbTreatmentDate",
  "treatmentCompletionDate",
  "tbTreatmentFacility",
  "tbRegimen",
  "weightBand",
  "dotsProvider",
  "nikshayId",
  "registrationDate",
  "artStatus",
  "artNumber",
  "artDate",
  "artFacility",
  "artRegimen",
  "clinicalNotes",
  "additionalNotes",
  "remarks",
  "updatedBy",
  "updatedAt",
]);

export function resolveHeaderRef(
  headerMap: HeaderMap,
  field: FieldKey
): HeaderColumnRef | null {
  const aliases = FIELD_HEADER_ALIASES[field];
  for (const alias of aliases) {
    const exact = headerMap.get(normalizeHeader(alias));
    if (exact) return exact;
  }
  // Substring fallback using normalized alias (length >= 6)
  for (const alias of aliases) {
    const normAlias = normalizeHeader(alias);
    if (normAlias.length < 6) continue;
    for (const [normKey, ref] of headerMap.entries()) {
      if (normKey.includes(normAlias)) return ref;
    }
  }
  return null;
}

export function getCellValue(
  row: string[],
  headerMap: HeaderMap,
  field: FieldKey
): string {
  const ref = resolveHeaderRef(headerMap, field);
  if (!ref) return "";
  return String(row[ref.colIndex] ?? "").trim();
}

/** Maps live sheet TB type codes: "P" -> "Pulmonary", "EP" -> "Extra-Pulmonary". */
export function mapTbType(raw?: string | null): string {
  const s = String(raw || "").trim().toUpperCase();
  if (s === "P" || s === "PULMONARY") return "Pulmonary";
  if (s === "EP" || s === "EXTRA-PULMONARY" || s === "EXTRAPULMONARY") return "Extra-Pulmonary";
  return String(raw || "").trim();
}

/** Appends a concise IST audit stamp to Additional Notes when dedicated audit columns are absent. */
export function appendAuditStamp(
  existingNotes: string,
  actorEmail: string,
  istDdMmYyyy: string
): string {
  const stamp = `[Updated by ${actorEmail} | ${istDdMmYyyy}]`;
  const trimmed = String(existingNotes || "").trim();
  if (!trimmed) return stamp;
  return `${trimmed}\n${stamp}`;
}

export function deriveClinicalStatus(record: {
  cxrResult: string;
  referralStatus: string;
  referralFacility: string;
  testResult: string;
  hivStatus: string;
  tbTreatmentStatus: string;
  tbTreatmentDate: string;
  artStatus: string;
  artDate: string;
}): {
  isPresumptive: boolean;
  isReferred: boolean;
  isTbDiagnosed: boolean;
  isHivPositive: boolean;
  isTbTreatmentInitiated: boolean;
  isArtInitiated: boolean;
  derivedStatus: ClinicalMilestoneStatus;
  derivedStatusLabel: string;
  nextStep: "referral" | "diagnosis" | "tb_treatment" | "art_linkage" | "none";
} {
  const cxr = record.cxrResult.toLowerCase();
  const ref = `${record.referralStatus} ${record.referralFacility}`.toLowerCase();
  const diag = record.testResult.toLowerCase().trim();
  const hiv = record.hivStatus.toLowerCase();
  const tbTx = record.tbTreatmentStatus.toLowerCase();
  const art = record.artStatus.toLowerCase();

  const isTbTreatmentInitiated =
    Boolean(record.tbTreatmentDate.trim()) ||
    (/initiated|on treatment|started|complete|4fdc|dots/.test(tbTx) &&
      !/pending|not initiated|refusal|lama/.test(tbTx));

  const isTbDiagnosed =
    diag === "y" ||
    diag === "yes" ||
    isTbTreatmentInitiated ||
    (/tb positive|tb\+|mtb detected|positive/.test(diag) &&
      !/negative|not detected|pending/.test(diag));

  const isPresumptive =
    /suspected tb case|presumptive|suspect|abnormal|tb|refer/.test(cxr) ||
    ref.trim().length > 0 ||
    isTbDiagnosed ||
    /reactive|positive|hiv\+/.test(hiv);

  const isReferred =
    Boolean(record.referralFacility.trim()) ||
    (/referred|dtc|done|complete|sent/.test(ref) && !/pending|not referred/.test(ref));

  const isHivPositive =
    /reactive|positive|hiv\+/.test(hiv) && !/non-reactive|non reactive|negative/.test(hiv);

  const isArtInitiated =
    Boolean(record.artDate.trim()) ||
    (/initiated|on art|started|tld|complete/.test(art) &&
      !/pending|not initiated|refusal|lama/.test(art));

  if (!isPresumptive) {
    return {
      isPresumptive,
      isReferred,
      isTbDiagnosed,
      isHivPositive,
      isTbTreatmentInitiated,
      isArtInitiated,
      derivedStatus: "completed",
      derivedStatusLabel: "Completed",
      nextStep: "none",
    };
  }

  if (!isReferred) {
    return {
      isPresumptive,
      isReferred,
      isTbDiagnosed,
      isHivPositive,
      isTbTreatmentInitiated,
      isArtInitiated,
      derivedStatus: "pending_referral",
      derivedStatusLabel: "Pending Referral",
      nextStep: "referral",
    };
  }

  if (!diag || /pending|awaited|in progress/.test(diag)) {
    return {
      isPresumptive,
      isReferred,
      isTbDiagnosed,
      isHivPositive,
      isTbTreatmentInitiated,
      isArtInitiated,
      derivedStatus: "pending_diagnosis",
      derivedStatusLabel: "Pending Diagnosis",
      nextStep: "diagnosis",
    };
  }

  if (isTbDiagnosed && !isTbTreatmentInitiated) {
    return {
      isPresumptive,
      isReferred,
      isTbDiagnosed,
      isHivPositive,
      isTbTreatmentInitiated,
      isArtInitiated,
      derivedStatus: "pending_treatment",
      derivedStatusLabel: "Pending Treatment",
      nextStep: "tb_treatment",
    };
  }

  if (isHivPositive && !isArtInitiated) {
    return {
      isPresumptive,
      isReferred,
      isTbDiagnosed,
      isHivPositive,
      isTbTreatmentInitiated,
      isArtInitiated,
      derivedStatus: "pending_art",
      derivedStatusLabel: "Pending ART",
      nextStep: "art_linkage",
    };
  }

  return {
    isPresumptive,
    isReferred,
    isTbDiagnosed,
    isHivPositive,
    isTbTreatmentInitiated,
    isArtInitiated,
    derivedStatus: "completed",
    derivedStatusLabel: "Completed",
    nextStep: "none",
  };
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function computeCascadeKpis(records: InmateRecord[]): CascadeKpis {
  let readyInDrive = 0;
  let referred = 0;
  let documented = 0;
  let diagnosedTb = 0;
  let diagnosedHiv = 0;
  let diagnosedTotal = 0;
  let tbTreatmentInitiated = 0;
  let artInitiated = 0;
  let pendingFollowUp = 0;
  let completed = 0;
  let linkageDaysSum = 0;
  let linkageDaysCount = 0;

  for (const r of records) {
    if (r.hasDriveReady) readyInDrive += 1;
    if (r.isPresumptive || r.isReferred) referred += 1;
    if (r.isReferred && (r.referralDate || r.referralFacility)) documented += 1;
    if (r.isTbDiagnosed) diagnosedTb += 1;
    if (r.isHivPositive) diagnosedHiv += 1;
    if (r.isTbDiagnosed || r.isHivPositive) diagnosedTotal += 1;
    if (r.isTbTreatmentInitiated) {
      tbTreatmentInitiated += 1;
      const d = diffDaysIso(r.cxrDate, r.tbTreatmentDate);
      if (d !== null) {
        linkageDaysSum += d;
        linkageDaysCount += 1;
      }
    }
    if (r.isArtInitiated) artInitiated += 1;
    if (r.derivedStatus === "completed") {
      completed += 1;
    } else {
      pendingFollowUp += 1;
    }
  }

  const screened = records.length;
  const tbPending = Math.max(0, diagnosedTb - tbTreatmentInitiated);
  const artPending = Math.max(0, diagnosedHiv - artInitiated);

  return {
    screened,
    readyInDrive,
    readyPct: pct(readyInDrive, screened),
    referred,
    referredPct: pct(referred, screened),
    documented,
    diagnosedTotal,
    diagnosedPct: pct(diagnosedTotal, referred),
    diagnosedTb,
    diagnosedHiv,
    tbTreatmentInitiated,
    tbLinkagePct: pct(tbTreatmentInitiated, diagnosedTb),
    tbPending,
    artInitiated,
    artLinkagePct: pct(artInitiated, diagnosedHiv),
    artPending,
    pendingFollowUp,
    completed,
    avgLinkageDays:
      linkageDaysCount > 0 ? Math.round((linkageDaysSum / linkageDaysCount) * 10) / 10 : 0,
  };
}

export function computeHeatmapBuckets(
  records: InmateRecord[],
  year: number
): HeatmapBucket[] {
  interface DayAgg {
    total: number;
    screened: number;
    followUps: number;
    referred: number;
    diagnosed: number;
    linked: number;
    pendingFollowUp: number;
  }
  const counts = new Map<string, DayAgg>();
  const prefix = `${year}-`;

  const getEntry = (date: string): DayAgg => {
    let e = counts.get(date);
    if (!e) {
      e = {
        total: 0,
        screened: 0,
        followUps: 0,
        referred: 0,
        diagnosed: 0,
        linked: 0,
        pendingFollowUp: 0,
      };
      counts.set(date, e);
    }
    return e;
  };

  for (const r of records) {
    if (r.cxrDate && r.cxrDate.startsWith(prefix)) {
      const e = getEntry(r.cxrDate);
      e.screened += 1;
      e.total += 1;
      if (r.isReferred) e.referred += 1;
      if (r.isTbDiagnosed || r.isHivPositive) e.diagnosed += 1;
      if (r.isTbTreatmentInitiated || r.isArtInitiated) e.linked += 1;
      if (
        r.derivedStatus === "pending_referral" ||
        r.derivedStatus === "pending_diagnosis" ||
        r.derivedStatus === "pending_treatment" ||
        r.derivedStatus === "pending_art"
      ) {
        e.pendingFollowUp += 1;
      }
    }

    const followUpDate =
      r.artDate || r.tbTreatmentDate || r.diagnosisDate || r.referralDate;
    if (followUpDate && followUpDate.startsWith(prefix)) {
      const fe = getEntry(followUpDate);
      fe.followUps += 1;
      fe.total += 1;
    }
  }

  let max = 0;
  for (const v of counts.values()) {
    if (v.total > max) max = v.total;
  }

  const buckets: HeatmapBucket[] = [];
  for (const [date, entry] of counts.entries()) {
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (entry.total > 0 && max > 0) {
      const ratio = entry.total / max;
      if (ratio >= 0.75) level = 4;
      else if (ratio >= 0.5) level = 3;
      else if (ratio >= 0.25) level = 2;
      else level = 1;
    }
    buckets.push({
      date,
      count: entry.total,
      level,
      screened: entry.screened,
      followUps: entry.followUps,
      referred: entry.referred,
      diagnosed: entry.diagnosed,
      linked: entry.linked,
      pendingFollowUp: entry.pendingFollowUp,
    });
  }

  return buckets.sort((a, b) => a.date.localeCompare(b.date));
}
