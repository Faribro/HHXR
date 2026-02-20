# HHXR - TB Industrial Engine V18

Alliance India Industrial Tracking System with full CI/CD, Bun runtime, and Azure integration.

## Tech Stack

- **Runtime**: Bun
- **Framework**: Next.js 14 (App Router)
- **Language**: TypeScript
- **UI**: shadcn/ui with Alliance Blue theme (#0284c7)
- **Database**: Prisma ORM + Azure PostgreSQL
- **Auth**: NextAuth.js with role-based routing
- **Deployment**: Vercel (Frontend) + Azure VM (Backend)

## Features

- Role-based authentication (PC, M&E, PM, SPM)
- Auto-redirect based on user role
- GPS location tracking (5-minute sync interval)
- Always-on location permission request
- CI/CD pipeline with GitHub Actions

## Setup

1. Install dependencies:
```bash
bun install
```

2. Configure environment variables in `.env`:
```
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/hhxr?schema=public"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"
```

3. Run Prisma migrations:
```bash
bunx prisma migrate dev --name init
bunx prisma generate
```

4. Start development server:
```bash
bun dev
```

## Deployment

### GitHub Secrets Required:
- `DATABASE_URL`
- `NEXTAUTH_URL`
- `NEXTAUTH_SECRET`
- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`
- `AZURE_VM_HOST`
- `AZURE_VM_USER`
- `AZURE_VM_SSH_KEY`
- `AZURE_VM_SSH_PASSPHRASE`

## Role-Based Routing

- PC → `/dashboard/pc`
- M&E → `/dashboard/me`
- PM → `/dashboard/pm`
- SPM → `/dashboard/spm`
