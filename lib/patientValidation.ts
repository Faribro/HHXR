/**
 * TB Industrial Engine - Patient Form Validation
 * Zod schemas for all 34 columns with IST timezone handling
 */

import { z } from "zod"

// Enums matching Prisma schema
export const InmateTypeEnum = z.enum(["UNDER_TRIAL", "CONVICTED", "OTHER"])
export const SexEnum = z.enum(["MALE", "FEMALE", "TG"])
export const ChestXrayResultEnum = z.enum(["SUSPECTED_TB", "ABNORMAL", "NORMAL"])
export const TBTypeEnum = z.enum(["PULMONARY", "EXTRAPULMONARY"])
export const HIVStatusEnum = z.enum(["POSITIVE", "NEGATIVE", "UNKNOWN"])
export const ARTStatusEnum = z.enum(["PRE_ART", "ON_ART"])

// Symptoms options (from legacy script)
export const SYMPTOMS_OPTIONS = [
  "Cough of any duration",
  "Haemoptysis",
  "Chest Pain",
  "Fever",
  "Night Sweats",
  "Loss of Appetite",
  "Weight Loss",
  "Dyspnoea",
  "Fatigue",
  "Reduced Physical Activity",
  "Lymph Nodes",
  "No Symptoms",
  "Others"
] as const

// Facility types
export const FACILITY_TYPES = [
  "Prison",
  "Other Closed Setting",
  "JH-CCI",
  "DDRC"
] as const

// Referred facilities
export const REFERRED_FACILITIES = [
  "DMC-Designated Microscopy Centre",
  "TDC-TB Diagnostic Centre",
  "CBNAAT",
  "DST-Drug Susceptibility Testing",
  "Radiology",
  "Histopathology",
  "ART Centre",
  "Pvt. & Others",
  "Others"
] as const

/**
 * Main Patient Form Schema (All 34 Columns)
 */
export const patientFormSchema = z.object({
  // IDENTITY SECTION (Columns 1-8)
  staffName: z.string().min(3, "Staff name required (min 3 chars)"),
  state: z.string().min(2, "State is required"),
  district: z.string().min(2, "District is required"),
  facilityName: z.string().min(2, "Facility name is required"),
  facilityType: z.enum(FACILITY_TYPES),
  screeningDate: z.date().optional(),
  
  // PATIENT DETAILS (Columns 9-16)
  inmateName: z.string().min(3, "Inmate name required (min 3 chars)"),
  inmateType: InmateTypeEnum,
  fatherHusbandName: z.string().optional(),
  dateOfBirth: z.date().optional(),
  age: z.number().int().min(0).max(120).optional(),
  sex: SexEnum,
  contactNumber: z.string().regex(/^\d{10}$/, "Invalid phone number").optional().or(z.literal("")),
  address: z.string().optional(),
  
  // CLINICAL SECTION (Columns 17-26)
  chestXrayResult: ChestXrayResultEnum.optional(),
  symptoms: z.array(z.string()).optional(), // Multi-select
  pastTBHistory: z.boolean().default(false),
  referralDate: z.date().optional(),
  referredFacility: z.enum(REFERRED_FACILITIES).optional(),
  tbDiagnosed: z.boolean().default(false),
  diagnosisDate: z.date().optional(),
  tbType: TBTypeEnum.optional(),
  attStartDate: z.date().optional(),
  treatmentCompletionDate: z.date().optional(),
  
  // SAMPLE/HIV SECTION (Columns 27-32)
  hivStatus: HIVStatusEnum.default("UNKNOWN"),
  artStatus: ARTStatusEnum.optional(),
  artNumber: z.string().optional(),
  nikshayAbhaId: z.string().optional(),
  registrationDate: z.date().optional(),
  remarks: z.string().optional(),
})

export type PatientFormValues = z.infer<typeof patientFormSchema>

/**
 * Convert form data to IST timezone (GMT+5:30)
 * Matches the formatSubmissionTimestamp_ logic from legacy script
 */
export function toIST(date: Date): Date {
  const utc = date.getTime()
  const istOffset = 5.5 * 60 * 60 * 1000 // 5 hours 30 minutes in milliseconds
  return new Date(utc + istOffset)
}

/**
 * Format date for display (dd/MM/yyyy)
 */
export function formatDateDDMMYYYY(date: Date | null | undefined): string {
  if (!date) return ""
  const d = new Date(date)
  const day = String(d.getDate()).padStart(2, '0')
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const year = d.getFullYear()
  return `${day}/${month}/${year}`
}

/**
 * Format submission timestamp (IST)
 */
export function formatSubmissionTimestamp(date: Date): string {
  const ist = toIST(date)
  const day = String(ist.getDate()).padStart(2, '0')
  const month = String(ist.getMonth() + 1).padStart(2, '0')
  const year = String(ist.getFullYear()).slice(-2)
  const hours = ist.getHours()
  const minutes = String(ist.getMinutes()).padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const displayHours = hours % 12 || 12
  
  return `Submitted on ${day}/${month}/${year} at ${displayHours}:${minutes} ${ampm} IST`
}
