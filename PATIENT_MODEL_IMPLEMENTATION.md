# TB Engine Patient Model Implementation - COMPLETE ✅

## What Was Implemented

### 1. Prisma Schema (`prisma/schema.prisma`)
- **Patient Model**: All 34 columns from legacy Apps Script
- **Enums**: InmateType, Sex, ChestXrayResult, TBType, HIVStatus, ARTStatus
- **User Model Updates**: Added facilityCode, stateCode, districtCode for ID generation
- **Indexes**: Optimized for state/district/facility queries

### 2. ID Generator (`lib/idGenerator.ts`)
- **Format**: `AI-{State}-{District}-{Facility}-{Seq}`
- **Example**: `AI-MH-PU-CJ-000001`
- **STATE_CODE_MAP**: All 12 states with fallback logic
- **FACILITY_CODE_MAP**: All 17 facility types
- **Auto-sequence**: Counts existing patients per facility

### 3. Validation Schema (`lib/patientValidation.ts`)
- **Zod Schema**: All 34 fields with proper types
- **IST Timezone**: `toIST()` function for GMT+5:30 conversion
- **Date Formatting**: `formatDateDDMMYYYY()` and `formatSubmissionTimestamp()`
- **Constants**: SYMPTOMS_OPTIONS, FACILITY_TYPES, REFERRED_FACILITIES

### 4. Patient Form (`app/dashboard/pc/new-patient/page.tsx`)
- **3 Tabs**: Identity, Clinical, Sample/HIV
- **Mobile-First**: Responsive grid layout
- **34 Fields**: All columns from legacy system
- **Real-time Validation**: Zod + React Hook Form
- **Alliance Blue Theme**: #0284c7

### 5. API Endpoint (`app/api/patients/route.ts`)
- **POST /api/patients**: Creates patient with auto-generated ID
- **Session Auth**: Requires authenticated user
- **IST Timestamps**: All dates stored in IST
- **Error Handling**: Detailed error messages

### 6. UI Components
- **Tabs Component**: `components/ui/tabs.tsx` (Radix UI)
- **Dashboard Button**: Added "New Patient Registration" to PC dashboard

## Database Status
✅ Schema pushed to Azure PostgreSQL
✅ Patient table created with all 34 columns
✅ Enums created
✅ Indexes applied

## Access the Form
Navigate to: `http://localhost:3001/dashboard/pc/new-patient`

Or click "New Patient Registration" button on PC dashboard.

## ID Generation Logic (From Legacy Script)

```typescript
// State normalization with triple fallback
const stateCode = STATE_CODE_MAP[stateNorm] || 
                  STATE_CODE_MAP[state.toLowerCase()] || 
                  'XX'

// District: First 2 letters uppercase
const districtCode = district.substring(0, 2).toUpperCase()

// Facility: From mapping
const facilityCode = FACILITY_CODE_MAP[facilityName] || 'UNK'

// Sequence: Count + 1, padded to 6 digits
const sequence = (count + 1).toString().padStart(6, '0')

// Final ID
return `AI-${stateCode}-${districtCode}-${facilityCode}-${sequence}`
```

## Example Patient IDs
- Maharashtra, Pune, Central Jail: `AI-MH-PU-CJ-000001`
- Gujarat, Ahmedabad, District Jail: `AI-GJ-AH-DJ-000001`
- Madhya Pradesh, Bhopal, Women Jail: `AI-MP-BH-WJ-000001`

## Next Steps
1. Restart dev server: `bun dev`
2. Login as PC user
3. Click "New Patient Registration"
4. Fill all 3 tabs
5. Submit to generate unique ID

## IST Timezone Handling
All timestamps are forced to IST (GMT+5:30) matching the legacy `formatSubmissionTimestamp_` fix:

```typescript
export function toIST(date: Date): Date {
  const utc = date.getTime()
  const istOffset = 5.5 * 60 * 60 * 1000
  return new Date(utc + istOffset)
}
```

## Validation Rules
- Staff Name: Min 3 chars
- State/District/Facility: Required
- Inmate Name: Min 3 chars
- Contact: 10 digits (optional)
- Age: 0-120 (optional)
- All dates: Optional except submission timestamp
- Symptoms: Multi-select checkboxes
- HIV Status: Defaults to UNKNOWN

## Mobile PWA Ready
- Responsive grid (1 col mobile, 2 cols desktop)
- Touch-friendly inputs
- Tab navigation optimized for mobile
- Alliance Blue theme throughout
