# HHXR TB Surveillance PWA - Healthcheck & Deployment Reference

## Role-Specific Dashboard URLs
| Role | Dashboard URL |
|------|---------------|
| **Prison Coordinator (PC)** | `/dashboard/coordinator` |
| **Monitoring & Evaluation (ME)** | `/dashboard/monitoring` |
| **Project Manager (PM)** | `/dashboard/project-manager` |
| **Senior Project Manager (SPM)** | `/dashboard/manager` |
| **Super Admin** | `/admin` |

## Database Connection Details (Azure Environment)
The application expects a PostgreSQL connection string in the following format:
`postgresql://<USER>:<PASSWORD>@<AZURE_HOST>:5432/<DB_NAME>?sslmode=require`

## Pre-Deployment Verification Checklist
- [x] Prisma Schema aligned with Intake Form
- [x] WebAuthn Biometric Enrollment verified
- [x] SMTP OTP Pipeline configured
- [x] Deployment script added to `package.json`

## Deployment Script
To deploy the application, run:
```bash
bun run deploy
```
This script will:
1. Generate the Prisma Client
2. Synchronize the Database Schema (`db push`)
3. Execute the Production Build
