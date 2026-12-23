import type { InmateRecord } from "@/types/hhxr";

export const FACILITY_TYPE_CHOICES = [
  "Prison",
  "OCS",
  "JH CCI",
  "Drug Rehab",
  "Others",
] as const;

export const INMATE_TYPE_CHOICES = [
  "Under Trial",
  "Convicted",
  "Other",
] as const;

export const SEX_CHOICES = ["Male", "Female", "TG"] as const;

export const SCREENING_RESULT_CHOICES = [
  "Suspected TB Case",
  "Normal",
] as const;

export const YES_NO_CHOICES = ["Yes", "No"] as const;

export const TB_DIAGNOSED_CHOICES = ["Yes", "No", "Pending"] as const;

export const TB_TYPE_CHOICES = ["P", "EP"] as const;

export const HIV_STATUS_CHOICES = [
  "Positive",
  "Negative",
  "Unknown",
] as const;

export const REFERRAL_ART_STATUS_CHOICES = ["Pre ART", "On ART"] as const;

export const SYMPTOMS_10S_CHOICES = [
  "Cough >= 2 weeks",
  "Fever",
  "Night sweats",
  "Weight loss",
  "Hemoptysis (blood in sputum)",
  "Chest pain",
  "Loss of appetite",
  "Shortness of breath",
  "Swollen lymph nodes",
  "Fatigue / weakness",
] as const;

export type SpmSectionKey =
  | "staff_facility"
  | "inmate_profile"
  | "screening"
  | "referral_dx"
  | "att"
  | "hiv_notes";

export interface SpmColumnDef {
  key: keyof SpmLinelistFormValues;
  sheetHeader: string;
  section: SpmSectionKey;
  kind: "text" | "date_short" | "date_full" | "choice" | "multi_choice" | "textarea";
  choices?: readonly string[];
  required?: boolean;
}

/**
 * Canonical 32-column SPM Linelist schema matching live Google Sheet headers and choices.
 */
