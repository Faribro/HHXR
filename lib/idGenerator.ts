/**
 * TB Industrial Engine - Unique ID Generator
 * Format: AI-{State}-{District}-{Facility}-{Seq}
 * Example: AI-MH-PU-CJ-000001
 */

import { prisma } from "./prisma"

export const STATE_CODE_MAP: Record<string, string> = {
  // PRIMARY: What Kobo sends (with underscores)
  "chandigarh": "CH",
  "dd___dnh": "DD",
  "goa": "GA",
  "gujarat": "GJ",
  "jammu_and_kashmir": "JK",
  "ladakh": "LD",
  "madhya_pradesh": "MP",
  "maharashtra": "MH",
  "manipur": "MN",
  "mizoram": "MZ",
  "mumbai": "MB",
  "uttarakhand": "UK",
  
  // FALLBACK: With spaces (manual entry compatibility)
  "dd & dnh": "DD",
  "dd and dnh": "DD",
  "jammu and kashmir": "JK",
  "madhya pradesh": "MP",
  
  // FALLBACK: Short codes
  "ch": "CH",
  "dd": "DD",
  "ga": "GA",
  "gj": "GJ",
  "jk": "JK",
  "ld": "LD",
  "mp": "MP",
  "mh": "MH",
  "mn": "MN",
  "mz": "MZ",
  "mb": "MB",
  "uk": "UK"
}

export const FACILITY_CODE_MAP: Record<string, string> = {
  'Central Jail': 'CJ',
  'District Jail': 'DJ',
  'Sub Jail': 'SJ',
  'Special Jail': 'SPJ',
  'Open Jail': 'OJ',
  'Borstal Jail': 'BJ',
  'Women Jail': 'WJ',
  'Other Jail': 'OTJ',
  'Others': 'OT',
  'Shakti Sadan': 'SS',
  'Swadhar Greh': 'SG',
  'Ujjawala Home': 'UH',
  'Nari Niketan': 'NN',
  'One Stope Center': 'OSC',
  'Other State Run Home': 'OSRH',
  'Juvenile Homes & CCI': 'JHCCI',
  'DDRC/DDAC/Pvt. DAC': 'DDRC'
}

/**
 * Generate unique patient ID
 * @param state - State name (e.g., "Maharashtra", "madhya_pradesh")
 * @param district - District name (e.g., "Pune")
 * @param facilityName - Facility name (e.g., "Central Jail")
 * @returns Unique ID in format AI-{State}-{District}-{Facility}-{Seq}
 */
export async function generatePatientId(
  state: string,
  district: string,
  facilityName: string
): Promise<string> {
  // Normalize state to get code
  const stateNorm = state.toLowerCase().trim().replace(/\s+/g, '_')
  const stateCode = STATE_CODE_MAP[stateNorm] || 
                    STATE_CODE_MAP[state.toLowerCase().trim()] || 
                    STATE_CODE_MAP[state.substring(0, 2).toLowerCase()] || 
                    'XX'
  
  // Get district code (first 2 letters uppercase)
  const districtCode = district.substring(0, 2).toUpperCase()
  
  // Get facility code
  const facilityCode = FACILITY_CODE_MAP[facilityName] || 'UNK'
  
  // Get sequence number by counting existing patients in this facility
  const count = await prisma.patient.count({
    where: {
      state,
      district,
      facilityName
    }
  })
  
  const sequence = (count + 1).toString().padStart(6, '0')
  
  return `AI-${stateCode}-${districtCode}-${facilityCode}-${sequence}`
}

/**
 * Validate if a unique ID already exists
 */
export async function isUniqueIdExists(uniqueId: string): Promise<boolean> {
  const existing = await prisma.patient.findUnique({
    where: { uniqueId }
  })
  return !!existing
}

/**
 * Get facility code from facility name
 */
export function getFacilityCode(facilityName: string): string {
  return FACILITY_CODE_MAP[facilityName] || 'UNK'
}

/**
 * Get state code from state name
 */
export function getStateCode(state: string): string {
  const stateNorm = state.toLowerCase().trim().replace(/\s+/g, '_')
  return STATE_CODE_MAP[stateNorm] || 
         STATE_CODE_MAP[state.toLowerCase().trim()] || 
         'XX'
}
