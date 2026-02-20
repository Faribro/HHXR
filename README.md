# HHXR - TB Industrial Engine V18

Alliance India Industrial Tracking System with full CI/CD, Bun runtime, and Azure integration.

## 🚀 Tech Stack

- **Runtime**: Bun
- **Framework**: Next.js 14 (App Router)
- **Language**: TypeScript
- **UI**: shadcn/ui with Alliance Blue theme (#0284c7)
- **Database**: Prisma ORM + Azure PostgreSQL
- **Auth**: NextAuth.js with role-based routing
- **Deployment**: Vercel (Frontend) + Azure VM (Backend)

## ✨ Features

- Role-based authentication (PC, M&E, PM, SPM)
- Auto-redirect based on user role
- GPS location tracking (5-minute sync interval)
- Always-on location permission request
- CI/CD pipeline with GitHub Actions
- Professional medical software UI/UX
- Zod validation with React Hook Form

## 📋 Roles

- **PC**: Prison Coordinator
- **M&E**: Monitoring & Evaluation
- **PM**: Project Manager
- **SPM**: State Program Manager

## 🛠️ Local Setup

### 1. Install Dependencies
```bash
bun install
```

### 2. Environment Variables
Create `.env` file:
```env
DATABASE_URL="postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"
```

### 3. Database Setup
```bash
bunx prisma generate
bunx prisma db push
```

### 4. Start Development
```bash
bun dev
```

## 🚢 Deployment

### Production URLs
- **Frontend**: https://hhxr-tb-app.vercel.app
- **Backend**: Azure VM (20.244.11.190)
- **Database**: Azure PostgreSQL

### GitHub Secrets (All Configured)
- ✅ `DATABASE_URL`
- ✅ `NEXTAUTH_URL`
- ✅ `NEXTAUTH_SECRET`
- ✅ `VERCEL_TOKEN`
- ✅ `VERCEL_ORG_ID` = `team_f84pNT3oAzRkqnWyzH2fcAq7`
- ✅ `VERCEL_PROJECT_ID` = `prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd`
- ✅ `AZURE_VM_HOST` = `20.244.11.190`
- ✅ `AZURE_VM_USER` = `azureuser`
- ✅ `AZURE_VM_SSH_KEY`
- ✅ `AZURE_VM_SSH_PASSPHRASE`
- ✅ `PRISMA_SCHEMA`

### Vercel Environment Variables (Configured)
- ✅ `DATABASE_URL`
- ✅ `NEXTAUTH_URL` = `https://hhxr-tb-app.vercel.app`
- ✅ `NEXTAUTH_SECRET`

### CI/CD Pipeline
Automated deployment on push to `main`:
1. Installs Bun and dependencies
2. Generates Prisma Client
3. SSHs to Azure VM and runs migrations
4. Builds and deploys to Vercel

## 📱 Authentication

### Login
- Email validation (proper format)
- Password validation (min 8 chars)
- Automatic GPS tracking on login
- Role-based dashboard redirect

### Signup
- Full Name (min 3 chars)
- Official Email (valid format)
- Password (min 8 chars)
- Confirm Password (must match)
- Role Selection (PC, M&E, PM, SPM)
- Mandatory location tracking consent

## 🗺️ GPS Tracking

- **Auto-start**: Begins automatically on authenticated session
- **Sync Interval**: 5 minutes
- **Accuracy**: High accuracy GPS
- **Endpoint**: `/api/location/sync`
- **Mandatory**: Required for all field personnel

## 🏗️ Project Structure

```
TB_APP/
├── app/
│   ├── api/
│   │   ├── auth/[...nextauth]/
│   │   ├── location/
│   │   └── signup/
│   ├── dashboard/
│   │   ├── pc/
│   │   ├── me/
│   │   ├── pm/
│   │   └── spm/
│   ├── login/
│   └── signup/
├── components/ui/
├── lib/
│   ├── auth.ts
│   ├── prisma.ts
│   └── useBackgroundLocation.ts
├── prisma/
│   └── schema.prisma
└── public/
    └── logo.png
```

## 🔐 Security

- NextAuth.js session management
- Bcrypt password hashing
- Role-based access control
- Secure environment variables
- HTTPS enforcement in production

## 📊 Database Schema

```prisma
enum Role {
  PC
  ME
  PM
  SPM
}

model User {
  id              String        @id @default(cuid())
  email           String        @unique
  password        String
  role            Role
  facilityCode    String?       // For ID generation
  stateCode       String?
  districtCode    String?
  trackingEnabled Boolean       @default(true)
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt
  locationLogs    LocationLog[]
  patients        Patient[]
}

model Patient {
  id                      String          @id @default(cuid())
  uniqueId                String          @unique // AI-{State}-{District}-{Facility}-{Seq}
  staffName               String
  submittedOn             DateTime        @default(now())
  state                   String
  district                String
  facilityName            String
  facilityType            String
  screeningDate           DateTime?
  inmateName              String
  inmateType              InmateType
  fatherHusbandName       String?
  dateOfBirth             DateTime?
  age                     Int?
  sex                     Sex
  contactNumber           String?
  address                 String?
  chestXrayResult         ChestXrayResult?
  symptoms                String?
  pastTBHistory           Boolean
  referralDate            DateTime?
  referredFacility        String?
  tbDiagnosed             Boolean
  diagnosisDate           DateTime?
  tbType                  TBType?
  attStartDate            DateTime?
  treatmentCompletionDate DateTime?
  hivStatus               HIVStatus
  artStatus               ARTStatus?
  artNumber               String?
  nikshayAbhaId           String?
  registrationDate        DateTime?
  remarks                 String?
  koboUUID                String?         @unique
  koboID                  String?
  createdBy               String
  user                    User            @relation(fields: [createdBy], references: [id])
  createdAt               DateTime        @default(now())
  updatedAt               DateTime        @updatedAt
  
  @@index([state, district, facilityName])
  @@index([uniqueId])
}

model LocationLog {
  id        String   @id @default(cuid())
  userId    String
  latitude  Float
  longitude Float
  timestamp DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, timestamp])
}
```

## 🏥 Patient Registration System

### Unique ID Format
`AI-{State}-{District}-{Facility}-{Seq}`

**Example**: `AI-MH-PU-CJ-000001` (Maharashtra, Pune, Central Jail, Patient #1)

### 34-Column Form Structure
- **Identity Tab**: Staff, State, District, Facility, Patient Details (16 fields)
- **Clinical Tab**: X-ray, Symptoms, TB Diagnosis, Treatment (10 fields)
- **Sample/HIV Tab**: HIV Status, ART, NIKSHAY ID, Remarks (6 fields)

### Access Form
- **Local**: http://localhost:3000/dashboard/pc/new-patient
- **Production**: https://hhxr-tb-app.vercel.app/dashboard/pc/new-patient

### Test Users (Password: Alliance@123)
```bash
bun run seed-users.ts  # Create test users
```
- pc@alliance.in (PC)
- me@alliance.in (M&E)
- pm@alliance.in (PM)
- spm@alliance.in (SPM)

### Database Connection Issue Fix
If "Invalid credentials" error occurs:
1. Check Azure PostgreSQL firewall allows Vercel IPs
2. Verify DATABASE_URL in Vercel environment variables
3. Run `bun run seed-users.ts` to create test users locally
4. For production: Add Vercel IP ranges to Azure firewall

## 🎨 UI Components

- Card, CardHeader, CardContent, CardTitle, CardDescription
- Form, FormField, FormItem, FormLabel, FormControl, FormMessage
- Button, Input, Label
- Checkbox, Switch
- ToggleGroup, ToggleGroupItem
- Select, SelectContent, SelectItem

## 🧪 Testing

```bash
# Test database connection
bun run test-integration.ts

# Validate GitHub secrets
bun run validate-secrets.ts
```

## 📦 Commands

```bash
# Development
bun dev                    # Start dev server
bun run build             # Build for production
bun start                 # Start production server

# Database
bunx prisma generate      # Generate Prisma Client
bunx prisma db push       # Push schema to database
bunx prisma studio        # Open Prisma Studio

# Deployment
bun x vercel --prod       # Deploy to Vercel
git push origin main      # Trigger CI/CD
```

## 🔧 Troubleshooting

### Build Errors
```bash
rmdir /s /q .next
bun install
bun dev
```

### Database Connection
- Verify `DATABASE_URL` in `.env`
- Check Azure PostgreSQL firewall rules
- Test with `bunx prisma db push`

### Vercel Deployment
- Check environment variables in Vercel dashboard
- Verify GitHub secrets are set
- Monitor build logs in Vercel

## 📝 License

Proprietary - Alliance India

## 👥 Team

Alliance India - TB Industrial Engine Development Team

---

**Production**: https://hhxr-tb-app.vercel.app
**Repository**: https://github.com/Faribro/HHXR
**Status**: ✅ Deployed and Operational