export const SPM_LINELIST_COLUMNS: readonly SpmColumnDef[] = [
  // Staff & Facility (5)
  { key: "staffName", sheetHeader: "Name of the Staff", section: "staff_facility", kind: "text" },
  { key: "state", sheetHeader: "State", section: "staff_facility", kind: "text", required: true },
  { key: "district", sheetHeader: "District", section: "staff_facility", kind: "text", required: true },
  { key: "facilityName", sheetHeader: "Facility Name", section: "staff_facility", kind: "text", required: true },
  { key: "facilityType", sheetHeader: "Facility Type", section: "staff_facility", kind: "choice", choices: FACILITY_TYPE_CHOICES },

  // Inmate Profile (10)
  { key: "screeningDate", sheetHeader: "Date of Screening - CH-x ray (dd/mm/yy)", section: "inmate_profile", kind: "date_short", required: true },
  { key: "uniqueId", sheetHeader: "Unique ID", section: "inmate_profile", kind: "text", required: true },
  { key: "inmateName", sheetHeader: "Inmate Name", section: "inmate_profile", kind: "text", required: true },
  { key: "inmateType", sheetHeader: "Inmate Type", section: "inmate_profile", kind: "choice", choices: INMATE_TYPE_CHOICES },
  { key: "guardianName", sheetHeader: "Father / Husband's Name", section: "inmate_profile", kind: "text" },
  { key: "dob", sheetHeader: "Date of Birth", section: "inmate_profile", kind: "date_full" },
  { key: "age", sheetHeader: "Age", section: "inmate_profile", kind: "text", required: true },
  { key: "sex", sheetHeader: "Sex", section: "inmate_profile", kind: "choice", choices: SEX_CHOICES, required: true },
  { key: "contactNumber", sheetHeader: "Contact Number", section: "inmate_profile", kind: "text" },
  { key: "address", sheetHeader: "Address", section: "inmate_profile", kind: "textarea" },

  // 01 Screening (3)
  { key: "cxrResult", sheetHeader: "Chest x ray Result", section: "screening", kind: "choice", choices: SCREENING_RESULT_CHOICES, required: true },
  { key: "symptoms10s", sheetHeader: "10s Symptoms Present?", section: "screening", kind: "multi_choice", choices: SYMPTOMS_10S_CHOICES },
  { key: "pastTbHistory", sheetHeader: "Whether any past history of TB?", section: "screening", kind: "choice", choices: YES_NO_CHOICES },

  // 02 Referral & Dx (5)
  { key: "referralDate", sheetHeader: "Date of referral for TB Examination (sputum) (dd/mm/yy)", section: "referral_dx", kind: "date_short" },
  { key: "referredFacility", sheetHeader: "Name of facility where referred to", section: "referral_dx", kind: "text" },
  { key: "tbDiagnosed", sheetHeader: "TB diagnosed (Y/N)", section: "referral_dx", kind: "choice", choices: TB_DIAGNOSED_CHOICES },
  { key: "tbDiagnosedDate", sheetHeader: "Date of TB Diagnosed (dd/mm/yy)", section: "referral_dx", kind: "date_short" },
  { key: "tbType", sheetHeader: "Type of TB Diagnosed", section: "referral_dx", kind: "choice", choices: TB_TYPE_CHOICES },

  // 03 ATT (4)
  { key: "attStartDate", sheetHeader: "Date of starting ATT (dd/mm/yyyy)", section: "att", kind: "date_full" },
  { key: "attCompletionDate", sheetHeader: "Date of Treatment Completion (dd/mm/yyyy)", section: "att", kind: "date_full" },
  { key: "nikshayAbhaId", sheetHeader: "NIKSHAY/ABHA ID", section: "att", kind: "text" },
  { key: "registrationDate", sheetHeader: "Date of registration (dd/mm/yyyy)", section: "att", kind: "date_full" },

  // 04 HIV/ART & Notes (5)
  { key: "hivStatus", sheetHeader: "HIV Status", section: "hiv_notes", kind: "choice", choices: HIV_STATUS_CHOICES },
  { key: "referralArtStatus", sheetHeader: "Status at Time of Referral", section: "hiv_notes", kind: "choice", choices: REFERRAL_ART_STATUS_CHOICES },
  { key: "artNumber", sheetHeader: "ART Number", section: "hiv_notes", kind: "text" },
  { key: "remarks", sheetHeader: "Remarks", section: "hiv_notes", kind: "textarea" },
  { key: "additionalNotes", sheetHeader: "Additional Notes", section: "hiv_notes", kind: "textarea" },
] as const;

export interface SpmSectionMeta {
  key: SpmSectionKey;
  label: string;
  shortLabel: string;
  accentColor: string;
}

export const SPM_SECTIONS: readonly SpmSectionMeta[] = [
  { key: "staff_facility", label: "Staff & Facility", shortLabel: "Staff & Facility", accentColor: "#1E3A8A" },
  { key: "inmate_profile", label: "Inmate Profile", shortLabel: "Inmate Profile", accentColor: "#0F172A" },
  { key: "screening", label: "01 Screening", shortLabel: "01 Screening", accentColor: "#1E3A8A" },
  { key: "referral_dx", label: "02 Referral & Dx", shortLabel: "02 Referral & Dx", accentColor: "#D97706" },
  { key: "att", label: "03 ATT", shortLabel: "03 ATT", accentColor: "#0EA5E9" },
  { key: "hiv_notes", label: "04 HIV/ART & Notes", shortLabel: "04 HIV/ART & Notes", accentColor: "#16A34A" },
];

