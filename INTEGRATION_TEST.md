# HHXR Integration Test Documentation

## Overview
Full integration test suite for Authentication and Location Sync lifecycle.

## Components Created

### 1. Database Connection Test
**File**: `app/api/test-db/route.ts`
- Tests Vercel → Azure PostgreSQL connection
- Returns user count and location log count
- **Test**: `GET http://localhost:3000/api/test-db`

### 2. RBAC Signup Logic
**File**: `app/api/signup/route.ts` (already exists)
- Validates role enum mapping (PC, M&E, PM, SPM)
- Hashes passwords with bcrypt
- Creates user with correct role in PostgreSQL

### 3. Background Location Sync
**Files**: 
- `lib/useBackgroundLocation.ts` - React hook
- `app/api/location/sync/route.ts` - API endpoint
- `components/providers.tsx` - Integration

**Features**:
- Triggers only after successful login
- Uses `navigator.geolocation.watchPosition`
- Syncs every 5 minutes (300,000ms)
- High accuracy GPS tracking
- Automatic session validation

### 4. CI/CD Pipeline
**File**: `.github/workflows/deploy.yml`
- Runs `prisma migrate deploy` on Azure VM
- Uses SSH key authentication (.pem)
- Executes before Vercel deployment
- Validates database schema sync

## Testing Instructions

### Local Testing
```bash
# Start dev server
bun dev

# Run integration tests
bun test-integration.ts

# Test database connection
curl http://localhost:3000/api/test-db

# Test signup
curl -X POST http://localhost:3000/api/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"test@hhxr.com","password":"Alliance1221","role":"PC"}'
```

### Location Sync Testing
1. Login to the app
2. Browser will request location permission - **ALLOW**
3. Open DevTools → Console
4. Wait 5 minutes
5. Check network tab for POST to `/api/location/sync`
6. Verify in database: `SELECT * FROM "LocationLog" ORDER BY timestamp DESC;`

### CI/CD Validation
Ensure these GitHub Secrets are set:
- `DATABASE_URL` = `postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require`
- `NEXTAUTH_URL` = Your Vercel URL
- `NEXTAUTH_SECRET` = Your secret key
- `VERCEL_TOKEN` = Vercel API token
- `VERCEL_ORG_ID` = Vercel org ID
- `VERCEL_PROJECT_ID` = Vercel project ID
- `AZURE_VM_HOST` = `20.244.11.190`
- `AZURE_VM_USER` = `azureuser`
- `AZURE_VM_SSH_KEY` = Full content of `prisionvm_key.pem`
- `AZURE_VM_SSH_PASSPHRASE` = SSH key passphrase (if any)

## Expected Behavior

### Signup Flow
1. User selects role (PC/M&E/PM/SPM)
2. Backend validates with Zod schema
3. Password hashed with bcrypt (12 rounds)
4. User created in PostgreSQL with correct enum
5. Returns user object without password

### Location Tracking Flow
1. User logs in successfully
2. `useBackgroundLocation` hook activates
3. Browser requests geolocation permission
4. `watchPosition` starts monitoring
5. Every 5 minutes: POST to `/api/location/sync`
6. Server validates session
7. Coordinates saved to `LocationLog` table

### CI/CD Flow
1. Push to `main` branch
2. GitHub Actions triggers
3. SSH into Azure VM using .pem key
4. Run `prisma migrate deploy`
5. Build Next.js app
6. Deploy to Vercel
7. Update Azure VM containers

## Troubleshooting

### Location Not Syncing
- Check browser console for errors
- Verify location permission granted
- Confirm user is logged in
- Check network tab for API calls

### Database Connection Failed
- Verify Azure VM PostgreSQL is running
- Check firewall rules (port 5432)
- Confirm SSL mode in connection string
- Test with: `psql "postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?sslmode=require"`

### CI/CD Pipeline Fails
- Verify all GitHub Secrets are set
- Check SSH key format (include BEGIN/END lines)
- Ensure `/opt/hhxr` directory exists on VM
- Verify `bunx` is available on Azure VM

## Architecture

```
User Login → NextAuth Session → useBackgroundLocation Hook
                                        ↓
                                 watchPosition API
                                        ↓
                                 5-minute interval
                                        ↓
                              POST /api/location/sync
                                        ↓
                              Session Validation
                                        ↓
                           Azure PostgreSQL (LocationLog)
```

## Success Metrics
✅ Database connection returns 200 OK
✅ Signup creates user with correct role enum
✅ Location syncs every 5 minutes after login
✅ CI/CD deploys migrations before app deployment
✅ No authentication errors in production logs