export interface SpmLinelistFormValues {
  // Staff & Facility
  staffName: string;
  state: string;
  district: string;
  facilityName: string;
  facilityType: string;
  // Inmate Profile
  screeningDate: string;
  uniqueId: string;
  inmateName: string;
  inmateType: string;
  guardianName: string;
  dob: string;
  age: string;
  sex: string;
  contactNumber: string;
  address: string;
  // Screening
  cxrResult: string;
  symptoms10s: string[];
  pastTbHistory: string;
  // Referral & Dx
  referralDate: string;
  referredFacility: string;
  tbDiagnosed: string;
  tbDiagnosedDate: string;
  tbType: string;
  // ATT
  attStartDate: string;
  attCompletionDate: string;
  nikshayAbhaId: string;
  registrationDate: string;
  // HIV/ART & Notes
  hivStatus: string;
  referralArtStatus: string;
  artNumber: string;
  remarks: string;
  additionalNotes: string;
}

export type SectionCompletionStatus = "complete" | "partial" | "unupdated";

export interface SectionCompletionResult {
  section: SpmSectionKey;
  status: SectionCompletionStatus;
  filledCount: number;
  totalCount: number;
}

function isFieldFilled(val: string | string[]): boolean {
  if (Array.isArray(val)) return val.length > 0;
  return String(val || "").trim().length > 0;
}

/** Formats "2026-02-18" -> "18/02/26" */
export function isoToDmyShort(iso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return String(iso || "");
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

/** Formats "2026-02-18" -> "18/02/2026" */
export function isoToDmyFull(iso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return String(iso || "");
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function normalizeSexChoice(raw?: string): string {
  const l = String(raw || "").trim().toLowerCase();
  if (l === "m" || l === "male") return "Male";
  if (l === "f" || l === "female") return "Female";
  if (l === "tg" || l === "transgender" || l === "other") return "TG";
  return "";
}

export function normalizeTbDiagnosedChoice(raw?: string): string {
  const l = String(raw || "").trim().toLowerCase();
  if (l === "y" || l === "yes" || /positive|tb\+/.test(l)) return "Yes";
  if (l === "n" || l === "no" || /negative/.test(l)) return "No";
  return "Pending";
}

export function normalizeTbTypeChoice(raw?: string): string {
  const u = String(raw || "").trim().toUpperCase();
  if (u === "P" || u === "PULMONARY") return "P";
  if (u === "EP" || u === "EXTRA-PULMONARY" || u === "EXTRAPULMONARY") return "EP";
  return "";
}

export function normalizeHivStatusChoice(raw?: string): string {
  const l = String(raw || "").trim().toLowerCase();
  if (/non[- ]?reactive|negative/.test(l)) return "Negative";
  if (/reactive|positive/.test(l)) return "Positive";
  if (/unknown/.test(l)) return "Unknown";
  return "";
}

export function valuesFromInmateRecord(rec: InmateRecord): SpmLinelistFormValues {
  const isPresumptive = rec.cxrResult === "Presumptive";
  return {
    staffName: rec.updatedBy || "",
    state: rec.stateName || "",
    district: rec.district || "",
    facilityName: rec.prisonFacility || "",
    facilityType: rec.prisonFacility ? "Prison" : "",

    screeningDate: rec.cxrDate || "",
    uniqueId: rec.inmateId || "",
    inmateName: rec.patientName || "",
    inmateType: "",
    guardianName: "",
    dob: "",
    age: rec.age || "",
    sex: normalizeSexChoice(rec.sex),
    contactNumber: "",
    address: "",

    cxrResult: isPresumptive ? "Suspected TB Case" : rec.cxrResult === "Normal" ? "Normal" : "",
    symptoms10s: [],
    pastTbHistory: "",

    referralDate: rec.referralDate || "",
    referredFacility: rec.referralFacility || "",
    tbDiagnosed: rec.tbDiagnosed || rec.testResult
      ? normalizeTbDiagnosedChoice(rec.tbDiagnosed || rec.testResult)
      : "Pending",
    tbDiagnosedDate: rec.diagnosisDate || "",
    tbType: normalizeTbTypeChoice(rec.tbType),

    attStartDate: rec.tbTreatmentDate || "",
    attCompletionDate: rec.treatmentCompletionDate || "",
    nikshayAbhaId: rec.nikshayId || "",
    registrationDate: rec.registrationDate || "",

    hivStatus: normalizeHivStatusChoice(rec.hivStatus),
    referralArtStatus: rec.artStatus === "Initiated" ? "On ART" : rec.artStatus || "",
    artNumber: rec.artNumber || "",
    remarks: rec.remarks || "",
    additionalNotes: rec.clinicalNotes || "",
  };
}

/**
 * Computes live completion state per section:
 * - 'unupdated': 0 core fields filled (triggers light-red highlight)
 * - 'partial': some fields filled
 * - 'complete': all applicable fields filled
 */
export function getSectionCompletion(
  sectionKey: SpmSectionKey,
  values: SpmLinelistFormValues
): SectionCompletionResult {
  let keys = SPM_LINELIST_COLUMNS.filter((c) => c.section === sectionKey).map(
    (c) => c.key
  );

  // Respect conditional skips cleanly
  if (sectionKey === "referral_dx" && values.tbDiagnosed !== "Yes") {
    keys = keys.filter((k) => k !== "tbDiagnosedDate" && k !== "tbType");
  }
  if (sectionKey === "hiv_notes" && values.hivStatus !== "Positive") {
    keys = keys.filter((k) => k !== "referralArtStatus" && k !== "artNumber");
  }

  let filledCount = 0;
  for (const k of keys) {
    if (k === "tbDiagnosed") {
      if (values.tbDiagnosed === "Yes" || values.tbDiagnosed === "No") {
        filledCount += 1;
      }
      continue;
    }
    if (isFieldFilled(values[k])) {
      filledCount += 1;
    }
  }

  const totalCount = keys.length;
  const status: SectionCompletionStatus =
    filledCount === 0
      ? "unupdated"
      : filledCount >= totalCount
      ? "complete"
      : "partial";

  return { section: sectionKey, status, filledCount, totalCount };
}

/**
 * Serializes the 32-column form state cleanly back to the PATCH API payload.
 */
export function serializeToFollowUpPayload(
  values: SpmLinelistFormValues,
  meta: {
    stateCode: string;
    inmateId: string;
    spmSheetRowIndex: number;
    spmTabName?: string;
  }
) {
  const isTbPositive = values.tbDiagnosed === "Yes";
  const isHivPositive = values.hivStatus === "Positive";
  const tbDiagApi = values.tbDiagnosed === "Pending" ? "" : values.tbDiagnosed;

  return {
    stateCode: meta.stateCode,
    inmateId: meta.inmateId,
    spmSheetRowIndex: meta.spmSheetRowIndex,
    spmTabName: meta.spmTabName,
    referralDate: values.referralDate,
    referralFacility: values.referredFacility,
    referralStatus: values.referredFacility || values.referralDate ? "Referred" : "",
    tbDiagnosed: tbDiagApi,
    testResult: tbDiagApi,
    diagnosisDate: isTbPositive ? values.tbDiagnosedDate : "",
    tbType: isTbPositive ? values.tbType : "",
    tbTreatmentDate: isTbPositive ? values.attStartDate : "",
    tbTreatmentStatus:
      isTbPositive && values.attStartDate ? "Initiated / On Treatment" : "",
    treatmentCompletionDate: isTbPositive ? values.attCompletionDate : "",
    nikshayId: isTbPositive ? values.nikshayAbhaId : "",
    registrationDate: isTbPositive ? values.registrationDate : "",
    hivStatus: values.hivStatus,
    artStatus: isHivPositive ? values.referralArtStatus : "",
    artNumber: isHivPositive ? values.artNumber : "",
    remarks: values.remarks,
    clinicalNotes: values.additionalNotes,
  };
}
